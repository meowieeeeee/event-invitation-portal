import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures";
import { createCutoutHandler } from "../server/cutout-handler";
import { CutoutError } from "../server/cutout-worker";
import { despillMagentaEdges } from "../src/activate/despill";

test("Khử hồng ở mép giữ nguyên alpha, không đổi màu môi nằm trong chủ thể", () => {
  const width=60, height=60, pixels=new Uint8ClampedArray(width*height*4);
  const paint=(x:number,y:number,rgb:number[]) => pixels.set([...rgb,255],(y*width+x)*4);
  for(let y=5;y<55;y++)for(let x=5;x<55;x++)paint(x,y,[45,35,25]);
  paint(5,25,[180,25,120]); // Hair edge contaminated by the magenta screen.
  paint(30,30,[180,25,120]); // A lip in the opaque interior must stay pink.
  const alpha=Array.from(pixels.filter((_,i)=>i%4===3));
  despillMagentaEdges(pixels,width,height);
  expect(Array.from(pixels.slice((30*width+30)*4,(30*width+30)*4+4))).toEqual([180,25,120,255]);
  expect(Math.min(pixels[(25*width+5)*4],pixels[(25*width+5)*4+2])-pixels[(25*width+5)*4+1]).toBeLessThan(16);
  expect(Array.from(pixels.filter((_,i)=>i%4===3))).toEqual(alpha);
});

test("API tách nền kiểm tra ảnh và origin; lỗi local không đổi thành ảnh thành công", async () => {
  let calls = 0;
  const png = await readFile("public/studio/sample-portrait.png");
  const handle = createCutoutHandler(async () => { calls++; return { bytes: png, elapsedMs: 7 }; });
  const request = (method: string, type?: string, body?: Uint8Array, origin?: string) => new Request("http://local/api/portrait/cutout", {
    method, headers: { ...(type ? { "Content-Type": type } : {}), ...(origin ? { Origin: origin } : {}) }, body: body ? new Uint8Array(body) : undefined,
  });
  expect((await handle(request("GET"))).status).toBe(405);
  expect((await handle(request("POST", "image/png", png, "http://elsewhere"))).status).toBe(403);
  expect((await handle(request("POST", "text/plain", png))).status).toBe(415);
  expect((await handle(request("POST", "image/png", new Uint8Array([1,2,3])))).status).toBe(400);
  expect((await handle(request("POST", "image/png", new Uint8Array(21 * 1024 * 1024)))).status).toBe(413);
  expect(calls).toBe(0);
  const valid = await handle(request("POST", "image/png", png));
  expect(valid.status).toBe(200); expect(valid.headers.get("X-Portrait-Matte")).toBe("u2netp-v10");
  expect(Buffer.from(await valid.arrayBuffer())).toEqual(png);
  const failed = await createCutoutHandler(async () => { throw new CutoutError("Thiếu model local."); })(request("POST", "image/png", png));
  expect(failed.status).toBe(503); expect(await failed.json()).toMatchObject({ code: "PORTRAIT_CUTOUT_FAILED", error: "Thiếu model local." });
});

test("U²-Net-P thật tách người; kết hợp mask dọn khe hồng mà giữ mặt và ngón tay", async ({ page }) => {
  await page.goto("/join");
  const raw = (await readFile("tests/fixtures/cutout-portrait.jpg")).toString("base64");
  const result = await page.evaluate(async raw => {
    const { cutoutGeneratedPortrait } = await import("/src/activate/portrait-cutout.ts");
    const { loadImage } = await import("/src/activate/images.ts");
    const source = new Blob([Uint8Array.from(atob(raw), c => c.charCodeAt(0))], { type: "image/jpeg" });
    const clean = await cutoutGeneratedPortrait(source), image = await loadImage(clean), original = await loadImage(source);
    const canvas = document.createElement("canvas"), input = document.createElement("canvas");
    canvas.width = input.width = image.naturalWidth; canvas.height = input.height = image.naturalHeight;
    const ctx = canvas.getContext("2d")!, before = input.getContext("2d")!;
    ctx.drawImage(image,0,0); before.drawImage(original,0,0);
    const sample = (x: number,y: number) => Array.from(ctx.getImageData(x,y,1,1).data);
    return { corner: sample(10,10)[3], gap: sample(565,700)[3], cheek: sample(380,215), originalCheek: Array.from(before.getImageData(380,215,1,1).data), hand: sample(305,535)[3], thumb: sample(369,580)[3], type: clean.type };
  }, raw);
  expect(result.corner).toBe(0); expect(result.gap).toBeLessThan(8);
  // Pillow and browser JPEG decoders can differ slightly in RGB rounding.
  for (let channel = 0; channel < 3; channel++) expect(Math.abs(result.cheek[channel] - result.originalCheek[channel])).toBeLessThanOrEqual(2);
  expect(result.cheek[3]).toBe(255);
  expect(result.hand).toBeGreaterThan(245); expect(result.thumb).toBeGreaterThan(245);
  expect(result.type).toBe("image/png");
});

test("Lỗi tách nền hoàn lại lượt, giữ ảnh upload và không lưu ảnh lỗi", async ({ page }) => {
  let cutoutCalls = 0;
  await page.route("**/api/portrait/generate", async route => route.fulfill({ contentType: "image/png", body: await readFile("public/studio/sample-portrait.png") }));
  await page.route("**/api/portrait/cutout", route => { cutoutCalls++; return route.fulfill({ status: 503, json: { error: "Bộ tách nền đang bận. Lượt tạo không bị trừ." } }); });
  await page.goto("/join");
  await page.evaluate(async () => (await import("/src/activate/employees/storage.ts")).importEmployees([{ row:2, code:"CUT001", name:"Nhân viên kiểm tra tách nền" }], "cutout.xlsx"));
  await page.getByLabel("Mã nhân viên", { exact: true }).fill("CUT001");
  await page.getByRole("button", { name:"Tiếp tục", exact:true }).click();
  await page.getByLabel("Ảnh chân dung nhân viên", { exact: true }).setInputFiles("public/demo/portrait-2.png");
  await page.getByRole("button", { name:"Tạo ảnh · Còn 5 lượt", exact:true }).click();
  await expect(page.getByRole("alert")).toContainText("Bộ tách nền đang bận");
  await expect(page.getByRole("button", { name:"Tạo ảnh · Còn 5 lượt", exact:true })).toBeEnabled();
  await expect(page.getByAltText("Ảnh chân dung nhân viên", { exact:true })).toBeVisible();
  const data = await page.evaluate(async () => {
    const store = await import("/src/activate/employees/storage.ts"), person = (await store.findEmployee("CUT001"))!;
    return { generated: person.generated, pending: person.pending, images: (await store.getEmployeeInvitations(person.id)).length };
  });
  expect(data).toEqual({ generated:0, pending:0, images:0 }); expect(cutoutCalls).toBe(1);
});

test("Thiếu model local dừng trước khi gọi API tạo ảnh", async ({ page }) => {
  let generationCalls = 0;
  await page.route("**/api/portrait/cutout/status", route => route.fulfill({ status:503, json:{error:"Máy chủ chưa sẵn sàng tách nền."} }));
  await page.route("**/api/portrait/generate", route => { generationCalls++; return route.abort(); });
  await page.goto("/join");
  const error = await page.evaluate(async () => {
    const { generatePortrait } = await import("/src/activate/ai.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const source = await (await fetch("/demo/portrait-2.png")).blob();
    try { await generatePortrait(source, await campaignBackground(), { concept:"business", pose:"faster", portraitStyle:"photo" }); }
    catch (error) { return (error as Error).message; }
  });
  expect(error).toContain("Máy chủ chưa sẵn sàng tách nền"); expect(generationCalls).toBe(0);
});
