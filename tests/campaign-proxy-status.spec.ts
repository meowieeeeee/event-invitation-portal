import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test, expect } from "@playwright/test";
import { portraitProxy } from "../server/portrait-handler";
import { proxySafeStatus } from "../server/proxy-status";
import { requestPortrait } from "../src/campaign/portrait-job";

const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("Cloudflare thay trang 502/504: lỗi của app vẫn tới trình duyệt, không hỏi lại vô ích", async () => {
  expect([200, 202, 404, 429, 500, 502, 503, 504].map(proxySafeStatus)).toEqual([200, 202, 404, 429, 500, 503, 503, 503]);
  const real = globalThis.fetch, stack: ((req: IncomingMessage, res: ServerResponse, next: () => void) => void)[] = [];
  const server = createServer((req, res) => stack[0]!(req, res, () => { res.statusCode = 404; res.end(); }));
  let calls = 0, origin = "";
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (!String(input).startsWith("/")) return new Response("{}", { status: 500 }); // BFL từ chối yêu cầu
    calls++;
    const answer = await real(origin + input, init);
    // Cloudflare (non-Enterprise) drops the origin's body and headers on 502/504.
    return [502, 504].includes(answer.status) ? new Response("<html>502 Bad gateway</html>", { status: answer.status }) : answer;
  }) as typeof fetch;
  try {
    (portraitProxy({ apiKey: "test" }).configureServer as unknown as (host: unknown) => void)({ middlewares: { use: (fn: never) => stack.push(fn) }, httpServer: server });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const form = new FormData(); form.set("prompt", "Portrait"); form.set("input_image_0", new Blob([pixel], { type: "image/png" }), "a.png");
    const response = await requestPortrait(form, { retryMs: 5 }), text = await response.text();
    console.log("calls", calls, "status", response.status, text);
    expect(JSON.parse(text)).toMatchObject({ error: expect.stringContaining("BFL"), upstreamStatus: 500 });
    expect(calls).toBe(2);
  } finally { globalThis.fetch = real; server.closeAllConnections(); server.close(); }
});
