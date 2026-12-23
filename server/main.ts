/** Production entry: same API middlewares as `npm run dev`, without Vite.
 * Serves the built SPA from dist/ and /api/* from the plugin middlewares. */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { dataProxy } from "./data-handler.ts";
import { cutoutProxy } from "./cutout-handler.ts";
import { portraitProxy } from "./portrait-handler.ts";
import { logoProxy } from "./logo-handler.ts";
import { envNumber } from "./concurrency.ts";

type Middleware = (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => unknown;
const env = process.env, root = process.cwd(), dist = resolve(root, "dist");
const port = envNumber(env.PORT, 8080, 1, 65535);
const log = (level: "info" | "warn" | "error", message: string, context: Record<string, unknown> = {}) =>
  console[level](JSON.stringify({ time: new Date().toISOString(), level, message, ...context }));

if (env.EVENT_PORTAL_TEST_MODE === "1") { log("error", "EVENT_PORTAL_TEST_MODE=1 bật endpoint reset dữ liệu; không được dùng cho production."); process.exit(1); }
if (!existsSync(join(dist, "index.html"))) { log("error", "Thiếu dist/index.html. Chạy npm run build trước khi start."); process.exit(1); }
if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) log("warn", "Chưa có ADMIN_USERNAME/ADMIN_PASSWORD: đăng nhập sẽ trả lỗi 503.");
if (!env.ADMIN_DELETE_PASSWORD) log("warn", "Chưa có ADMIN_DELETE_PASSWORD: không import và không xóa được nhân viên.");
else if (env.ADMIN_DELETE_PASSWORD === env.ADMIN_PASSWORD) log("warn", "ADMIN_DELETE_PASSWORD đang trùng ADMIN_PASSWORD: mật khẩu cấp 2 không còn tác dụng bảo vệ.");
if (!env.BFL_API_KEY?.trim()) log("warn", "Chưa có BFL_API_KEY: không tạo được chân dung.");

const imageDir = env.EVENT_PORTAL_IMAGE_DIR?.trim() ? resolve(root, env.EVENT_PORTAL_IMAGE_DIR.trim()) : undefined;
const credentials = { account: env.CLOUDFLARE_ACCOUNT_ID?.trim() || undefined, token: env.CLOUDFLARE_API_TOKEN?.trim() || undefined };
const plugins = [
  dataProxy(resolve(root, env.EVENT_PORTAL_DB_PATH || "data/event-portal.sqlite"), false, { username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD, secondPassword: env.ADMIN_DELETE_PASSWORD }, imageDir, env.CUTOUT_PYTHON),
  cutoutProxy(root, env.CUTOUT_PYTHON, {
    workers: envNumber(env.CUTOUT_WORKERS, 2, 1, 8), threads: envNumber(env.CUTOUT_THREADS, 2, 1, 8), maxQueue: envNumber(env.CUTOUT_MAX_QUEUE, 24, 1, 200), prewarm: true,
  }),
  portraitProxy({ apiKey: env.BFL_API_KEY?.trim() || undefined }, {
    concurrency: envNumber(env.PORTRAIT_CONCURRENCY, 4, 1, 32), maxQueue: envNumber(env.PORTRAIT_MAX_QUEUE, 40, 0, 500), maxWaitMs: envNumber(env.PORTRAIT_MAX_WAIT_MS, 90_000, 5_000, 240_000),
  }),
  logoProxy(credentials),
];

const stack: Middleware[] = [];
const server = createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  const path = req.url?.split("?")[0] ?? "/";
  if (path === "/healthz") { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end('{"ok":true}'); return; }
  let index = 0;
  const next = (error?: unknown) => {
    if (error) return fail(res, error, req);
    const middleware = stack[index++];
    if (!middleware) return serveStatic(req, res);
    try {
      const result = middleware(req, res, next);
      if (result instanceof Promise) result.catch(cause => fail(res, cause, req));
    } catch (cause) { fail(res, cause, req); }
  };
  next();
});
// Reuse the Vite plugin hooks: they only need `middlewares.use` and `httpServer` (close → SQLite/worker shutdown).
const host = { middlewares: { use: (fn: Middleware) => { stack.push(fn); } }, httpServer: server };
for (const plugin of plugins) (plugin.configureServer as unknown as (server: typeof host) => void)(host);

function fail(res: ServerResponse, error: unknown, req: IncomingMessage) {
  log("error", "Unhandled request error", { method: req.method, path: req.url?.split("?")[0], error: error instanceof Error ? error.message : String(error) });
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(500, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ error: "Máy chủ gặp lỗi. Hãy thử lại." }));
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain; charset=utf-8",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".wasm": "application/wasm", ".onnx": "application/octet-stream",
};
function sendFile(req: IncomingMessage, res: ServerResponse, file: string, cache: string) {
  const { size, mtimeMs } = statSync(file), etag = `W/"${size.toString(36)}-${Math.floor(mtimeMs).toString(36)}"`;
  res.setHeader("ETag", etag);
  if (req.headers["if-none-match"]?.split(",").some(value => value.trim() === etag)) { res.writeHead(304, { "Cache-Control": cache }); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream", "Content-Length": size, "Cache-Control": cache });
  if (req.method === "HEAD") { res.end(); return; }
  createReadStream(file).on("error", () => res.destroy()).pipe(res);
}
function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const raw = req.url?.split("?")[0] ?? "/";
  if (raw.startsWith("/api/")) { res.writeHead(404, { "Content-Type": "application/json" }); res.end('{"error":"Không tìm thấy API."}'); return; }
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, { Allow: "GET, HEAD" }); res.end(); return; }
  let path: string;
  try { path = decodeURIComponent(raw); } catch { res.writeHead(400); res.end(); return; }
  const file = resolve(dist, `.${path}`);
  if (file.startsWith(dist + sep) && existsSync(file) && statSync(file).isFile())
    return sendFile(req, res, file, path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : /\.(webp|png|jpe?g|svg|woff2?|ttf|mp4)$/i.test(path) ? "public, max-age=86400" : "public, max-age=300");
  // Missing files under a file-like path are real 404s (never index.html served as an image).
  if (extname(path)) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); res.end("Not found"); return; }
  sendFile(req, res, join(dist, "index.html"), "no-cache");
}

server.keepAliveTimeout = 65_000; // Longer than the reverse proxy's idle timeout.
server.headersTimeout = 70_000;
server.requestTimeout = 0;         // Uploads are size-limited by handlers; generation may take minutes.
server.listen(port, "0.0.0.0", () => log("info", "Event Invitation Portal đang chạy", { port, imageDir: imageDir ?? "(SQLite BLOB)", trustProxy: env.TRUST_PROXY === "1" }));

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => {
  if (stopping) return; stopping = true;
  log("info", "Đang dừng máy chủ", { signal });
  server.close(() => process.exit(0)); // 'close' also closes SQLite and the Python workers.
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 15_000).unref();
});
