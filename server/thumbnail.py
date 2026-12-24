"""Shrink one image (stdin) to a small JPEG (stdout). Started per image; results are cached by the server."""
import io
import sys

from PIL import Image, ImageOps

SIZES = {"thumbnail": (360, 640), "preview": (720, 1280)}
SIZE = SIZES[sys.argv[1]]

raw = sys.stdin.buffer.read(20 * 1024 * 1024 + 1)
with Image.open(io.BytesIO(raw)) as opened:
    if opened.format not in ("PNG", "JPEG", "WEBP") or opened.width * opened.height > 40_000_000:
        sys.exit(2)
    image = ImageOps.exif_transpose(opened).convert("RGBA")
image.thumbnail(SIZE, Image.Resampling.LANCZOS)
flat = Image.new("RGB", image.size, "white")  # JPEG has no alpha.
flat.paste(image, mask=image.getchannel("A"))
flat.save(sys.stdout.buffer, format="JPEG", quality=80, optimize=True)
