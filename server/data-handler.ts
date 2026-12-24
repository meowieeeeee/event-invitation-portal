import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import { Readable, pipeline } from "node:stream";
import { createReadStream } from "node:fs";
import { SqliteStore, StoreError } from "./sqlite-store.ts";
import { storeService } from "./store-service.ts";
import { PortalAuth, type PortalCredentials } from "./portal-auth.ts";
import { createThumbnailer, type SmallSize, type Thumbnailer } from "./thumbnail.ts";
import { requestOrigin } from "./request-url.ts";
import { AttemptQuerySchema } from "../src/campaign/attempt-log.ts";
import { readAttemptLog } from "./attempt-log.ts";
import { readQueue } from "./queue-registry.ts";
import { service } from "./services.ts";
import { Composer } from "./composer.ts";
import { envNumber } from "./concurrency.ts";
import { InvitationJobs, createInvitationHandler } from "./invitation-jobs.ts";
import { SECOND_PASSWORD_OPERATIONS, SecondPasswordSchema } from "../src/campaign/second-password.ts";
import { DeleteEmployeeSchema, type DeletedEmployee } from "../src/campaign/delete-employee.ts";
import type { ClearedData } from "../src/campaign/clear-data.ts";
import type { QueueStatus, QueueStep } from "../src/campaign/queue-status.ts";

/** Live queue counters + reserved attempts in SQLite; read-only, admin only. */
type JobLoad = { stageOf: (attemptId: string) => QueueStep["stage"] | undefined; steps: Omit<QueueStep, "capacity">[]; maxPeople: number; composers: number };
function queueStatus(db: SqliteStore, load?: () => JobLoad): QueueStatus {
  const now = Date.now();
  const pendingAttempts = db.all<{ expiresAt: number }>("attempts", "AND status='pending'").filter(attempt => attempt.expiresAt > now).length;
  const portrait = readQueue("portrait"), cutout = readQueue("cutout"), jobs = load?.();
  // Face check and cutout share the Python workers.
  const drawing = portrait?.capacity ?? 1, cutting = cutout?.capacity ?? 1;
  const capacity: Record<QueueStep["stage"], number> = { identity: cutting, queued: drawing, portrait: drawing, cutout: cutting, compose: jobs?.composers ?? 1 };
  return { portrait, cutout, steps: jobs?.steps.map(step => ({ ...step, capacity: capacity[step.stage] })) ?? [], maxPeople: jobs?.maxPeople ?? 1, pendingAttempts, at: now };
}

async function limitedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new StoreError("Thiếu dữ liệu yêu cầu.");
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.byteLength;
    if (size > 260 * 1024 * 1024) { void reader.cancel(); throw new StoreError("Dữ liệu vượt quá 260 MB.", 413); }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}
async function decode(value: any, form: FormData | undefined, db: SqliteStore, uploads: Map<string, unknown>, depth = 0): Promise<any> {
  if (depth > 40) throw new StoreError("Dữ liệu lồng quá nhiều cấp.");
  if (!value || typeof value !== "object") return value;
  if (value.$undefined === true) return undefined;
  if (typeof value.$upload === "string") {
    if (uploads.has(value.$upload)) return uploads.get(value.$upload);
    const file = form?.get(value.$upload);
    if (!(file instanceof Blob) || file.size > 200 * 1024 * 1024) throw new StoreError("Ảnh hoặc video tải lên chưa hợp lệ.");
    const asset = db.asset(new Uint8Array(await file.arrayBuffer()), file.type || "application/octet-stream");
    uploads.set(value.$upload, asset); return asset;
  }
  if (typeof value.$asset === "string") {
    const asset = db.assetInfo(value.$asset);
    if (!asset) throw new StoreError("Không tìm thấy ảnh đã lưu.", 404);
    return { $asset: value.$asset, type: asset.type, size: asset.size };
  }
  if (Array.isArray(value)) return Promise.all(value.map(item => decode(item, form, db, uploads, depth + 1)));
  const object = Object.create(null);
  for (const [key, item] of Object.entries(value)) {
    if (["__proto__", "prototype", "constructor"].includes(key)) throw new StoreError("Trường dữ liệu chưa hợp lệ.");
    object[key] = await decode(item, form, db, uploads, depth + 1);
  }
  return object;
}

/** Small JPEG copy, made on first request and kept on disk. Undefined when it cannot be made. */
async function smallImage(db: SqliteStore, id: string, size: SmallSize, make: Thumbnailer): Promise<Uint8Array | undefined> {
  try {
    const saved = db.readSmall(id, size); if (saved) return saved;
    const asset = db.getAsset(id);
    if (!asset || !String(asset.type).startsWith("image/")) return undefined;
    const small = await make(id, asset.bytes as Uint8Array, size);
    db.saveSmall(id, size, small);
    return small;
  } catch (error) {
    console.warn(JSON.stringify({ time: new Date().toISOString(), level: "warn", message: "Không tạo được ảnh xem trước", asset: id, error: error instanceof Error ? error.message : "Unknown error" }));
    return undefined;
  }
}

export function createDataHandler(db: SqliteStore, testMode = false, auth?: PortalAuth, makeThumbnail?: Thumbnailer, load?: () => JobLoad) {
  return async (request: Request): Promise<Response> => {
    const headers = { "Cache-Control": "no-store" };
    try {
      const url = new URL(request.url);
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) throw new StoreError("Origin không được phép.", 403);
      if (url.pathname.startsWith("/api/auth/") && auth) return await auth.handle(request, db);
      if (url.pathname === "/api/admin/queue") {
        if (request.method !== "GET") throw new StoreError("Chỉ nhận yêu cầu GET.", 405);
        if (!auth?.session(request, "admin")) throw new StoreError("Hãy đăng nhập tài khoản quản trị.", 401);
        return Response.json(queueStatus(db, load), { headers });
      }
      if (url.pathname === "/api/admin/attempts") {
        if (request.method !== "GET") throw new StoreError("Chỉ nhận yêu cầu GET.", 405);
        if (!auth?.session(request, "admin")) throw new StoreError("Hãy đăng nhập tài khoản quản trị.", 401);
        return Response.json(readAttemptLog(db, AttemptQuerySchema.parse(Object.fromEntries(url.searchParams)), id => load?.().stageOf(id)), { headers });
      }
      if (url.pathname.startsWith("/api/assets/")) {
        if (auth && !auth.session(request, "admin") && !auth.session(request, "employee")) throw new StoreError("Hãy đăng nhập để xem thiệp.", 401);
        if (!["GET", "HEAD"].includes(request.method)) throw new StoreError("Chỉ nhận yêu cầu GET.", 405);
        const [, id, small] = /^\/api\/assets\/([a-f0-9]{64})(?:\/(thumbnail|preview))?$/.exec(url.pathname) ?? [];
        if (!id) throw new StoreError("Không tìm thấy ảnh.", 404);
        if (small && makeThumbnail) {
          const bytes = await smallImage(db, id, small as SmallSize, makeThumbnail);
          if (bytes) return new Response(request.method === "HEAD" ? null : new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Content-Length": String(bytes.length), "Cache-Control": "private, max-age=86400, immutable", "X-Content-Type-Options": "nosniff" } });
        }
        const file = db.assetFile(id), asset = file ?? db.getAsset(id);
        if (!asset) throw new StoreError("Không tìm thấy ảnh.", 404);
        const size = Number(asset.size);
        const assetHeaders = new Headers({ "Content-Type": String(asset.type), "Cache-Control": small ? "no-store" : "private, max-age=86400, immutable", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", "ETag": `"${id}"` });
        const range = request.headers.get("range");
        let start = 0, end = size - 1, status = 200;
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
          start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
          end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
          if (start > end || start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
          status = 206; assetHeaders.set("Content-Range", `bytes ${start}-${end}/${size}`);
        }
        assetHeaders.set("Content-Length", String(end - start + 1));
        if (request.method === "HEAD") return new Response(null, { status, headers: assetHeaders });
        // Files on disk are streamed; legacy BLOBs are sliced from memory.
        const body = file ? Readable.toWeb(createReadStream(file.file, { start, end })) as ReadableStream<Uint8Array> : new Uint8Array((asset as { bytes: Uint8Array }).bytes.slice(start, end + 1));
        return new Response(body, { status, headers: assetHeaders });
      }
      if (request.method !== "POST") throw new StoreError("Chỉ nhận yêu cầu POST.", 405);
      const operation = url.pathname.slice("/api/data/".length);
      if (!operation || !/^[a-z/-]+$/.test(operation)) throw new StoreError("Không tìm thấy thao tác dữ liệu.", 404);
      if (!(testMode && operation.startsWith("test/"))) auth?.authorize(request, operation, db);
      const bytes = await limitedBody(request);
      const type = request.headers.get("content-type") ?? "";
      let form: FormData | undefined, input: unknown;
      if (type.startsWith("multipart/form-data")) {
        form = await new Response(bytes, { headers: { "Content-Type": type } }).formData();
        if (Array.from(form.keys()).length > 65) throw new StoreError("Quá nhiều tệp trong một yêu cầu.");
        const json = form.get("json"); if (typeof json !== "string") throw new StoreError("Thiếu thông tin yêu cầu.");
        input = JSON.parse(json);
      } else input = JSON.parse(new TextDecoder().decode(bytes));
      const args = await decode(input, form, db, new Map());
      if (!(testMode && operation.startsWith("test/"))) auth?.authorize(request, operation, db, args);
      if (SECOND_PASSWORD_OPERATIONS.has(operation)) {
        const password = SecondPasswordSchema.safeParse(args?.password);
        if (!password.success) throw new StoreError("Hãy nhập mật khẩu cấp 2.");
        if (!auth) throw new StoreError("Tài khoản không có quyền thực hiện thao tác này.", 403);
        auth.confirmSecondPassword(password.data);
        delete args.password; // Never reaches the data layer.
      }
      if (operation === "employees/delete") {
        const parsed = DeleteEmployeeSchema.safeParse(args);
        if (!parsed.success) throw new StoreError("Hãy chọn nhân viên cần xóa.");
        const deleted: DeletedEmployee = storeService(db, operation, parsed.data);
        auth?.revokeEmployee(deleted.id);
        console.log(JSON.stringify({ time: new Date().toISOString(), level: "info", message: "Đã xóa nhân viên", employeeId: deleted.id, code: deleted.code, images: deleted.images }));
        return Response.json({ value: deleted }, { headers });
      }
      if (operation === "employees/clear") {
        const cleared: ClearedData = storeService(db, operation);
        auth?.revokeAllEmployees();
        console.log(JSON.stringify({ time: new Date().toISOString(), level: "info", message: "Đã xóa toàn bộ dữ liệu", ...cleared }));
        return Response.json({ value: cleared }, { headers });
      }
      const value = storeService(db, operation, args, testMode);
      return Response.json({ value: value ?? null }, { headers });
    } catch (error) {
      const known = error instanceof StoreError;
      if (!known) console.error("SQLite request failed:", error instanceof Error ? error.message : "Unknown error");
      return Response.json({ error: known ? error.message : "Không thể lưu hoặc đọc dữ liệu trên máy chủ. Hãy thử lại.", ...(known && error.code ? { code: error.code } : {}) }, { status: known ? error.status : 500, headers });
    }
  };
}

export function dataProxy(path: string, testMode = false, credentials?: PortalCredentials, imageDir?: string, python?: string): Plugin {
  let database: SqliteStore | undefined;
  const auth = credentials ? new PortalAuth(credentials) : undefined, makeThumbnail = createThumbnailer(process.cwd(), python);
  const attach = (server: ViteDevServer | PreviewServer) => {
    const composer = new Composer(process.cwd(), envNumber(process.env.COMPOSE_WORKERS, 2, 1, 8));
    let jobs: InvitationJobs | undefined;
    const open = () => {
      if (!database) {
        database = new SqliteStore(path, { imageDir });
        const store = database;
        jobs = new InvitationJobs(store, { composer, cutout: service("cutout"), generate: service("generate"),
          // Ready before the guest and the dashboard ask for them.
          onCard: id => { for (const size of ["preview", "thumbnail"] as const) void smallImage(store, id, size, makeThumbnail); } });
        jobs.recover();
      }
      return { database, jobs: jobs! };
    };
    const getHandler = () => {
      const { database, jobs } = open(), data = createDataHandler(database, testMode, auth, makeThumbnail, () => ({ stageOf: id => jobs.stageOf(id), steps: jobs.load(), maxPeople: jobs.maxJobs, composers: composer.size })), invitations = createInvitationHandler(jobs, auth);
      return (request: Request) => new URL(request.url).pathname.startsWith("/api/invitations/") ? invitations(request) : data(request);
    };
    server.httpServer?.once("close", () => { jobs?.close(); composer.close(); database?.close(); database = undefined; });
    server.middlewares.use(async (req, res, next) => {
      if (auth && req.url?.startsWith("/api/portrait/")) {
        const access = new Request(requestOrigin(req), { headers: { cookie: req.headers.cookie ?? "" } });
        if (!auth.session(access, "employee") && !auth.session(access, "admin")) {
          res.statusCode = 401; res.setHeader("Content-Type", "application/json"); res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify({ error: "Hãy đăng nhập trước khi tạo chân dung." })); return;
        }
      }
      if (!req.url?.split("?")[0]?.match(/^\/api\/(data|assets|auth|admin|invitations)\//)) return next();
      try {
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
        const request = new Request(new URL(req.url, requestOrigin(req)), { method: req.method, headers,
          ...(!["GET","HEAD"].includes(req.method ?? "GET") ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: "half" } : {}) } as RequestInit);
        const response = await getHandler()(request);
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        // pipeline (not pipe) closes the image file when the guest disconnects mid-download.
        if (response.body) pipeline(Readable.fromWeb(response.body as import("node:stream/web").ReadableStream), res, () => {});
        else res.end();
      } catch {
        if (!res.headersSent) { res.statusCode = 500; res.setHeader("Content-Type", "application/json"); }
        res.end(JSON.stringify({ error: "Không mở được SQLite trên máy chủ." }));
      }
    });
  };
  return { name: "event-portal-sqlite", configureServer: attach, configurePreviewServer: attach };
}
