export type Asset = { $asset: string; type: string; size: number };
/** The request got no answer from our server, so an operation that is safe to repeat may be sent again. */
export class ConnectionError extends Error {}
/** Repeats `work` after a lost connection. Only for operations the server accepts twice. */
export async function retryConnection<T>(work: () => Promise<T>, delaysMs: readonly number[] = [2_000, 5_000]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await work(); }
    catch (error) {
      const delay = delaysMs[attempt];
      if (!(error instanceof ConnectionError || error instanceof TypeError) || delay === undefined) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}
const blobAssets = new WeakMap<Blob, Asset>();
const assetCache = new Map<string, Promise<Blob>>();

function encode(value: any, form: FormData, uploads: Map<Blob, string>): any {
  if (value === undefined) return { $undefined: true };
  if (value instanceof Blob) {
    const known = blobAssets.get(value); if (known) return known;
    let key = uploads.get(value);
    if (!key) { key = `file${uploads.size}`; uploads.set(value, key); form.set(key, value, key); }
    return { $upload: key };
  }
  if (Array.isArray(value)) return value.map(item => encode(item, form, uploads));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key,item]) => [key, encode(item,form,uploads)]));
  return value;
}
/** Reference of a saved image, whether or not its bytes were downloaded. */
export function assetOf(value: unknown): Asset | undefined {
  if (value instanceof Blob) return blobAssets.get(value);
  return value && typeof value === "object" && "$asset" in value && typeof value.$asset === "string" ? value as Asset : undefined;
}
/** Downloads every image referenced inside `value`. */
export async function hydrate(value: any): Promise<any> {
  if (!value || typeof value !== "object" || value instanceof Blob) return value;
  if (typeof value.$asset === "string") {
    const asset = value as Asset;
    if (!assetCache.has(asset.$asset)) {
      assetCache.set(asset.$asset, fetch(`/api/assets/${asset.$asset}`).then(async response => {
        if (!response.ok) throw new Error("Không tải được ảnh đã lưu trên máy chủ.");
        const blob = await response.blob(); blobAssets.set(blob, asset); return blob;
      }).catch(error => { assetCache.delete(asset.$asset); throw error; }));
    }
    return assetCache.get(asset.$asset);
  }
  if (Array.isArray(value)) return Promise.all(value.map(hydrate));
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key,item]) => [key, await hydrate(item)])));
}
export async function rawDataCall<T = any>(operation: string, args: unknown = {}, timeoutMs = 120_000): Promise<T> {
  return hydrate(await recordCall(operation, args, timeoutMs));
}
/** Same call, but saved images stay as references: nothing is downloaded until it is needed. */
export async function recordCall(operation: string, args: unknown = {}, timeoutMs = 120_000): Promise<unknown> {
  const form = new FormData(), uploads = new Map<Blob,string>();
  const json = JSON.stringify(encode(args, form, uploads));
  if (uploads.size) form.set("json", json);
  let response: Response;
  try {
    response = await fetch(`/api/data/${operation}`, { method: "POST", body: uploads.size ? form : json,
      headers: uploads.size ? undefined : { "Content-Type": "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") throw new Error("Mạng quá chậm nên chưa gửi xong dữ liệu. Hãy đổi Wi-Fi hoặc 4G rồi thử lại.");
    throw new ConnectionError("Không kết nối được máy chủ dữ liệu. Kiểm tra ứng dụng đang chạy rồi thử lại.");
  }
  const result = await response.json().catch(() => undefined);
  if (!result && response.status >= 500) throw new ConnectionError("Không kết nối được máy chủ dữ liệu. Hãy thử lại."); // Answered by a proxy, not by us.
  if (!response.ok || !result || !("value" in result)) throw new Error(result?.error ?? "Máy chủ chưa đọc được dữ liệu SQLite.");
  return result.value === null ? undefined : result.value;
}
export async function dataCall<T = any>(operation: string, args: unknown = {}): Promise<T> {
  const { ensureLegacyMigration } = await import("./legacy-migration");
  await ensureLegacyMigration();
  return rawDataCall<T>(operation, args);
}
