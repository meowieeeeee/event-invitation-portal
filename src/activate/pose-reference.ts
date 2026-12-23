import { referenceImage, loadImage, canvasBlob } from "./images";
import type { GenerationPose } from "./types";

const assets: Record<GenerationPose, string> = {
  stronger: "/pose-references/stronger-v1.webp",
  faster: "/pose-references/faster-v1.webp",
  better: "/pose-references/better-v1.webp",
};
const cache: Partial<Record<GenerationPose, Promise<{ pose: Blob; hand: Blob }>>> = {};
// Normalized regions include the complete active hand and wrist, not the face.
const handRegions: Record<GenerationPose, [number,number,number,number]> = {
  stronger: [.03, .025, .21, .32], faster: [.20, .27, .31, .28], better: [.12, .015, .27, .49],
};

/** Photographic hand anatomy and arm geometry; these references contain no face. */
export function poseReferenceImages(pose: GenerationPose = "better"): Promise<{ pose: Blob; hand: Blob }> {
  if (!cache[pose]) {
    cache[pose] = fetch(assets[pose], { signal: AbortSignal.timeout(10_000) })
      .then(async response => {
        if (!response.ok || !response.headers.get("content-type")?.startsWith("image/"))
          throw new Error("Không tải được ảnh tham chiếu pose. Hãy tải lại trang rồi thử lại.");
        const original = await response.blob(), image = await loadImage(original);
        const [x,y,width,height] = handRegions[pose], crop = document.createElement("canvas");
        crop.width = Math.round(image.naturalWidth * width); crop.height = Math.round(image.naturalHeight * height);
        crop.getContext("2d")!.drawImage(image, image.naturalWidth*x, image.naturalHeight*y, crop.width, crop.height, 0, 0, crop.width, crop.height);
        // Separate detail reference makes individual joints readable at the API's 511px limit.
        return { pose: await referenceImage(original), hand: await referenceImage(await canvasBlob(crop)) };
      })
      .catch(error => {
        delete cache[pose];
        throw new Error("Không tải được ảnh tham chiếu pose. Hãy tải lại trang rồi thử lại.", { cause: error });
      });
  }
  return cache[pose]!;
}
export async function poseReferenceImage(pose: GenerationPose = "better"): Promise<Blob> {
  return (await poseReferenceImages(pose)).pose;
}
