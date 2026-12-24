import { lookup } from "node:dns/promises";
import { Readable } from "node:stream";
import type { Plugin } from "vite";
import { MODELS } from "../src/activate/types.ts";
import { BusyError, Limiter, type LimiterOptions } from "./concurrency.ts";
import { requestOrigin } from "./request-url.ts";
import { proxySafeStatus } from "./proxy-status.ts";
import { registerQueue } from "./queue-registry.ts";
import { provideService } from "./services.ts";
import { JOB_ID, JOB_RESULT_HEADER, PortraitJobs, pendingJob } from "./portrait-jobs.ts";

type ErrorDetails = { upstreamStatus?: number; providerCodes?: number[]; requestId?: string; networkCode?: string; code?: string };
const json = (error: string, status: number, details: ErrorDetails = {}, extraHeaders: Record<string, string> = {}) =>
  Response.json(
    { error, ...details },
    { status, headers: { "Cache-Control": "no-store", ...extraHeaders } },
  );
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  signal?.throwIfAborted();
  const onAbort = () => { clearTimeout(timer); reject(signal?.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
  signal?.addEventListener("abort", onAbort, { once: true });
});
/** The connection was never made, so the provider cannot have started (or charged for) an image. */
const CONNECT_FAILURES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
const networkCode = (error: unknown) => {
  const code = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code;
  return typeof code === "string" && /^[A-Z0-9_]{3,40}$/.test(code) ? code : undefined;
};
/** How long polls and downloads may keep failing before an image that is already paid for is given up.
 * The provider keeps a finished image much longer than this. */
const PATIENCE_MS = 45_000;
/** Which provider server refused us and where its name points: a name resolved to 127.0.0.1 or 0.0.0.0 is a DNS block. */
async function logUnreachable(step: string, url: URL, code: string | undefined) {
  const addresses = await lookup(url.hostname, { all: true }).then(found => found.map(entry => entry.address), error => [String((error as NodeJS.ErrnoException).code)]);
  console.warn(JSON.stringify({ time: new Date().toISOString(), level: "warn", message: "Không nối được máy chủ BFL, lỗi mạng", step, host: url.hostname, addresses, networkCode: code }));
}
async function limitedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Thiếu ảnh chân dung.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 12 * 1024 * 1024) {
      void reader.cancel();
      throw new Error("Dữ liệu vượt quá giới hạn ảnh.");
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
function imageDimensions(bytes: Uint8Array): [number, number] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    bytes.length > 24 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71
  )
    return [view.getUint32(16), view.getUint32(20)];
  if (bytes[0] !== 255 || bytes[1] !== 216) return;
  let pos = 2;
  while (pos + 8 < bytes.length) {
    if (bytes[pos] !== 255) return;
    const marker = bytes[pos + 1];
    pos += 2;
    if (marker === 217 || marker === 218) return;
    const length = view.getUint16(pos);
    if (length < 2 || pos + length > bytes.length) return;
    if (
      [
        192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207,
      ].includes(marker)
    )
      return [view.getUint16(pos + 5), view.getUint16(pos + 3)];
    pos += length;
  }
}
const SUBMIT_URL = "https://api.bfl.ai/v1/flux-3.1-image";
export type PortraitDefaults = { apiKey?: string };
export type PortraitOptions = Partial<LimiterOptions> & {
  limiter?: Limiter;
  /** Delays before re-sending a request BFL rejected as overloaded/rate-limited. */
  retryDelaysMs?: number[];
  /** How long polls and the download may keep failing in a row. */
  patienceMs?: number;
  /** Upper bound for the whole upstream phase (all retries) once a slot is held. */
  upstreamBudgetMs?: number;
};
export function createPortraitHandler(
  fetcher: typeof fetch = fetch,
  defaults: PortraitDefaults = {},
  options: PortraitOptions = {},
) {
  const limiter = options.limiter ?? new Limiter({ concurrency: options.concurrency ?? 4, maxQueue: options.maxQueue ?? 40, maxWaitMs: options.maxWaitMs ?? 90_000 });
  const retryDelays = options.retryDelaysMs ?? [2_000, 5_000];
  const budgetMs = options.upstreamBudgetMs ?? 170_000, patienceMs = options.patienceMs ?? PATIENCE_MS;
  /** `onStart` runs when the request leaves the queue and the provider is called. */
  return async (request: Request, onStart?: () => void): Promise<Response> => {
    if (request.method !== "POST") return json("Chỉ nhận yêu cầu POST.", 405);
    const apiKey = defaults.apiKey?.trim();
    if (!apiKey || /[\r\n]/.test(apiKey))
      return json("Dịch vụ chân dung chưa có BFL_API_KEY hợp lệ trên máy chủ.", 401);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data"))
      return json("Cần gửi ảnh bằng FormData.", 415);
    try {
      const bytes = await limitedBody(request);
      const form = await new Response(bytes, {
        headers: { "Content-Type": request.headers.get("content-type")! },
      }).formData();
      if (
        [...form.keys()].some(
          (k) =>
            ![
              "model",
              "prompt",
              "input_image_0",
              "input_image_1",
              "input_image_2",
              "input_image_3",
              "seed",
            ].includes(k),
        )
      )
        return json("Yêu cầu chứa trường ngoài cấu hình tạo chân dung.", 400);
      const model = form.get("model") ?? MODELS.flux31Fast,
        rawPrompt = form.get("prompt"),
        seed = form.get("seed");
      if (model !== MODELS.flux31Fast)
        return json("Model tạo chân dung chưa hợp lệ. Hãy tải lại trang.", 400, { code: "INVALID_PORTRAIT_MODEL" });
      if (typeof rawPrompt !== "string" || !rawPrompt.trim())
        return json("Câu lệnh tạo chân dung không được để trống.", 400, { code: "INVALID_PORTRAIT_PROMPT" });
      // Multipart serialisation changes LF to CRLF. Count the same canonical
      // text that the client built, then send it unchanged to the provider.
      const prompt = rawPrompt.replace(/\r\n?/g, "\n");
      if (prompt.length > 4000)
        return json("Câu lệnh tạo chân dung vượt giới hạn 4.000 ký tự.", 400, { code: "PORTRAIT_PROMPT_TOO_LONG" });
      if (
        seed !== null &&
        (typeof seed !== "string" ||
          !/^\d{1,10}$/.test(seed) ||
          Number(seed) > 4294967295)
      )
        return json("Seed tạo hình chưa hợp lệ.", 400);
      const input = new FormData();
      input.set("prompt", prompt);
      input.set("width", "768");
      input.set("height", "1024");
      if (seed !== null) input.set("seed", seed);
      // Preserve the four reference slots used by the portrait clients.
      for (const key of ["input_image_0", "input_image_1", "input_image_2", "input_image_3"]) {
        const file = form.get(key);
        if (!file && key !== "input_image_0") continue;
        if (
          !(file instanceof Blob) ||
          !["image/jpeg", "image/png"].includes(file.type) ||
          file.size > 5 * 1024 * 1024
        )
          return json("Ảnh tham chiếu phải là JPG/PNG tối đa 5 MB.", 400);
        const dimensions = imageDimensions(
          new Uint8Array(await file.arrayBuffer()),
        );
        if (!dimensions || dimensions.some((n) => n < 1 || n >= 512))
          return json(
            "Ảnh tham chiếu cần được xử lý để cả hai chiều nhỏ hơn 512 px.",
            400,
          );
        input.set(
          key,
          file,
          `${key}.${file.type === "image/png" ? "png" : "jpg"}`,
        );
      }
      // Validation above runs before queueing; only the provider call holds a slot.
      return await limiter.run(() => { onStart?.(); return relay(input, apiKey, request.signal); }, request.signal);
    } catch (error) {
      if (error instanceof BusyError)
        return json(error.message, 429, { code: error.code }, { "Retry-After": String(error.retryAfterSec) });
      if (request.signal.aborted) return json("Người dùng đã hủy yêu cầu.", 499);
      if (error instanceof Error && error.name === "TimeoutError")
        return json(
          "Tạo chân dung quá thời gian chờ. Hãy thử lại; bản đã tạo trước đó vẫn được giữ.",
          504,
        );
      return json(
        error instanceof Error && /vượt quá|Thiếu ảnh/.test(error.message)
          ? error.message
          : "Không đọc được yêu cầu tạo chân dung.",
        400,
      );
    }
  };

  async function relay(input: FormData, apiKey: string, clientSignal: AbortSignal): Promise<Response> {
    const signal = AbortSignal.any([AbortSignal.timeout(budgetMs), clientSignal]);
    const headers = { "x-key": apiKey, "Content-Type": "application/json" };
    const images: string[] = [];
    for (let i = 0; i < 4; i++) {
      const image = input.get(`input_image_${i}`);
      if (image instanceof Blob) images.push(`data:${image.type};base64,${Buffer.from(await image.arrayBuffer()).toString("base64")}`);
    }
    const payload = JSON.stringify({
      prompt: input.get("prompt"), images, mode: "fast", width: 768, height: 1024,
      // FLUX 3.1 does not expose a seed parameter; retain it only in saved client metadata.
      output_format: "png",
    });
    const providerError = (status: number) => {
      const details = { upstreamStatus: status };
      if (status === 401 || status === 403) return json("BFL từ chối API key hoặc quyền sử dụng model. Hãy kiểm tra BFL_API_KEY.", 403, details);
      if (status === 402) return json("Tài khoản BFL đã hết hạn mức tạo ảnh.", 429, { ...details, code: "PROVIDER_QUOTA" });
      if (status === 429) return json("BFL đang quá tải. Hãy thử lại sau.", 429, { ...details, code: "PROVIDER_BUSY" });
      if (status === 408 || status === 504) return json("BFL quá thời gian xử lý ảnh. Hãy thử lại sau.", 504, details);
      return json("BFL từ chối yêu cầu hoặc gặp lỗi khi tạo ảnh. Hãy thử lại sau.", 502, details);
    };
    // Only send the API key to BFL API hosts, never to image delivery URLs.
    const trustedURL = (value: unknown, polling: boolean) => {
      if (typeof value !== "string") throw new Error("Invalid provider URL");
      const url = new URL(value);
      const allowed = polling
        ? /^(?:api|api\.[a-z0-9-]+|api-[a-z0-9-]+)\.bfl\.ai$/.test(url.hostname)
        : url.hostname === "delivery.bfl.ai" || url.hostname.endsWith(".bfl.ai");
      if (url.protocol !== "https:" || url.username || url.password || url.port || !allowed) throw new Error("Invalid provider URL");
      return url;
    };
    const submittedAt = Date.now();
    try {
      let submitted: Response;
      for (let attempt = 0; ; attempt++) {
        const delay = retryDelays[attempt];
        try { submitted = await fetcher(SUBMIT_URL, { method: "POST", headers, body: payload, signal, redirect: "error" }); }
        catch (error) {
          if (!signal.aborted) void logUnreachable("submit", new URL(SUBMIT_URL), networkCode(error));
          if (signal.aborted || delay === undefined || !CONNECT_FAILURES.has(networkCode(error) ?? "")) throw error;
          await sleep(delay, signal); continue;
        }
        if (![429, 502, 503].includes(submitted.status) || delay === undefined) break;
        await submitted.body?.cancel();
        await sleep(delay, signal);
      }
      if (!submitted.ok) return providerError(submitted.status);
      const job = await submitted.json();
      const pollingURL = trustedURL(job?.polling_url, true);
      // The image is already being made: a short network drop must not throw it away.
      const patient = async (step: string, url: URL, init: RequestInit): Promise<Response> => {
        for (let since = 0; ;) {
          try { return await fetcher(url, { ...init, signal, redirect: "error" }); }
          catch (error) {
            const code = networkCode(error); if (signal.aborted) throw error;
            if (!since) { since = Date.now(); void logUnreachable(step, url, code); }
            if (!code || Date.now() - since >= patienceMs) throw error;
            await sleep(Math.min(1_000, patienceMs), signal);
          }
        }
      };
      while (true) {
        signal.throwIfAborted();
        const poll = await patient("poll", pollingURL, { headers });
        if (!poll.ok) {
          if (poll.status === 429 || poll.status >= 500) {
            await poll.body?.cancel();
            await sleep(1_000, signal);
            continue;
          }
          return providerError(poll.status);
        }
        const result = await poll.json();
        if (["Request Moderated", "Content Moderated"].includes(result?.status))
          return json("BFL đã chặn yêu cầu hoặc kết quả bằng bộ lọc nội dung. Hãy chọn ảnh khác hoặc điều chỉnh mô tả.", 422, { code: "PORTRAIT_OUTPUT_FLAGGED" });
        if (result?.status === "Ready") {
          const readyAt = Date.now();
          const imageURL = trustedURL(result.result?.sample, false);
          const response = await patient("download", imageURL, {});
          if (!response.ok) return providerError(response.status);
          const reader = response.body?.getReader();
          if (!reader) return json("BFL trả ảnh rỗng.", 502);
          const chunks: Uint8Array[] = [];
          let size = 0;
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.length;
            if (size > 20 * 1024 * 1024) { await reader.cancel(); return json("Ảnh AI trả về vượt giới hạn.", 502); }
            chunks.push(part.value);
          }
          const image = Buffer.concat(chunks);
          const png = image[0] === 137 && image[1] === 80 && image[2] === 78 && image[3] === 71;
          const jpg = image[0] === 255 && image[1] === 216 && image[2] === 255;
          if (!png && !jpg) return json("BFL không trả ảnh JPG/PNG hợp lệ.", 502);
          return new Response(image, { headers: { "Content-Type": png ? "image/png" : "image/jpeg", "Server-Timing": `draw;dur=${readyAt - submittedAt}, download;dur=${Date.now() - readyAt}`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
        }
        if (!["Pending", "Reasoning", "Generating"].includes(result?.status))
          return json("BFL chưa tạo được ảnh hợp lệ. Hãy thử lại.", 502);
        await sleep(1_000, signal);
      }
    } catch (error) {
      if (clientSignal.aborted) throw error;
      if (signal.aborted || (error instanceof Error && error.name === "TimeoutError"))
        return json("Dịch vụ AI quá thời gian chờ. Hãy thử lại sau.", 504);
      return json("Không kết nối được dịch vụ tạo ảnh BFL hoặc phản hồi không hợp lệ.", 502, { networkCode: networkCode(error) });
    }
  }
}

/** One line per request: how long it took and, on failure, why. Never logs the prompt, photos or key. */
async function logged(work: Promise<Response>): Promise<Response> {
  const started = Date.now(), response = await work, ok = response.ok;
  const details: Record<string, unknown> = ok ? {} : await response.clone().json().catch(() => ({}));
  console[ok ? "log" : "warn"](JSON.stringify({ time: new Date().toISOString(), level: ok ? "info" : "warn", message: ok ? "Đã tạo chân dung" : "Tạo chân dung lỗi", status: response.status, ms: Date.now() - started, ...(ok ? { timing: response.headers.get("server-timing") ?? undefined } : {}),
    ...(ok ? {} : { error: details.error, code: details.code, upstreamStatus: details.upstreamStatus, networkCode: details.networkCode }) }));
  return response;
}

export function portraitProxy(defaults: PortraitDefaults = {}, options: PortraitOptions = {}): Plugin {
  const limiter = options.limiter ?? new Limiter({ concurrency: options.concurrency ?? 4, maxQueue: options.maxQueue ?? 40, maxWaitMs: options.maxWaitMs ?? 90_000 });
  const handle = createPortraitHandler(fetch, defaults, { ...options, limiter });
  const jobs = new PortraitJobs();
  const attach = (server: {
    middlewares: {
      use: (
        fn: (
          req: import("node:http").IncomingMessage,
          res: import("node:http").ServerResponse,
          next: () => void,
        ) => void,
      ) => unknown;
    };
    httpServer?: { once: (event: "close", listener: () => void) => unknown } | null;
  }) => {
    const unregister = registerQueue("portrait", () => {
      const stats = limiter.stats;
      return { running: stats.running, queued: stats.queued, capacity: stats.concurrency, maxQueue: stats.maxQueue };
    });
    const withdraw = provideService("generate", (request, onStart) => logged(handle(request, onStart)));
    server.httpServer?.once("close", () => { unregister(); withdraw(); jobs.close(); });
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split("?")[0];
      if (!path?.startsWith("/api/portrait/")) {
        next();
        return;
      }
      let response!: Response;
      try {
        const url = new URL(req.url!, requestOrigin(req));
        if (req.headers.origin && req.headers.origin !== url.origin)
          response = json("Origin không được phép.", 403);
        else if (path === "/api/portrait/status")
          response = Response.json({
            available: true,
            configured: !!defaults.apiKey?.trim(),
            provider: "Black Forest Labs",
            mode: "fast",
            model: MODELS.flux31Fast,
          });
        else if (path.startsWith("/api/portrait/jobs/")) {
          const id = path.slice("/api/portrait/jobs/".length);
          response = req.method !== "GET" ? json("Chỉ nhận yêu cầu GET.", 405) : JOB_ID.test(id) ? await jobs.result(id) : json("Không tìm thấy dịch vụ.", 404);
        }
        else if (path !== "/api/portrait/generate")
          response = json("Không tìm thấy dịch vụ.", 404);
        else {
          const headers = new Headers();
          for (const [name, value] of Object.entries(req.headers))
            if (value)
              headers.set(
                name,
                Array.isArray(value) ? value.join(", ") : value,
              );
          // Abort queued/in-flight work when the browser disconnects.
          const disconnect = new AbortController();
          res.once("close", () => { if (!res.writableFinished) disconnect.abort(); });
          const init: RequestInit & { duplex?: string } = {
            method: req.method,
            headers,
            signal: disconnect.signal,
          };
          if (req.method !== "GET" && req.method !== "HEAD") {
            init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
            init.duplex = "half";
          }
          const jobId = req.headers["x-portrait-job-id"];
          if (typeof jobId === "string" && JOB_ID.test(jobId) && req.method === "POST") {
            // Take the whole upload first, then answer at once; the browser polls /jobs/:id.
            const request = new Request(url, init);
            let body: Uint8Array<ArrayBuffer> | undefined;
            try { body = await limitedBody(request); }
            catch (error) { response = json(error instanceof Error && /vượt quá|Thiếu ảnh/.test(error.message) ? error.message : "Không đọc được yêu cầu tạo chân dung.", 400); }
            if (body) {
              jobs.start(jobId, signal => logged(handle(new Request(url, { method: "POST", headers: { "Content-Type": headers.get("content-type") ?? "" }, body, signal }))));
              response = pendingJob(jobId);
            }
          } else response = await logged(handle(new Request(url, init)));
        }
      } catch {
        response = json("Không kết nối được dịch vụ tạo chân dung.", 502);
      }
      if (!response.headers.has(JOB_RESULT_HEADER) && response.status !== 202) response.headers.set(JOB_RESULT_HEADER, "done");
      res.writeHead(proxySafeStatus(response.status), Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
  };
  return {
    name: "activate-portrait-proxy",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
