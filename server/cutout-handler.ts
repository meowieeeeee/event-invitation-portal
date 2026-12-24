import { PORTRAIT_MATTE_VERSION } from "../src/activate/matte-version.ts";
import { Readable } from "node:stream";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import { CutoutError, CutoutPool, type Cutout, type CutoutPoolOptions } from "./cutout-worker.ts";
import { BusyError } from "./concurrency.ts";
import { requestOrigin } from "./request-url.ts";
import { proxySafeStatus } from "./proxy-status.ts";
import { registerQueue } from "./queue-registry.ts";
import { provideService } from "./services.ts";

export function createCutoutHandler(run: (bytes: Uint8Array) => Promise<Cutout>, ready?: () => Promise<void>, analyze?: (bytes: Uint8Array) => Promise<Cutout>) {
  return async (request: Request): Promise<Response> => {
    const headers = { "Cache-Control": "no-store" };
    try {
      const origin = request.headers.get("origin");
      if (origin && origin !== new URL(request.url).origin) throw new CutoutError("Origin không được phép.", 403);
      if (request.method === "GET" && new URL(request.url).pathname === "/api/portrait/cutout/status" && ready) {
        await ready();
        return Response.json({ ready: true, model: "u2netp", faceDetector: "yunet-2023mar", matteVersion: PORTRAIT_MATTE_VERSION }, { headers });
      }
      if (request.method !== "POST") throw new CutoutError("Chỉ nhận yêu cầu POST.", 405);
      if (!/^image\/(png|jpeg)$/.test(request.headers.get("content-type") ?? "")) throw new CutoutError("Chọn ảnh PNG hoặc JPG để tách nền.", 415);
      const reader = request.body?.getReader();
      if (!reader) throw new CutoutError("Thiếu ảnh tách nền.", 400);
      const chunks: Uint8Array[] = []; let size = 0;
      while (true) {
        const part = await reader.read(); if (part.done) break;
        size += part.value.length;
        if (size > 20 * 1024 * 1024) { void reader.cancel(); throw new CutoutError("Ảnh tách nền vượt 20 MB.", 413); }
        chunks.push(part.value);
      }
      if (!size) throw new CutoutError("Thiếu ảnh tách nền.", 400);
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const png = bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
      const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      if (!png && !jpg) throw new CutoutError("Tệp ảnh không hợp lệ.", 400);
      if (new URL(request.url).pathname === "/api/portrait/analyze" && analyze) {
        const result = await analyze(bytes);
        return Response.json({ face: result.face, count: result.count }, { headers });
      }
      const result = await run(bytes);
      return new Response(new Uint8Array(result.bytes), { headers: { ...headers, "Content-Type": "image/png", "X-Portrait-Matte": `u2netp-v${PORTRAIT_MATTE_VERSION}`, "X-Cutout-Ms": String(result.elapsedMs) } });
    } catch (error) {
      if (error instanceof BusyError)
        return Response.json({ error: error.message, code: error.code }, { status: 429, headers: { ...headers, "Retry-After": String(error.retryAfterSec) } });
      return Response.json({ error: error instanceof CutoutError ? error.message : "Không xử lý được ảnh tách nền. Lượt tạo không bị trừ.", code: "PORTRAIT_CUTOUT_FAILED" }, { status: error instanceof CutoutError ? error.status : 503, headers });
    }
  };
}
export function cutoutProxy(root: string, python?: string, options: CutoutPoolOptions & { prewarm?: boolean } = {}): Plugin {
  const attach = (server: ViteDevServer | PreviewServer) => {
    const worker = new CutoutPool(root, python, options), handle = createCutoutHandler(bytes => worker.run(bytes), () => worker.ready(), bytes => worker.run(bytes, "face"));
    const unregister = registerQueue("cutout", () => worker.queueStage);
    const withdraw = provideService("cutout", (bytes, mode) => worker.run(bytes, mode));
    server.httpServer?.once("close", () => { unregister(); withdraw(); worker.close(); });
    // Production: load the models at boot (~30 s cold start) instead of on the first guest.
    if (options.prewarm) void worker.ready().then(() => console.log("Bộ tách nền đã sẵn sàng."), () => console.warn("Chưa khởi động được bộ tách nền; sẽ thử lại khi có yêu cầu."));
    server.middlewares.use(async (req, res, next) => {
      if (!["/api/portrait/cutout", "/api/portrait/cutout/status", "/api/portrait/analyze"].includes(req.url?.split("?")[0] ?? "")) return next();
      try {
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        const request = new Request(new URL(req.url ?? "/", requestOrigin(req)), { method: req.method, headers,
          ...(!["GET","HEAD"].includes(req.method ?? "GET") ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: "half" } : {}) } as RequestInit);
        const response = await handle(request);
        res.statusCode = proxySafeStatus(response.status); response.headers.forEach((value,key) => res.setHeader(key,value));
        if (response.body) Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).pipe(res); else res.end();
      } catch { res.statusCode = 503; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ error: "Không kết nối được bộ tách nền local.", code: "PORTRAIT_CUTOUT_FAILED" })); }
    });
  };
  return { name: "event-portal-local-cutout", configureServer: attach, configurePreviewServer: attach };
}
