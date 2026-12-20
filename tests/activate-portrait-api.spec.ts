import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures";
import { createPortraitHandler } from "../server/portrait-handler";
import { MODELS } from "../src/activate/types";

const credentials = { account: "a".repeat(32), token: "local-test-token-never-sent" };
async function validRequest() {
  const image = new Blob([await readFile("public/demo/portrait-2.png")], { type: "image/png" });
  const form = new FormData();
  form.set("model", MODELS.klein4b);
  form.set("seed", "51028399");
  form.set("prompt", "Keep the uploaded identity and use the Better hand gesture.");
  for (const field of ["input_image_0", "input_image_1", "input_image_2"]) form.set(field, image, `${field}.png`);
  return new Request("http://local.test/api/portrait/generate", { method: "POST", body: form });
}

test("Relay chuyển đủ 3 ảnh và seed, dùng credential server và trả đúng bytes ảnh", async () => {
  const image = await readFile("public/demo/portrait-2.png");
  let calls = 0;
  let sentUrl = "";
  let sentOptions: RequestInit | undefined;
  const handler = createPortraitHandler(async (url, init) => {
    calls++;
    sentUrl = String(url); sentOptions = init;
    return Response.json({ success: true, result: { image: image.toString("base64") } });
  }, credentials);
  const response = await handler(await validRequest());
  expect(response.status).toBe(200);
  expect(Buffer.from(await response.arrayBuffer())).toEqual(image);
  expect(calls).toBe(1);
  expect(sentUrl.endsWith(`/ai/run/${MODELS.klein4b}`)).toBe(true);
  expect(new Headers(sentOptions!.headers).get("Authorization")).toBe(`Bearer ${credentials.token}`);
  const body = sentOptions!.body as FormData;
  expect(body.get("width")).toBe("768");
  expect(body.get("height")).toBe("1024");
  expect(body.get("seed")).toBe("51028399");
  for (const field of ["input_image_0", "input_image_1", "input_image_2"]) expect(Buffer.from(await (body.get(field) as Blob).arrayBuffer())).toEqual(image);
});

for (const [status, code, expectedStatus, message] of [
  [500, 9999, 502, "Dịch vụ Cloudflare đang gặp lỗi"],
  [400, 3030, 502, "Cloudflare từ chối yêu cầu"],
  [200, 3036, 429, "hết hạn mức"],
  [429, 3040, 429, "quá tải"],
  [403, 5035, 403, "gói tài khoản phù hợp"],
  [408, 3007, 504, "quá thời gian"],
] as const) {
  test(`Lỗi dịch vụ HTTP ${status}/mã ${code} có thông báo đúng và không lộ dữ liệu đầu vào`, async () => {
    const handler = createPortraitHandler(async () => Response.json({ success: false, errors: [{ code, message: `private user prompt ${credentials.token} ${credentials.account}` }] }, { status, headers: { "cf-ray": "0123456789abcdef-SIN" } }), credentials, { retryDelaysMs: [] });
    const response = await handler(await validRequest());
    const body = await response.json();
    expect(response.status).toBe(expectedStatus);
    expect(body.error).toContain(message);
    expect(body.error).toContain(`HTTP ${status}`);
    expect(body.error).toContain(`mã ${code}`);
    expect(body.upstreamStatus).toBe(status);
    expect(body.providerCodes).toEqual([code]);
    expect(body.requestId).toBe("0123456789abcdef-SIN");
    for (const privateValue of ["private user prompt", credentials.token, credentials.account]) expect(JSON.stringify(body)).not.toContain(privateValue);
  });
}

test("Phản hồi HTML hoặc JSON không có ảnh được nhận diện là lỗi phía dịch vụ", async () => {
  for (const upstream of [
    new Response("<html>gateway error</html>", { status: 502 }),
    Response.json({ success: true, result: {} }),
    Response.json(null),
    Response.json({ success: true, result: { image: "%%%" } }),
  ]) {
    const handler = createPortraitHandler(async () => upstream, credentials);
    const response = await handler(await validRequest());
    const data = await response.json();
    expect(response.status).toBe(502);
    expect(data.upstreamStatus).toBe(upstream.status);
  }
});

test("Multipart hỏng bị trả 400 tại local, không nhầm thành lỗi kết nối Cloudflare", async () => {
  let calls = 0;
  const handler = createPortraitHandler(async () => { calls++; throw new Error("Must not send invalid multipart"); }, credentials);
  for (const headers of [{ "Content-Type": "multipart/form-data" }, { "Content-Type": "multipart/form-data; boundary=broken" }]) {
    const response = await handler(new Request("http://local.test/api/portrait/generate", { method: "POST", headers, body: "corrupted pasted binary" }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).not.toContain("Mất kết nối");
  }
  expect(calls).toBe(0);
});

test("Đầu ra bị Cloudflare gắn cờ được trả 422 với lý do rõ ràng, không gộp thành 502", async () => {
  const handler = createPortraitHandler(async () => Response.json({ success: false, errors: [{ code: 3030, message: `AiError: Your output has been flagged. Please choose another prompt / input image combination. private ${credentials.token}` }] }, { status: 400 }), credentials);
  const response = await handler(await validRequest());
  const body = await response.json();
  expect(response.status).toBe(422);
  expect(body.code).toBe("PORTRAIT_OUTPUT_FLAGGED");
  expect(body.error).toContain("bộ lọc nội dung");
  expect(body.upstreamStatus).toBe(400);
  expect(body.providerCodes).toEqual([3030]);
  expect(JSON.stringify(body)).not.toContain(credentials.token);
});

test("Lỗi gắn cờ giữ ảnh gốc, pose và đủ 5 lượt tạo; không phát sinh ảnh thành công", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/portrait/generate", route => {
    calls++;
    return route.fulfill({ status: 422, json: { code: "PORTRAIT_OUTPUT_FLAGGED", error: "Cloudflare đã chặn kết quả bằng bộ lọc nội dung. Lượt tạo không bị trừ." } });
  });
  await page.goto("/join");
  await page.evaluate(async () => {
    const { importEmployees } = await import("/src/activate/employees/storage.ts");
    await importEmployees([{ row: 2, code: "ERR01", name: "Khách kiểm tra lỗi" }], "errors.xlsx");
  });
  await page.getByLabel("Mã nhân viên", { exact: true }).fill("ERR01");
  await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await page.getByLabel("Ảnh chân dung nhân viên", { exact: true }).setInputFiles("public/demo/portrait-2.png");
  await page.getByLabel("Pose", { exact: true }).first().selectOption("better");
  await page.getByRole("button", { name: "Tạo ảnh · Còn 5 lượt", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("bộ lọc nội dung");
  await expect(page.getByRole("button", { name: "Tạo ảnh · Còn 5 lượt", exact: true })).toBeEnabled();
  await expect(page.locator(".employee-quota strong")).toHaveText("0/5");
  await expect(page.getByAltText("Ảnh chân dung nhân viên", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Pose", { exact: true }).first()).toHaveValue("better");
  const state = await page.evaluate(async () => {
    const { findEmployee, getEmployeeSnapshot, getEmployeeInvitations } = await import("/src/activate/employees/storage.ts");
    const employee = (await findEmployee("ERR01"))!;
    const snapshot = await getEmployeeSnapshot(employee.id);
    return { generated: employee.generated, pending: employee.pending, attempts: snapshot.attempts.map(attempt => attempt.status), images: (await getEmployeeInvitations(employee.id)).length };
  });
  expect(state).toEqual({ generated: 0, pending: 0, attempts: ["failed"], images: 0 });
  expect(calls).toBe(1);
});

test("Lỗi kết nối và timeout được phân biệt, chỉ mã mạng an toàn xuất hiện trong Response", async () => {
  const network = createPortraitHandler(async () => { throw new TypeError("private connection details", { cause: { code: "ECONNRESET" } }); }, credentials);
  const response = await network(await validRequest());
  expect(response.status).toBe(502);
  const body = await response.json();
  expect(body.networkCode).toBe("ECONNRESET");
  expect(body.error).toContain("ECONNRESET");
  expect(body.error).not.toContain("private connection details");
  const timeout = createPortraitHandler(async () => { throw new DOMException("timeout", "TimeoutError"); }, credentials);
  expect((await timeout(await validRequest())).status).toBe(504);
});
