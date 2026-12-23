import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { createPortraitHandler } from "../server/portrait-handler";
import { GENERATION_POSES, MODELS } from "../src/activate/types";
import { eventPortraitPrompt } from "../src/campaign/generation";
import { bflMock, bflSubmitted } from "./helpers/bfl";

const credentials = { apiKey: "private-bfl-test-key" };
async function validRequest(model: string = MODELS.flux31Fast, prompt = "private identity prompt") {
  const image = new Blob([await readFile("public/demo/portrait-2.png")], { type: "image/png" });
  const form = new FormData();
  form.set("model", model); form.set("seed", "51028399"); form.set("prompt", prompt);
  for (let i = 0; i < 4; i++) form.set(`input_image_${i}`, image, `${i}.png`);
  return new Request("http://local.test/api/portrait/generate", { method: "POST", body: form });
}

test("BFL fast: gửi đúng 4 ảnh và API key phía server và trả đúng bytes", async () => {
  const image = await readFile("public/demo/portrait-2.png");
  const handle = createPortraitHandler(bflMock(image, async (url, init) => {
    expect(String(url)).toBe("https://api.bfl.ai/v1/flux-3.1-image");
    expect(new Headers(init?.headers).get("x-key")).toBe(credentials.apiKey);
    expect(JSON.parse(init!.body as string)).toEqual({ prompt: "private identity prompt", mode: "fast", width: 768, height: 1024, output_format: "png", images: Array(4).fill(`data:image/png;base64,${image.toString("base64")}`) });
    return bflSubmitted();
  }), credentials);
  const response = await handle(await validRequest());
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(Buffer.from(await response.arrayBuffer())).toEqual(image);
});

for (const [status, expected, code] of [[401, 403, undefined], [403, 403, undefined], [402, 429, "PROVIDER_QUOTA"], [429, 429, "PROVIDER_BUSY"], [422, 502, undefined], [500, 502, undefined], [504, 504, undefined]] as const) {
  test(`BFL HTTP ${status}: lỗi an toàn, không lộ key hoặc prompt`, async () => {
    const handle = createPortraitHandler(async () => Response.json({ detail: `${credentials.apiKey} private identity prompt` }, { status }), credentials, { retryDelaysMs: [] });
    const response = await handle(await validRequest()); const body = await response.json();
    expect(response.status).toBe(expected); expect(body.upstreamStatus).toBe(status); expect(body.code).toBe(code);
    expect(JSON.stringify(body)).not.toContain(credentials.apiKey); expect(JSON.stringify(body)).not.toContain("private identity prompt");
  });
}

test("Thiếu API key, model cũ và multipart hỏng không gọi BFL", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; throw new Error("Must not call"); };
  expect((await createPortraitHandler(fetcher)(await validRequest())).status).toBe(401);
  const handle = createPortraitHandler(fetcher, credentials);
  expect((await handle(await validRequest(MODELS.klein4b))).status).toBe(400);
  expect((await handle(new Request("http://local.test", { method: "POST", headers: { "Content-Type": "multipart/form-data; boundary=broken" }, body: "broken" }))).status).toBe(400);
  expect(calls).toBe(0);
});

test("BFL moderation và tác vụ lỗi được nhận diện", async () => {
  for (const status of ["Content Moderated", "Request Moderated", "Error", "Task not found"]) {
    let calls = 0;
    const handle = createPortraitHandler(async () => ++calls === 1 ? bflSubmitted() : Response.json({ status }), credentials);
    const response = await handle(await validRequest());
    expect(response.status).toBe(status.includes("Moderated") ? 422 : 502);
    if (status.includes("Moderated")) expect((await response.json()).code).toBe("PORTRAIT_OUTPUT_FLAGGED");
  }
});

test("Poll tác vụ đang chạy, giữ một lần submit và tải ảnh không gửi key", async () => {
  const image = await readFile("public/demo/portrait-2.png"); let submits = 0, polls = 0;
  const handle = createPortraitHandler(async (url, init) => {
    if (String(url).includes("flux-3.1-image")) { submits++; return bflSubmitted(); }
    if (String(url).includes("get_result")) return Response.json(++polls === 1 ? { status: "Generating" } : { status: "Ready", result: { sample: "https://delivery.bfl.ai/test.png" } });
    expect(new Headers(init?.headers).has("x-key")).toBe(false);
    return new Response(image);
  }, credentials);
  expect((await handle(await validRequest())).status).toBe(200); expect(submits).toBe(1); expect(polls).toBe(2);
});

test("Không gửi API key tới polling URL lạ hoặc tải URL nội bộ", async () => {
  for (const unsafe of ["https://evil.test/x", "http://api.bfl.ai/x", "https://api.bfl.ai@localhost/x"]) {
    let calls = 0;
    const handle = createPortraitHandler(async () => { calls++; return Response.json({ polling_url: unsafe }); }, credentials);
    expect((await handle(await validRequest())).status).toBe(502); expect(calls).toBe(1);
  }
  let calls = 0;
  const handle = createPortraitHandler(async () => ++calls === 1 ? bflSubmitted() : Response.json({ status: "Ready", result: { sample: "http://127.0.0.1/secret" } }), credentials);
  expect((await handle(await validRequest())).status).toBe(502); expect(calls).toBe(2);
});

test("Giới hạn thời gian polling và phân biệt lỗi mạng", async () => {
  let calls = 0;
  const timeout = createPortraitHandler(async () => ++calls === 1 ? bflSubmitted() : Response.json({ status: "Pending" }), credentials, { upstreamBudgetMs: 20 });
  expect((await timeout(await validRequest())).status).toBe(504);
  const network = createPortraitHandler(async () => { throw new TypeError("private", { cause: { code: "ECONNRESET" } }); }, credentials);
  const response = await network(await validRequest());
  expect(response.status).toBe(502); expect((await response.json()).networkCode).toBe("ECONNRESET");
});


for (const pose of GENERATION_POSES) test(`Prompt ${pose} qua FormData được chấp nhận sau chuẩn hóa xuống dòng`, async () => {
  const image = await readFile("public/demo/portrait-2.png");
  const prompt = eventPortraitPrompt(pose);
  const handle = createPortraitHandler(bflMock(image, async (_url, init) => {
    expect(JSON.parse(init!.body as string).prompt).toBe(prompt);
    return bflSubmitted();
  }), credentials);
  const response = await handle(await validRequest(MODELS.flux31Fast, prompt));
  expect(response.status).toBe(200);
});

test("Giới hạn 4.000 ký tự áp dụng sau chuẩn hóa CRLF, không bỏ kiểm tra prompt quá dài", async () => {
  const image = await readFile("public/demo/portrait-2.png");
  const prompt = "a\n".repeat(2_000);
  let calls = 0;
  const handle = createPortraitHandler(bflMock(image, async (_url, init) => {
    calls++;
    expect(JSON.parse(init!.body as string).prompt).toBe(prompt);
    return bflSubmitted();
  }), credentials);
  expect((await handle(await validRequest(MODELS.flux31Fast, prompt))).status).toBe(200);
  const response = await handle(await validRequest(MODELS.flux31Fast, prompt + "a"));
  expect(response.status).toBe(400);
  expect((await response.json()).code).toBe("PORTRAIT_PROMPT_TOO_LONG");
  expect(calls).toBe(1);
});
