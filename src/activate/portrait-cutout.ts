import { cutoutPortrait } from "./design";
import { loadImage, canvasBlob } from "./images";
import { despillMagentaEdges } from "./despill";
import { retryConnection } from "./data-client";
import { fetchWithBusyRetry, type QueueWatcher } from "../campaign/busy-retry";

const pending = new WeakMap<Blob, Promise<Blob>>();
let readiness: Promise<void> | undefined;
export function ensureCutoutReady(): Promise<void> {
  if (!readiness) readiness = (async () => {
    let response: Response;
    try { response = await fetch("/api/portrait/cutout/status", { signal: AbortSignal.timeout(120_000), cache: "no-store" }); }
    catch { throw new Error("Không kết nối được bộ tách nền local. Hãy kiểm tra máy chủ rồi thử lại."); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ready !== true) throw new Error(data.error || "Chưa bật bộ tách nền local. Khởi động lại máy chủ sau khi chạy npm run setup:cutout.");
  })().catch(error => { readiness = undefined; throw error; });
  return readiness;
}
/** Local AI segmentation first; chroma cleanup only refines residual colour at edges. */
export function cutoutGeneratedPortrait(source: Blob, demo = false, queue: QueueWatcher = {}): Promise<Blob> {
  if (demo) return cutoutPortrait(source, { repair: true });
  const existing = pending.get(source); if (existing) return existing;
  const work = (async () => {
    let response: Response;
    try {
      response = await fetchWithBusyRetry(() => retryConnection(() => fetch("/api/portrait/cutout", { method: "POST", headers: { "Content-Type": source.type || "image/png" }, body: source, signal: AbortSignal.timeout(180_000) })), queue);
    } catch { throw new Error("Không kết nối được bộ tách nền local hoặc đã quá thời gian chờ. Lượt tạo không bị trừ."); }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Chưa bật dịch vụ tách nền local. Hãy khởi động lại máy chủ rồi thử lại.");
    }
    if (!response.headers.get("content-type")?.startsWith("image/png")) throw new Error("Bộ tách nền chưa trả ảnh PNG hợp lệ. Lượt tạo không bị trừ.");
    const result = await response.blob();
    // Chroma must inspect the original colours. Decontamination changes background RGB
    // and can hide a pink pocket from a later colour-only pass.
    const keyedBlob = await cutoutPortrait(source, { repair: true, magentaOnly: true });
    const [segmented, keyed] = await Promise.all([loadImage(result), loadImage(keyedBlob)]);
    const canvas = document.createElement("canvas"), mask = document.createElement("canvas");
    canvas.width = mask.width = segmented.naturalWidth; canvas.height = mask.height = segmented.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true })!, maskContext = mask.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(segmented, 0, 0); maskContext.drawImage(keyed, 0, 0, mask.width, mask.height);
    const pixels = context.getImageData(0,0,canvas.width,canvas.height), alpha = maskContext.getImageData(0,0,mask.width,mask.height).data;
    // Intersect masks without squaring existing soft alpha on previously cut PNGs.
    for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = Math.min(pixels.data[i], alpha[i]);
    if (keyedBlob !== source) despillMagentaEdges(pixels.data, canvas.width, canvas.height);
    context.putImageData(pixels,0,0);
    return canvasBlob(canvas);
  })();
  pending.set(source, work);
  work.catch(() => pending.delete(source));
  return work;
}
