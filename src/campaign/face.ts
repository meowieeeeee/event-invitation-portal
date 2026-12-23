import { canvasBlob, loadImage } from "../activate/image-utils";
import { retryConnection } from "../activate/data-client";
import { fetchWithBusyRetry, type QueueWatcher } from "./busy-retry";

export type FaceBounds = { x: number; y: number; width: number; height: number };
const cache = new WeakMap<Blob, Promise<{ face: FaceBounds | null; count: number }>>();
export function analyzeFace(image: Blob, queue: QueueWatcher = {}) {
  let job = cache.get(image);
  if (!job) {
    job = fetchWithBusyRetry(() => retryConnection(() => fetch("/api/portrait/analyze", { method: "POST", headers: { "Content-Type": image.type || "image/png" }, body: image, signal: AbortSignal.timeout(120_000) })), queue).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Chưa kiểm tra được khuôn mặt. Hãy thử lại.");
      return result as { face: FaceBounds | null; count: number };
    }).catch(error => { cache.delete(image); throw error; });
    cache.set(image, job);
  }
  return job;
}

/** Keep a small, off-centre face readable at the provider's 511px input limit.
 * Exclude the original arms/clothing so they cannot compete with the pose guide. */
export async function campaignIdentity(original: Blob, queue: QueueWatcher = {}) {
  const [{ face, count }, image] = await Promise.all([analyzeFace(original, queue), loadImage(original)]);
  if (!face) throw new Error(count > 1 ? "Ảnh có nhiều khuôn mặt. Hãy chọn ảnh chỉ có bạn; lượt tạo không bị trừ." : "Chưa nhìn rõ khuôn mặt. Hãy chọn ảnh chính diện, đủ sáng; lượt tạo không bị trừ.");
  const w = image.naturalWidth, h = image.naturalHeight;
  const left = Math.max(0, (face.x - face.width * .4) * w), top = Math.max(0, (face.y - face.height * .55) * h);
  const right = Math.min(w, (face.x + face.width * 1.4) * w), bottom = Math.min(h, (face.y + face.height * 1.35) * h);
  const scale = 511 / Math.max(right - left, bottom - top), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((right - left) * scale)); canvas.height = Math.max(1, Math.round((bottom - top) * scale));
  const ctx = canvas.getContext("2d")!; ctx.fillStyle = "#b8b8b8"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, left, top, right-left, bottom-top, 0, 0, canvas.width, canvas.height);
  return canvasBlob(canvas);
}
