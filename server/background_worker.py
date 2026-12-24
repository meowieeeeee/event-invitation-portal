"""One persistent CPU-only U²-Net-P session. JSON lines on stdin/stdout; no image uploads."""
import base64
import io
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
os.environ["U2NET_HOME"] = str(ROOT / ".cutout-models")
os.environ.setdefault("OMP_NUM_THREADS", "2")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")
os.environ.setdefault("NUMBA_NUM_THREADS", "2")

# Many phones write JPEGs with an extra embedded picture (gain map, depth, preview); Pillow calls them MPO.
# Browsers show them as ordinary JPEGs, and frame 0 is the photo itself.
PHOTO_FORMATS = ("PNG", "JPEG", "MPO")

def load_session(prepare=False):
    import onnxruntime as ort
    ort.disable_telemetry_events()
    from rembg import new_session
    from rembg.sessions.u2netp import U2netpSession
    if not prepare and U2netpSession.resolve_existing("u2netp.onnx") is None:
        raise FileNotFoundError("NOT_READY")
    return new_session("u2netp", providers=["CPUExecutionProvider"])

def cutout(raw, session):
    from PIL import Image, ImageChops, ImageOps
    import numpy as np
    from rembg import remove
    Image.MAX_IMAGE_PIXELS = 40_000_000
    with Image.open(io.BytesIO(raw)) as opened:
        if opened.format not in PHOTO_FORMATS or opened.width * opened.height > 40_000_000:
            raise ValueError("INVALID_IMAGE")
        image = ImageOps.exif_transpose(opened).convert("RGBA")
    image.thumbnail((1400, 1400), Image.Resampling.LANCZOS)
    result = remove(image.convert("RGB"), session=session, decontaminate=True)
    # Preserve original transparent holes when repairing an older PNG.
    alpha = ImageChops.multiply(result.getchannel("A"), image.getchannel("A"))
    coverage = np.asarray(alpha)
    if np.count_nonzero(coverage > 100) < coverage.size * 0.01:
        raise ValueError("EMPTY_MASK")
    # U2-Net-P can assign mid-confidence alpha across an entire reaching hand.
    # Recover skin only inside the predicted silhouette; leave its soft outline,
    # finger gaps, hair and original transparent pixels untouched.
    import cv2
    source = np.asarray(image)
    rgb = source[:, :, :3].astype(np.int16)
    chroma = cv2.cvtColor(source[:, :, :3], cv2.COLOR_RGB2YCrCb)
    # Chroma also includes shaded skin, avoiding speckled opacity on forearms.
    skin = (chroma[:, :, 1] >= 132) & (chroma[:, :, 2] < 135) & (rgb[:, :, 0] > rgb[:, :, 1]) & (rgb[:, :, 1] > rgb[:, :, 2])
    interior = cv2.erode((coverage >= 96).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    skin_core = skin & interior & (source[:, :, 3] == 255)
    # Restore source RGB with opacity, so edge decontamination does not bleach skin.
    rgba = np.array(result)
    source = np.asarray(image)
    solid = ((coverage >= 250) & (source[:, :, 3] == 255)) | skin_core
    rgba[solid, :3] = source[solid, :3]
    coverage = np.array(coverage)
    coverage[solid] = 255
    rgba[:, :, 3] = coverage
    rgba[coverage == 0, :3] = 0
    from neutral_matte import refine_neutral_hair
    rgba = refine_neutral_hair(source, rgba, lambda: face_bounds(raw)["face"])
    result = Image.fromarray(rgba)
    output = io.BytesIO()
    result.save(output, format="PNG")
    # The card needs the face position of this very image: find it here instead of decoding the PNG again.
    return output.getvalue(), find_face(result.convert("RGB"))

_face_detector = None

def face_detector():
    global _face_detector
    if _face_detector is None:
        import cv2
        cv2.setNumThreads(2)
        model = ROOT / "server/models/face_detection_yunet_2023mar.onnx"
        if not model.is_file():
            raise FileNotFoundError("NOT_READY")
        _face_detector = cv2.FaceDetectorYN.create(str(model), "", (320, 320), .9, .3, 1000)
    return _face_detector

def identity_png(raw, face):
    """Head crop for the AI, readable at its 511 px input limit. Excludes the guest's arms and
    clothing so they cannot compete with the pose guide."""
    from PIL import Image, ImageOps
    with Image.open(io.BytesIO(raw)) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGBA")
    w, h = image.size
    left, top = max(0., (face["x"] - face["width"] * .4) * w), max(0., (face["y"] - face["height"] * .55) * h)
    right = min(float(w), (face["x"] + face["width"] * 1.4) * w)
    bottom = min(float(h), (face["y"] + face["height"] * 1.35) * h)
    scale = 511 / max(right - left, bottom - top)
    size = (max(1, round((right - left) * scale)), max(1, round((bottom - top) * scale)))
    crop = image.resize(size, Image.Resampling.BICUBIC, box=(left, top, right, bottom))
    flat = Image.new("RGB", size, "#b8b8b8")
    flat.paste(crop, mask=crop.getchannel("A"))
    output = io.BytesIO()
    flat.save(output, format="PNG")
    return output.getvalue()

def face_bounds(raw):
    from PIL import Image, ImageOps
    with Image.open(io.BytesIO(raw)) as opened:
        if opened.format not in PHOTO_FORMATS or opened.width * opened.height > 40_000_000:
            raise ValueError("INVALID_IMAGE")
        image = ImageOps.exif_transpose(opened).convert("RGB")
    return find_face(image)

def find_face(image):
    """Local YuNet face + five-landmark detection, not identity recognition.

    Reject objects, ambiguous groups and implausible landmark geometry. Never
    fall back to the old LBP candidate that can mistake a patterned vase for a face.
    """
    from PIL import Image
    import numpy as np
    import cv2
    image.thumbnail((800, 800), Image.Resampling.LANCZOS)
    detector = face_detector()
    detector.setInputSize(image.size)
    _, detections = detector.detect(cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR))
    groups = []
    for row in ([] if detections is None else detections):
        x, y, width, height = map(float, row[:4])
        points = row[4:14].reshape(5, 2)
        eye_distance = np.linalg.norm(points[0] - points[1])
        eyes_y = (points[0, 1] + points[1, 1]) / 2
        mouth_y = (points[3, 1] + points[4, 1]) / 2
        if width < 20 or height < 20 or not (.12 * width < eye_distance < .85 * width):
            continue
        if not (eyes_y < points[2, 1] < mouth_y):
            continue
        left, top = max(0., x), max(0., y)
        right, bottom = min(float(image.width), x + width), min(float(image.height), y + height)
        if right <= left or bottom <= top:
            continue
        groups.append({"x": left/image.width, "y": top/image.height,
            "width": (right-left)/image.width, "height": (bottom-top)/image.height})
    return {"face": groups[0] if len(groups) == 1 else None, "count": len(groups)}

if __name__ == "__main__":
    if "--prepare" in sys.argv:
        load_session(prepare=True)
        face_detector()
        print("U²-Net-P CPU model ready.")
        sys.exit(0)
    from PIL import ImageFile
    ImageFile.LOAD_TRUNCATED_IMAGES = True  # A photo missing its last bytes still opens in the browser.
    session = None
    for line in sys.stdin:
        request_id = None
        try:
            request = json.loads(line)
            request_id = request["id"]
            if request.get("probe"):
                face_detector()
                if session is None:
                    session = load_session()
                print(json.dumps({"id": request_id, "ready": True}), flush=True)
                continue
            raw = base64.b64decode(request["image"], validate=True)
            if not raw or len(raw) > 20 * 1024 * 1024:
                raise ValueError("INVALID_IMAGE")
            started = time.perf_counter()
            if request.get("analyze"):
                found = face_bounds(raw)
                if request.get("identity") and found["face"]:
                    found["identity"] = base64.b64encode(identity_png(raw, found["face"])).decode("ascii")
                response = {"id": request_id, **found, "elapsedMs": round((time.perf_counter() - started) * 1000)}
                print(json.dumps(response), flush=True)
                continue
            if session is None:
                session = load_session()
            output, found = cutout(raw, session)
            response = {"id": request_id, **found, "png": base64.b64encode(output).decode("ascii"), "elapsedMs": round((time.perf_counter() - started) * 1000)}
        except (ImportError, FileNotFoundError):
            response = {"id": request_id, "error": "NOT_READY"}
        except OSError:
            response = {"id": request_id, "error": "INVALID_IMAGE"}
        except Exception as error:
            code = str(error) if str(error) in ("INVALID_IMAGE", "EMPTY_MASK") else "CUTOUT_FAILED"
            response = {"id": request_id, "error": code}
        print(json.dumps(response), flush=True)
