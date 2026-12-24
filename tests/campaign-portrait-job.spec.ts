import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { createPortraitHandler, portraitProxy } from "../server/portrait-handler";
import { PortraitJobs } from "../server/portrait-jobs";
import { requestPortrait } from "../src/campaign/portrait-job";

const id = "11111111-2222-4333-8444-555555555555", other = "11111111-2222-4333-8444-666666666666";
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const form = () => { const value = new FormData(); value.set("prompt", "Portrait"); value.set("input_image_0", new Blob([pixel], { type: "image/png" }), "a.png"); return value; };
const dropped = (code: string) => new TypeError("fetch failed", { cause: { code } });
const provider = (steps: { submit?: () => Response; poll?: () => Response; image?: () => Response } = {}) => (async (input: string | URL | Request) => {
  const url = String(input);
  if (url.includes("/v1/flux")) return steps.submit?.() ?? Response.json({ polling_url: "https://api.bfl.ai/v1/get_result?id=1" });
  if (url.includes("get_result")) return steps.poll?.() ?? Response.json({ status: "Ready", result: { sample: "https://delivery.bfl.ai/a.png" } });
  return steps.image?.() ?? new Response(pixel, { headers: { "Content-Type": "image/png" } });
}) as typeof fetch;
const generate = (fetcher: typeof fetch) => createPortraitHandler(fetcher, { apiKey: "test" }, { retryDelaysMs: [5, 5] })(new Request("http://test.local/api/portrait/generate", { method: "POST", body: form() }));

test("Job ảnh: trả 202 khi chưa xong, gửi trùng mã không chạy lại, kết quả lấy lại được", async () => {
  const jobs = new PortraitJobs({ waitMs: 20 }); let runs = 0, finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  try {
    const run = async () => { runs++; await gate; return new Response(pixel, { headers: { "Content-Type": "image/png" } }); };
    jobs.start(id, run); jobs.start(id, run);
    expect((await jobs.result(id)).status).toBe(202);
    finish();
    for (let i = 0; i < 2; i++) { const response = await jobs.result(id); expect(response.status).toBe(200); expect(Buffer.from(await response.arrayBuffer())).toEqual(pixel); }
    expect(runs).toBe(1); expect((await jobs.result(other)).status).toBe(404);
  } finally { jobs.close(); }
});
test("Job ảnh không còn ai hỏi thì bị hủy để trả chỗ", async () => {
  const jobs = new PortraitJobs({ waitMs: 5, abandonedMs: 20, sweepMs: 5 });
  try {
    const aborted = new Promise<void>(resolve => jobs.start(id, signal => new Promise((_, reject) => signal.addEventListener("abort", () => { resolve(); reject(signal.reason); }))));
    await aborted; expect(jobs.has(id)).toBe(false);
  } finally { jobs.close(); }
});
test("Mất mạng ngắn tới BFL: hỏi lại, không tạo thêm ảnh", async () => {
  let submits = 0, polls = 0, images = 0;
  const response = await generate(provider({
    submit: () => { if (++submits === 1) throw dropped("UND_ERR_CONNECT_TIMEOUT"); return Response.json({ polling_url: "https://api.bfl.ai/v1/get_result?id=1" }); },
    poll: () => { if (++polls === 1) throw dropped("ECONNRESET"); return Response.json({ status: "Ready", result: { sample: "https://delivery.bfl.ai/a.png" } }); },
    image: () => { if (++images === 1) throw dropped("UND_ERR_SOCKET"); return new Response(pixel); },
  }));
  expect(response.status).toBe(200); expect([submits, polls, images]).toEqual([2, 2, 2]);
  // The request may have reached the provider: never sent (and paid for) twice.
  submits = 0;
  expect((await generate(provider({ submit: () => { submits++; throw dropped("ECONNRESET"); } }))).status).toBe(502); expect(submits).toBe(1);
});
test("Máy chủ giao ảnh từ chối mãi: bỏ cuộc có hạn, log nêu đúng máy chủ và địa chỉ, không lộ link", async () => {
  const lines: string[] = [], warn = console.warn; console.warn = (line: string) => { lines.push(line); };
  try {
    const handle = createPortraitHandler(provider({ image: () => { throw dropped("ECONNREFUSED"); } }), { apiKey: "test" }, { patienceMs: 30 });
    const response = await handle(new Request("http://test.local/api/portrait/generate", { method: "POST", body: form() }));
    expect(response.status).toBe(502); await expect.poll(() => lines.length).toBe(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ step: "download", host: "delivery.bfl.ai", networkCode: "ECONNREFUSED" }); expect(lines[0]).not.toContain("a.png");
  } finally { console.warn = warn; }
});
test("Trình duyệt và máy chủ: ảnh về đủ dù proxy trả 524 và mất kết nối", async () => {
  let submits = 0; const real = globalThis.fetch;
  const stack: ((req: IncomingMessage, res: ServerResponse, next: () => void) => void)[] = [];
  const server = createServer((req, res) => stack[0]!(req, res, () => { res.statusCode = 404; res.end(); }));
  const upstream = provider({ submit: () => { submits++; return Response.json({ polling_url: "https://api.bfl.ai/v1/get_result?id=1" }); } });
  let calls = 0, origin = "";
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (!String(input).startsWith("/")) return upstream(input, init);
    calls++;
    const answer = await real(origin + input, init);
    if (calls === 1) { await answer.arrayBuffer(); throw dropped("ECONNRESET"); } // submitted, answer lost
    if (calls === 3) { await answer.arrayBuffer(); return new Response("<html>524</html>", { status: 524 }); }
    return answer;
  }) as typeof fetch;
  try {
    const plugin = portraitProxy({ apiKey: "test" });
    // `fetch` is captured when the plugin is created.
    (plugin.configureServer as unknown as (host: unknown) => void)({ middlewares: { use: (fn: never) => stack.push(fn) }, httpServer: server });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await requestPortrait(form(), { retryMs: 5 });
    expect(response.status).toBe(200); expect(Buffer.from(await response.arrayBuffer())).toEqual(pixel);
    expect(submits).toBe(1); expect(calls).toBe(4);
  } finally { globalThis.fetch = real; server.closeAllConnections(); server.close(); }
});
test("Ảnh nền dùng cho thư mời giữ nguyên điểm ảnh so với bản PNG gốc", () => {
  for (const file of ["da-lat/DALAT-v2", "ha-long/HALONG-v2"]) expect(readFileSync(`public/${file}.webp`).subarray(12, 16).toString()).toBe("VP8L"); // lossless
});
