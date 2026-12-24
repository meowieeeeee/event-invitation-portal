import { canvasBlob, referenceImage, loadImage } from "../activate/images";
import { campaignIdentity } from "./face";
import { ensureCutoutReady } from "../activate/portrait-cutout";
import { poseReferenceImages } from "../activate/pose-reference";
import { GENERATION_POSES, MODELS, type GenerationPose, type PortraitResult } from "../activate/types";
import { eventPortraitPrompt } from "./prompt";
import { CAMPAIGN_ASSETS } from "./locations";
export { eventPortraitPrompt };
import { fetchWithBusyRetry, type QueueWatcher } from "./busy-retry";
import { requestPortrait } from "./portrait-job";

let shirt: Promise<Blob> | undefined;
export function shirtReference() {
  return shirt ??= fetch(CAMPAIGN_ASSETS.shirt, { signal: AbortSignal.timeout(15_000) }).then(async response => {
    // Vite/SPA fallback trả index.html (200) cho file tĩnh không tồn tại: kiểm tra Content-Type.
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Không tải được ảnh áo tham chiếu. Hãy tải lại trang.");
    const image = await loadImage(await response.blob()), crop = document.createElement("canvas");
    // Keep the neckline/chest emblem and fabric, excluding both flat sleeves.
    // A full flat-lay shirt competes with the posed body's shoulder/arm geometry.
    const x = image.naturalWidth * .30, y = image.naturalHeight * .12;
    crop.width = Math.round(image.naturalWidth * .40); crop.height = Math.round(image.naturalHeight * .70);
    crop.getContext("2d")!.drawImage(image, x, y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return referenceImage(await canvasBlob(crop));
  }).catch(error => { shirt = undefined; throw error; });
}
export async function generateEventPortrait(original: Blob, pose: GenerationPose, seed: number, queue: QueueWatcher = {}): Promise<PortraitResult> {
  await ensureCutoutReady();
  const [identity, wardrobe, references] = await Promise.all([campaignIdentity(original, queue), shirtReference(), poseReferenceImages(pose)]);
  const form = new FormData();
  form.set("model", MODELS.flux31Fast); form.set("seed", String(seed));
  form.set("input_image_0", identity, "identity.png");
  form.set("input_image_1", wardrobe, "manulife-shirt.png");
  form.set("input_image_2", references.pose, `${pose}.png`);
  form.set("input_image_3", references.hand, `${pose}-hand-detail.png`);
  form.set("prompt", eventPortraitPrompt(pose));
  let response: Response;
  // Queue plus provider time can exceed the proxy limit, so the result is polled; 429 busy answers are retried.
  try { response = await fetchWithBusyRetry(() => requestPortrait(form), queue); }
  catch { throw new Error("Dịch vụ tạo ảnh chưa phản hồi. Ảnh và thông tin của bạn vẫn được giữ, lượt lỗi không bị trừ."); }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "Chưa tạo được chân dung. Hãy thử lại.");
  }
  const blob = await response.blob(); await loadImage(blob);
  return { blob, identityReference: identity, demo: false, selection: { style: "photo", bodyStyle: "balanced", concept: "business", conceptDescription: "Áo thun xanh Manulife theo ảnh tham chiếu", conceptVersion: 30, outfit: "custom", pose, seed, palette: ["#00a758", "#0434e9"], model: MODELS.flux31Fast } };
}
export function randomGesture() {
  const random = crypto.getRandomValues(new Uint32Array(2));
  return { pose: GENERATION_POSES[random[0] % GENERATION_POSES.length], seed: random[1] };
}
export function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
