import type { IncomingMessage } from "node:http";

const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value)?.split(",")[0]?.trim();

/** Public origin of a request. Behind a reverse proxy (Synology DSM, Nginx) set TRUST_PROXY=1
 * so origin checks and Secure cookies use the browser-facing https://host instead of the internal http://.
 * PUBLIC_ORIGIN (e.g. https://portal.example.com) covers proxies/tunnels that omit X-Forwarded-Proto:
 * requests addressed to that hostname use it as-is; localhost and LAN addresses are unaffected. */
export function requestOrigin(req: IncomingMessage): string {
  let protocol = (req.socket as { encrypted?: boolean }).encrypted ? "https" : "http";
  let host = req.headers.host ?? "localhost";
  if (process.env.TRUST_PROXY === "1") {
    const forwardedProto = first(req.headers["x-forwarded-proto"]);
    if (forwardedProto === "http" || forwardedProto === "https") protocol = forwardedProto;
    const forwardedHost = first(req.headers["x-forwarded-host"]);
    if (forwardedHost && /^[a-z0-9.\-:[\]]+$/i.test(forwardedHost)) host = forwardedHost;
  }
  const configured = process.env.PUBLIC_ORIGIN?.trim();
  if (configured && URL.canParse(configured)) {
    const publicUrl = new URL(configured);
    if (host.replace(/:\d+$/, "").toLowerCase() === publicUrl.hostname) return publicUrl.origin;
  }
  return `${protocol}://${host}`;
}
