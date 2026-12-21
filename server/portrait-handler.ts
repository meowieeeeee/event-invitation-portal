import { Readable } from "node:stream";
import type { Plugin } from "vite";
import { MODELS } from "../src/activate/types.ts";
import { BusyError, Limiter, type LimiterOptions } from "./concurrency.ts";
import { requestOrigin } from "./request-url.ts";
import { registerQueue } from "./queue-registry.ts";

type ErrorDetails = { upstreamStatus?: number; providerCodes?: number[]; requestId?: string; networkCode?: string; code?: string };
const json = (error: string, status: number, details: ErrorDetails = {}, extraHeaders: Record<string, string> = {}) =>
  Response.json(
    { error, ...details },
    { status, headers: { "Cache-Control": "no-store", ...extraHeaders } },
  );
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});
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
export type PortraitDefaults = { account?: string; token?: string };
export type PortraitOptions = Partial<LimiterOptions> & {
  limiter?: Limiter;
  /** Delays before re-sending a request Cloudflare rejected as overloaded/rate-limited. */
  retryDelaysMs?: number[];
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
  const budgetMs = options.upstreamBudgetMs ?? 170_000;
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return json("Chỉ nhận yêu cầu POST.", 405);
    const { account, token } = defaults;
    if (
      !account ||
      !/^[a-f\d]{32}$/i.test(account) ||
      !token ||
      token.length < 15
    )
      return json(
        "Dịch vụ chân dung chưa có cấu hình Cloudflare hợp lệ trên máy chủ.",
        401,
      );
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
      const model = form.get("model") ?? MODELS.klein4b,
        prompt = form.get("prompt"),
        seed = form.get("seed");
      if (
        model !== MODELS.klein4b ||
        typeof prompt !== "string" ||
        !prompt.trim() ||
        prompt.length > 4000
      )
        return json("Model hoặc câu lệnh tạo chân dung chưa hợp lệ.", 400);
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
      // Klein 4B supports four reference slots, all below 512px.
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
      return await limiter.run(() => relay(input, account, token, model as string, request.signal), request.signal);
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

  async function relay(input: FormData, account: string, token: string, model: string, clientSignal: AbortSignal): Promise<Response> {
    const deadline = Date.now() + budgetMs;
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await fetcher(
          `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: input,
            // Stop paying for a slot when the guest closed the tab.
            signal: AbortSignal.any([AbortSignal.timeout(Math.max(1_000, Math.min(150_000, deadline - Date.now()))), clientSignal]),
          },
        );
      } catch (error) {
        if (clientSignal.aborted) throw error;
        if (error instanceof Error && error.name === "TimeoutError")
          return json("Dịch vụ AI quá thời gian chờ. Hãy thử lại sau; lượt lỗi không bị trừ.", 504);
        const cause = (error as { cause?: { code?: unknown } })?.cause;
        const code = typeof cause?.code === "string" && /^[A-Z0-9_]{3,40}$/.test(cause.code) ? cause.code : undefined;
        return json(`Mất kết nối từ máy chủ tới Cloudflare${code ? ` (${code})` : ""}. Hãy kiểm tra kết nối rồi thử lại.`, 502, { networkCode: code });
      }
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        result?: { image?: string };
        errors?: { code?: number | string; message?: string }[];
      };
      const errors = Array.isArray(data?.errors) ? data.errors : [];
      const codes = [...new Set(errors.map(error => String(error.code ?? "")).filter(code => /^\d{1,8}$/.test(code)).map(Number))];
      const errorText = errors.map(error => typeof error.message === "string" ? error.message : "").join(" ");
      const quota = codes.includes(3036) || /quota|neuron|daily.*(?:limit|allocation)/i.test(errorText);
      const transient = !quota && (codes.includes(3040) || response.status === 429 || /rate.?limit/i.test(errorText));
      const delay = retryDelays[attempt];
      if (transient && delay !== undefined && Date.now() + delay + 20_000 < deadline) {
        await sleep(delay + Math.floor(Math.random() * 1_000), clientSignal);
        continue;
      }
      const ray = response.headers.get("cf-ray") ?? "";
      const details: ErrorDetails = { upstreamStatus: response.status, providerCodes: codes,
        requestId: /^[a-f\d]{16}(?:-[a-z]{3})?$/i.test(ray) ? ray : undefined };
      const diagnostic = [`HTTP ${response.status}`, codes.length ? `mã ${codes.join(", ")}` : ""].filter(Boolean).join("; ");
      const providerError = (message: string, status: number, code?: string) => json(`${message} (${diagnostic}).`, status, { ...details, code });
      // Return only numeric provider codes and the trace ID. Provider messages
      // can echo uploaded content, prompt text or credentials and stay private.
      if (codes.includes(5035))
        return providerError("Model tạo ảnh yêu cầu gói tài khoản phù hợp trên Cloudflare. Hãy kiểm tra quyền sử dụng model", 403);
      if ([401, 403].includes(response.status))
        return providerError("Cloudflare từ chối token hoặc quyền Workers AI. Hãy kiểm tra cấu hình", 403);
      if (codes.includes(3040))
        return providerError("Model tạo ảnh trên Cloudflare đang quá tải. Hãy thử lại sau", 429, "PROVIDER_BUSY");
      if (/output has been flagged|content has been flagged/i.test(errorText))
        return providerError("Cloudflare đã chặn kết quả bằng bộ lọc nội dung. Lượt tạo không bị trừ. Bạn có thể chọn ảnh khác hoặc điều chỉnh mô tả", 422, "PORTRAIT_OUTPUT_FLAGGED");
      if (quota)
        return providerError("Tài khoản Cloudflare đã hết hạn mức tạo ảnh. Hãy kiểm tra hạn mức của tài khoản", 429, "PROVIDER_QUOTA");
      if (response.status === 429 || /rate.?limit/i.test(errorText))
        return providerError("Cloudflare đang giới hạn số yêu cầu tạo ảnh. Hãy chờ rồi thử lại", 429, "PROVIDER_BUSY");
      if (response.status === 408 || codes.some(code => [3007, 3008].includes(code)))
        return providerError("Cloudflare quá thời gian xử lý ảnh. Hãy thử lại sau", 504);
      if (
        !response.ok ||
        data?.success === false
      )
        return providerError(response.status >= 500 ? "Dịch vụ Cloudflare đang gặp lỗi khi tạo ảnh. Hãy thử lại sau" : "Cloudflare từ chối yêu cầu tạo ảnh. Cần kiểm tra mã lỗi dịch vụ", 502);
      if (typeof data?.result?.image !== "string" || !data.result.image)
        return providerError("Cloudflare trả phản hồi không có ảnh hợp lệ", 502);
      if (data.result.image.length > 28_000_000)
        return providerError("Ảnh AI trả về vượt giới hạn", 502);
      let image: Uint8Array;
      try { image = Uint8Array.from(atob(data.result.image), char => char.charCodeAt(0)); }
      catch { return providerError("Cloudflare trả dữ liệu ảnh không hợp lệ", 502); }
      const png = image[0] === 137 && image[1] === 80,
        jpg = image[0] === 255 && image[1] === 216;
      if (!png && !jpg)
        return providerError("Dịch vụ không trả về ảnh JPG/PNG hợp lệ", 502);
      return new Response(image, {
        headers: {
          "Content-Type": png ? "image/png" : "image/jpeg",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  }
}

export function portraitProxy(defaults: PortraitDefaults = {}, options: PortraitOptions = {}): Plugin {
  const limiter = options.limiter ?? new Limiter({ concurrency: options.concurrency ?? 4, maxQueue: options.maxQueue ?? 40, maxWaitMs: options.maxWaitMs ?? 90_000 });
  const handle = createPortraitHandler(fetch, defaults, { ...options, limiter });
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
    server.httpServer?.once("close", unregister);
    server.middlewares.use(async (req, res, next) => {
      const path = req.url?.split("?")[0];
      if (!path?.startsWith("/api/portrait/")) {
        next();
        return;
      }
      let response: Response;
      try {
        const url = new URL(req.url!, requestOrigin(req));
        if (req.headers.origin && req.headers.origin !== url.origin)
          response = json("Origin không được phép.", 403);
        else if (path === "/api/portrait/status")
          response = Response.json({
            available: true,
            configured: !!(defaults.account && defaults.token),
            account: defaults.account ?? "",
            model: MODELS.klein4b,
          });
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
          response = await handle(new Request(url, init));
        }
      } catch {
        response = json("Không kết nối được dịch vụ tạo chân dung.", 502);
      }
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
  };
  return {
    name: "activate-portrait-proxy",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
