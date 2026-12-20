import type { IncomingMessage } from "node:http";

const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value)?.split(",")[0]?.trim();

/** Public origin of a request. Behind a reverse proxy (Synology DSM, Nginx) set TRUST_PROXY=1
 * so origin checks and Secure cookies use the browser-facing https://host instead of the internal http://. */
export function requestOrigin(req: IncomingMessage): string {
  let protocol = (req.socket as { encrypted?: boolean }).encrypted ? "https" : "http";
  let host = req.headers.host ?? "localhost";
  if (process.env.TRUST_PROXY === "1") {
    const forwardedProto = first(req.headers["x-forwarded-proto"]);
    if (forwardedProto === "http" || forwardedProto === "https") protocol = forwardedProto;
    const forwardedHost = first(req.headers["x-forwarded-host"]);
    if (forwardedHost && /^[a-z0-9.\-:[\]]+$/i.test(forwardedHost)) host = forwardedHost;
  }
  return `${protocol}://${host}`;
}
