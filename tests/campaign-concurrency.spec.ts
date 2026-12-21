import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures";
import { BusyError, Limiter } from "../server/concurrency";
import { createPortraitHandler } from "../server/portrait-handler";
import { MODELS } from "../src/activate/types";
import { BUSY_GIVE_UP_MESSAGE, QUEUE_FULL_MESSAGE, fetchWithBusyRetry } from "../src/campaign/busy-retry";

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const credentials = { account: "a".repeat(32), token: "local-test-token-never-sent" };
async function generateRequest(signal?: AbortSignal) {
  const image = new Blob([await readFile("public/demo/portrait-2.png")], { type: "image/png" });
  const form = new FormData();
  form.set("model", MODELS.klein4b); form.set("prompt", "Event portrait");
  for (const field of ["input_image_0", "input_image_1", "input_image_2"]) form.set(field, image, `${field}.png`);
  return new Request("http://local.test/api/portrait/generate", { method: "POST", body: form, signal });
}
const ok = async () => Response.json({ success: true, result: { image: (await readFile("public/demo/portrait-2.png")).toString("base64") } });

test("Hàng đợi FIFO giới hạn số việc chạy song song, báo đầy/quá hạn và giải phóng slot", async () => {
  const limiter = new Limiter({ concurrency: 2, maxQueue: 3, maxWaitMs: 2_000 });
  let active = 0, peak = 0; const order: number[] = [];
  const results = await Promise.allSettled([1, 2, 3, 4, 5, 6].map(i => limiter.run(async () => { active++; peak = Math.max(peak, active); await sleep(40); active--; order.push(i); })));
  expect(peak).toBe(2);
  expect(order).toEqual([1, 2, 3, 4, 5]);
  expect((results[5] as PromiseRejectedResult).reason).toBeInstanceOf(BusyError);
  expect(((results[5] as PromiseRejectedResult).reason as BusyError).code).toBe("QUEUE_FULL");
  const slow = new Limiter({ concurrency: 1, maxQueue: 5, maxWaitMs: 50 });
  const running = slow.run(() => sleep(200));
  await expect(slow.run(async () => 1)).rejects.toMatchObject({ code: "QUEUE_TIMEOUT" });
  await running;
  expect(slow.stats).toMatchObject({ running: 0, queued: 0 });
});

test("10 người tạo cùng lúc: relay xếp hàng, không vượt giới hạn gọi Cloudflare và đều thành công", async () => {
  let inflight = 0, peak = 0, calls = 0;
  const handle = createPortraitHandler(async () => { calls++; inflight++; peak = Math.max(peak, inflight); await sleep(60); inflight--; return ok(); }, credentials, { concurrency: 3, maxQueue: 20, maxWaitMs: 10_000 });
  const responses = await Promise.all(await Promise.all(Array.from({ length: 10 }, async () => handle(await generateRequest()))));
  expect(responses.map(response => response.status)).toEqual(Array(10).fill(200));
  expect(peak).toBe(3); expect(calls).toBe(10);
});

test("Hàng đầy trả 429 QUEUE_FULL kèm Retry-After; người rời trang không chiếm lượt gọi", async () => {
  let calls = 0;
  const handle = createPortraitHandler(async () => { calls++; await sleep(150); return ok(); }, credentials, { concurrency: 1, maxQueue: 1, maxWaitMs: 10_000 });
  const [first, second, third] = await Promise.all([handle(await generateRequest()), handle(await generateRequest()), handle(await generateRequest())]);
  expect([first.status, second.status, third.status]).toEqual([200, 200, 429]);
  expect(await third.json()).toMatchObject({ code: "QUEUE_FULL" });
  expect(Number(third.headers.get("Retry-After"))).toBeGreaterThan(0);
  calls = 0;
  const leaving = new AbortController();
  const busy = handle(await generateRequest());
  const queued = handle(await generateRequest(leaving.signal));
  await sleep(20); leaving.abort();
  expect((await queued).status).toBe(499); expect((await busy).status).toBe(200); expect(calls).toBe(1);
});

test("Cloudflare quá tải (3040) được thử lại; hết hạn mức (3036) không thử lại", async () => {
  let calls = 0;
  const overloaded = createPortraitHandler(async () => ++calls < 3 ? Response.json({ success: false, errors: [{ code: 3040 }] }, { status: 429 }) : ok(), credentials, { retryDelaysMs: [5, 5] });
  expect((await overloaded(await generateRequest())).status).toBe(200); expect(calls).toBe(3);
  calls = 0;
  const quota = createPortraitHandler(async () => { calls++; return Response.json({ success: false, errors: [{ code: 3036 }] }); }, credentials, { retryDelaysMs: [5, 5] });
  const response = await quota(await generateRequest());
  expect(response.status).toBe(429); expect(await response.json()).toMatchObject({ code: "PROVIDER_QUOTA" }); expect(calls).toBe(1);
});

test("Hàng đầy (QUEUE_FULL): báo lỗi ngay, không chờ và không gửi lại", async () => {
  let calls = 0, waits = 0;
  const full = async () => { calls++; return Response.json({ error: "Máy chủ", code: "QUEUE_FULL" }, { status: 429, headers: { "Retry-After": "1" } }); };
  const started = Date.now();
  const response = await fetchWithBusyRetry(full, { onWait: () => waits++ });
  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({ error: QUEUE_FULL_MESSAGE, code: "QUEUE_FULL" });
  expect(QUEUE_FULL_MESSAGE).toBe("Máy chủ đang quá tải, vui lòng thử lại sau");
  expect(calls).toBe(1); expect(waits).toBe(0); expect(Date.now() - started).toBeLessThan(500);
});

test("Hết thời gian thử lại khi hàng chờ lâu: báo người dùng bấm lại, không nói hệ thống sẽ tự thử", async () => {
  let calls = 0, waits = 0, resumed = 0;
  const busy = async () => { calls++; return Response.json({ error: "Hệ thống sẽ tự thử lại; lượt tạo không bị trừ.", code: "QUEUE_TIMEOUT" }, { status: 429, headers: { "Retry-After": "1" } }); };
  const response = await fetchWithBusyRetry(busy, { maxWaitMs: 2_600, onWait: () => waits++, onResume: () => resumed++ });
  const body = await response.json();
  expect(response.status).toBe(429); expect(body.code).toBe("QUEUE_TIMEOUT");
  expect(body.error).toBe(BUSY_GIVE_UP_MESSAGE); expect(body.error).not.toContain("tự thử lại");
  expect(calls).toBeGreaterThan(1); expect(waits).toBe(calls - 1); expect(resumed).toBe(1);
  const other = await fetchWithBusyRetry(async () => Response.json({ error: "Khác", code: "OTHER" }, { status: 429 }));
  expect((await other.json()).error).toBe("Khác");
});
