import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { requestOrigin } from "./request-url.ts";

// Tìm logo công ty theo tên: AI đoán website chính thức, kiểm tra tên công ty có trên trang đó,
// rồi lấy logo từ chính trang (JSON-LD, thẻ img có "logo", apple-touch-icon, icon).
const LLM = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MAX_HTML = 900_000;
const MAX_IMAGE = 2_500_000;
const UA = "Mozilla/5.0 (compatible; EventInvitationPortal/1.0; logo lookup)";

export type LogoDefaults = { account?: string; token?: string };
type Found = { bytes: Uint8Array; mime: string; domain: string };

const plain = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase();

function privateAddress(address: string) {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v = address.toLowerCase();
  return (
    v === "::1" ||
    v === "::" ||
    v.startsWith("fc") ||
    v.startsWith("fd") ||
    v.startsWith("fe80") ||
    v.startsWith("::ffff:")
  );
}
// Chỉ cho phép https tới máy chủ công khai (chống SSRF vào mạng nội bộ).
async function assertPublic(url: URL) {
  if (url.protocol !== "https:" || url.username || url.password)
    throw new Error("unsafe url");
  const host = url.hostname;
  if (
    isIP(host) ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    !host.includes(".")
  )
    throw new Error("unsafe host");
  const addresses = await lookup(host, { all: true });
  if (!addresses.length || addresses.some((a) => privateAddress(a.address)))
    throw new Error("private address");
}
async function safeFetch(
  input: string,
  limit: number,
  accept = "*/*",
): Promise<{ bytes: Uint8Array; mime: string; url: URL }> {
  let url = new URL(input);
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(url);
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": UA, Accept: accept },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("redirect without location");
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) throw new Error(`status ${response.status}`);
    const reader = response.body?.getReader();
    if (!reader) throw new Error("empty body");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > limit) {
        // Với HTML chỉ cần phần đầu trang; với ảnh thì bỏ.
        void reader.cancel();
        if (accept.startsWith("text/html")) break;
        throw new Error("too large");
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(Math.min(size, limit));
    let at = 0;
    for (const c of chunks) {
      bytes.set(c.subarray(0, Math.max(0, bytes.length - at)), at);
      at += c.length;
      if (at >= bytes.length) break;
    }
    return {
      bytes,
      mime: (response.headers.get("content-type") ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase(),
      url,
    };
  }
  throw new Error("too many redirects");
}

async function askDomain(
  name: string,
  defaults: LogoDefaults,
): Promise<string | undefined> {
  if (!defaults.account || !defaults.token) return;
  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${defaults.account}/ai/run/${LLM}`,
      {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: {
          Authorization: `Bearer ${defaults.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messages: [
            {
              role: "system",
              content:
                "You identify the primary official website domain of the company or brand named by the user. Reply with ONLY the bare domain such as nab.com.au (no protocol, no path, no other words). If you are not sure, reply UNKNOWN.",
            },
            { role: "user", content: name },
          ],
          max_tokens: 30,
          temperature: 0,
        }),
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      result?: { response?: string };
    };
    const match = String(data.result?.response ?? "")
      .toLowerCase()
      .match(/\b([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,})\b/);
    return match?.[1];
  } catch {
    return;
  }
}

function slugDomains(name: string) {
  const slug = plain(name).replace(/[^a-z0-9]/g, "");
  if (slug.length < 3 || slug.length > 30) return [];
  return [`${slug}.com`, `${slug}.vn`, `${slug}.com.vn`];
}
// Tên công ty phải xuất hiện trong tiêu đề, tên site hoặc tên miền để tránh domain AI đoán sai.
function matchesCompany(name: string, domain: string, html: string) {
  const meta = (key: string) =>
    html.match(
      new RegExp(
        `<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`,
        "i",
      ),
    )?.[1] ?? "";
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? "";
  const haystack = plain(
    `${title} ${meta("og:site_name")} ${meta("og:title")} ${domain}`,
  ).replace(/[^a-z0-9]+/g, " ");
  const compact = haystack.replace(/ /g, "");
  const full = plain(name).replace(/[^a-z0-9]/g, "");
  if (full.length >= 3 && compact.includes(full)) return true;
  const tokens = plain(name)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  return tokens.length > 0 && tokens.some((t) => compact.includes(t));
}

function attr(tag: string, key: string) {
  return tag.match(
    new RegExp(`\\b${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"),
  )?.[1] ?? tag.match(new RegExp(`\\b${key}\\s*=\\s*'([^']*)'`, "i"))?.[1];
}
function logoCandidates(html: string, base: URL): string[] {
  const out: string[] = [];
  const add = (value?: string) => {
    if (!value) return;
    const raw = value.trim().replace(/&amp;/g, "&");
    if (!raw || raw.startsWith("data:")) return;
    try {
      const url = new URL(raw, base).toString();
      if (!out.includes(url)) out.push(url);
    } catch {
      // bỏ qua địa chỉ không hợp lệ
    }
  };
  // 1) JSON-LD / schema.org: "logo": "https://..." hoặc {"url": "..."}
  for (const m of html.matchAll(
    /"logo"\s*:\s*(?:"([^"]+)"|\{[^}]*?"(?:url|contentUrl)"\s*:\s*"([^"]+)")/g,
  ))
    add((m[1] ?? m[2])?.replace(/\\\//g, "/"));
  // 2) Thẻ img có "logo" trong class/id/alt/src (ưu tiên svg/png)
  const imgs: string[] = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src =
      attr(tag, "src") ?? attr(tag, "data-src") ?? attr(tag, "data-lazy-src");
    const hint = `${attr(tag, "class") ?? ""} ${attr(tag, "id") ?? ""} ${attr(tag, "alt") ?? ""} ${src ?? ""}`;
    if (src && /logo/i.test(hint) && !/sprite|partner|client|footer-?icon/i.test(hint))
      imgs.push(src);
    if (imgs.length >= 6) break;
  }
  imgs
    .sort((a, b) => Number(/\.svg/i.test(b)) - Number(/\.svg/i.test(a)))
    .forEach(add);
  // 3) Icon của trang
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (attr(tag, "rel") ?? "").toLowerCase();
    if (rel.includes("apple-touch-icon")) add(attr(tag, "href"));
  }
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (attr(tag, "rel") ?? "").toLowerCase();
    if (/\bicon\b/.test(rel) && !rel.includes("apple"))
      add(attr(tag, "href"));
  }
  add("/apple-touch-icon.png");
  return out.slice(0, 10);
}
function imageMime(bytes: Uint8Array, mime: string) {
  const sig = (...b: number[]) => b.every((v, i) => bytes[i] === v);
  if (sig(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (sig(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (
    sig(0x52, 0x49, 0x46, 0x46) &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  )
    return "image/webp";
  const head = new TextDecoder().decode(bytes.subarray(0, 600)).toLowerCase();
  if (
    (mime.includes("svg") || head.includes("<svg")) &&
    head.includes("<svg")
  ) {
    const all = new TextDecoder().decode(bytes).toLowerCase();
    if (/<script|onload\s*=|<foreignobject/.test(all)) return;
    return "image/svg+xml";
  }
  return;
}

async function findLogo(
  name: string,
  defaults: LogoDefaults,
): Promise<Found | undefined> {
  const domains: string[] = [];
  const guess = await askDomain(name, defaults);
  if (guess && guess !== "unknown") domains.push(guess.replace(/^www\./, ""));
  for (const d of slugDomains(name)) if (!domains.includes(d)) domains.push(d);
  for (const domain of domains.slice(0, 4)) {
    try {
      const page = await safeFetch(
        `https://${domain}/`,
        MAX_HTML,
        "text/html,application/xhtml+xml",
      );
      const html = new TextDecoder().decode(page.bytes);
      if (!matchesCompany(name, domain, html)) continue;
      for (const url of logoCandidates(html, page.url)) {
        try {
          const file = await safeFetch(url, MAX_IMAGE, "image/*");
          const mime = imageMime(file.bytes, file.mime);
          if (mime && file.bytes.length > 300)
            return { bytes: file.bytes, mime, domain };
        } catch {
          // thử ứng viên tiếp theo
        }
      }
    } catch {
      // thử domain tiếp theo
    }
  }
  return;
}

export function createLogoHandler(defaults: LogoDefaults = {}) {
  const cache = new Map<string, { at: number; found?: Found }>();
  let running = 0;
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const name = (url.searchParams.get("name") ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const fail = (status: number, error: string) =>
      Response.json(
        { error },
        { status, headers: { "Cache-Control": "no-store" } },
      );
    if (request.method !== "GET") return fail(405, "Chỉ nhận GET.");
    if (name.length < 2 || name.length > 80)
      return fail(400, "Tên công ty cần từ 2 đến 80 ký tự.");
    const key = plain(name);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 6 * 3600_000) {
      return hit.found ? send(hit.found) : fail(404, "Không tìm thấy logo.");
    }
    if (running >= 3) return fail(429, "Đang tìm logo khác, hãy thử lại.");
    running++;
    try {
      const found = await findLogo(name, defaults);
      cache.set(key, { at: Date.now(), found });
      return found ? send(found) : fail(404, "Không tìm thấy logo.");
    } finally {
      running--;
    }
  };
}
function send(found: Found) {
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      "Content-Type": found.mime,
      "Cache-Control": "private, max-age=86400",
      "X-Logo-Domain": found.domain,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function logoProxy(defaults: LogoDefaults = {}): Plugin {
  const handle = createLogoHandler(defaults);
  const attach = (server: {
    middlewares: {
      use: (
        fn: (
          req: IncomingMessage,
          res: ServerResponse,
          next: () => void,
        ) => void,
      ) => unknown;
    };
  }) => {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith("/api/logo")) {
        next();
        return;
      }
      let response: Response;
      try {
        const url = new URL(req.url, requestOrigin(req));
        if (req.headers.origin && req.headers.origin !== url.origin)
          response = Response.json({ error: "Origin không được phép." }, { status: 403 });
        else response = await handle(new Request(url, { method: req.method }));
      } catch {
        response = Response.json(
          { error: "Không tìm được logo." },
          { status: 502 },
        );
      }
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
  };
  return {
    name: "activate-logo-search",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
