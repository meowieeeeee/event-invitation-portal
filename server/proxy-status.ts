/** Cloudflare replaces the body and headers of any 502/504 from the origin with its own HTML error page,
 * so the browser would lose our message and mistake a real answer for a broken connection.
 * 503 passes through unchanged. Apply where a response leaves the server; logs keep the real status. */
export const proxySafeStatus = (status: number) => status === 502 || status === 504 ? 503 : status;
