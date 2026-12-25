import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { test, expect, type Page } from "./fixtures";
import { CAMPAIGN_COMPOSITION_VERSION } from "../src/campaign/layout";

const captures = "/tmp/event-portal-2027-review";
async function capture(page: Page, name: string) {
  await mkdir(captures, { recursive: true });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).filter(image => image.src).map(image => image.decode()));
    const stage = document.querySelector(".campaign-stage");
    const background = stage && /url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(stage).backgroundImage)?.[1];
    if (background) { const image = new Image(); image.src = background; await image.decode(); }
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${captures}/${name}.png`, fullPage: true, animations: "disabled" });
}
/** What tests/helpers/mock-bfl.mjs received in place of the real provider. */
const providerLog = "/tmp/event-portal-bfl.log", providerMode = "/tmp/event-portal-bfl.mode";
const providerCalls = async (): Promise<{ prompt: string; images: string[] }[]> => (await readFile(providerLog, "utf8").catch(() => "")).split("\n").filter(Boolean).map(line => JSON.parse(line));
test.beforeEach(async () => { await rm(providerLog, { force: true }); await rm(providerMode, { force: true }); });
async function admin(page: Page) {
  await page.goto("/dashboard");
  await page.getByLabel("Tài khoản", { exact: true }).fill("manulife");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Manulife1");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Quản lý thư mời", exact: true })).toBeVisible();
}
async function importSample(page: Page) {
  await page.getByRole("link", { name: "Quản lý dữ liệu", exact: true }).click();
  await page.getByLabel("Chọn file Excel", { exact: true }).setInputFiles("docs/templates/mau-nhan-vien.xlsx");
  await page.getByLabel("Mật khẩu cấp 2", { exact: true }).fill("test-level-2");
  await page.getByRole("button", { name: "Import 5 nhân viên", exact: true }).click();
  await expect(page.getByText(/^Đã import 5 nhân viên/)).toBeVisible();
  await page.getByRole("link", { name: "Quản lý thư mời", exact: true }).click();
  await expect(page.locator(".campaign-employee-table tbody tr")).toHaveCount(5);
}
async function employee(page: Page, code: string) {
  await page.goto("/");
  await page.getByLabel("Mã đại lý", { exact: true }).fill(code);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByLabel("Tên của bạn", { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Đà Lạt", exact: true }).check();
}

test("Đăng nhập dashboard, import hai cột, lọc theo địa điểm và tiến độ, kiểm tra lỗi và giữ phiên", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard"); await capture(page, "dashboard-login-desktop");
  await page.getByLabel("Tài khoản", { exact: true }).fill("manulife");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("sai");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("chưa đúng");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Manulife1");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByRole("link", { name: "Quản lý dữ liệu", exact: true }).click(); await expect(page.getByRole("heading", { name: "Quản lý dữ liệu", exact: true })).toBeVisible();
  const templateDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Tải file mẫu (5 người)" }).click();
  const template = new ExcelJS.Workbook();
  await template.xlsx.load(await readFile((await (await templateDownload).path())!));
  expect(template.worksheets[0].getRow(1).values).toEqual([undefined, "ma_nhan_vien", "ho_ten", "khu_vuc", "dia_diem", "vip"]);
  await importSample(page); await capture(page, "dashboard-desktop");
  const rows = page.locator(".campaign-employee-table tbody tr"), place = page.getByLabel("Lọc địa điểm", { exact: true });
  await place.selectOption("dalat"); await expect(rows).toHaveCount(0);
  await place.selectOption("none"); await expect(rows).toHaveCount(5);
  await page.getByRole("button", { name: "Bỏ lọc", exact: true }).click(); await expect(place).toHaveValue("all");
  const newcomers = page.getByRole("button", { name: /Chưa tạo ảnh$/ });
  await newcomers.click(); await expect(newcomers).toHaveAttribute("aria-pressed", "true"); await expect(rows).toHaveCount(5);
  await page.getByRole("button", { name: /Đã nhận thư mời$/ }).click(); await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Bỏ lọc", exact: true }).click();
  await page.getByLabel("Tìm nhân viên", { exact: true }).fill("ngoc linh");
  await expect(page.locator(".campaign-employee-table tbody tr")).toHaveCount(1);
  await page.getByLabel("Tìm nhân viên", { exact: true }).fill("");
  await page.reload(); await expect(page.locator(".campaign-employee-table tbody tr")).toHaveCount(5);
  for (const width of [390, 320]) { await page.setViewportSize({ width, height: 844 }); await capture(page, `dashboard-${width}`); }
  await page.getByRole("link", { name: "Quản lý dữ liệu", exact: true }).click(); await capture(page, "dashboard-data-320");
  const wb = new ExcelJS.Workbook(), sheet = wb.addWorksheet("Nhan vien");
  sheet.addRow(["ma_nhan_vien", "ho_ten"]); sheet.addRow(["BAD001", ""]);
  await page.getByLabel("Chọn file Excel", { exact: true }).setInputFiles({ name: "thieu-ten.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
  await expect(page.locator(".dashboard-invalid")).toContainText("Họ tên");
  await expect(page.getByRole("button", { name: "Import 0 nhân viên", exact: true })).toBeDisabled();
  await page.getByRole("link", { name: "Quản lý thư mời", exact: true }).click();
  await expect(page.locator(".campaign-employee-table tbody tr")).toHaveCount(5);
});

for (const [code, location] of [["ML001", "dalat"], ["ML002", "halong"]] as const) test(`Nhận thư mời ${location}: mã đại lý riêng, 4 ảnh tham chiếu, ảnh/PNG đúng nền và dashboard cập nhật`, async ({ page, browser }) => {
  await admin(page); await importSample(page);
  const context = await browser.newContext({ viewport: { width: 430, height: 929 } });
  try {
    const guest = await context.newPage(), errors: string[] = []; guest.on("pageerror", error => errors.push(error.message));
    // One upload carries the photo; every other step runs on the server.
    const uploads: string[] = []; guest.on("request", request => { if (/^(multipart|image)\//.test(request.headers()["content-type"] ?? "")) uploads.push(new URL(request.url()).pathname); });
    await guest.goto("/");
    await expect(guest.getByLabel("Mã đại lý", { exact: true })).toBeVisible();
    await capture(guest, "recipient-login");
    await guest.getByLabel("Mã đại lý", { exact: true }).fill(code);
    await guest.getByLabel("Mật khẩu", { exact: true }).fill(code);
    await guest.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(guest.getByLabel("Tên của bạn", { exact: true })).toBeVisible();
    await guest.setViewportSize({ width: 450, height: 800 });
    await capture(guest, "recipient-form-450");
    await expect(guest.getByLabel("Tên của bạn", { exact: true })).toHaveAttribute("readonly", "");
    await expect(guest.getByLabel("Dáng người", { exact: true })).toHaveCount(0);
    const poses = guest.getByRole("group", { name: "Dáng pose" }).getByRole("radio");
    await expect(poses).toHaveCount(3);
    await expect(poses.first()).toBeChecked();
    await guest.getByRole("radio", { name: /^Better:/ }).check();
    const locations = guest.getByRole("group", { name: "Địa điểm" }).getByRole("radio");
    await expect(locations).toHaveCount(2);
    await expect(guest.locator('input[name="campaign-location"]:checked')).toHaveCount(0);
    await guest.getByRole("radio", { name: location === "dalat" ? "Đà Lạt" : "Hạ Long", exact: true }).check();
    await guest.getByLabel("Ảnh của bạn", { exact: true }).setInputFiles("public/demo/portrait-2.png");
    for (const [width, height] of [[430, 929], [390, 844], [320, 844]]) { await guest.setViewportSize({ width, height }); await capture(guest, `recipient-form-${width}`); }
    await guest.getByRole("button", { name: "Nhận thư mời", exact: true }).click();
    await expect(guest.getByRole("button", { name: "Tải thư mời", exact: true })).toBeVisible();
    const [sent] = await providerCalls(); expect(await providerCalls()).toHaveLength(1);
    const images = sent!.images.map(image => Buffer.from(image.split(",")[1]!, "base64")); expect(images).toHaveLength(4);
    for (const image of images) expect(Math.max(image.readUInt32BE(16), image.readUInt32BE(20))).toBeLessThanOrEqual(511);
    expect(images[2]!.equals(images[3]!)).toBe(false);
    // A torso swatch is tall/narrow; the old full shirt includes both flat
    // sleeves and supplies a competing standing-body silhouette to the model.
    expect(images[1]!.readUInt32BE(16) / images[1]!.readUInt32BE(20)).toBeLessThan(.7);
    expect(uploads).toEqual(["/api/invitations/create"]);
    expect(sent!.prompt).toContain("ONLY source of identity"); expect(sent!.prompt.toLowerCase()).toContain("green short-sleeved"); expect(sent!.prompt).not.toContain("Nguyễn");
    const saved = await guest.evaluate(async () => {
      const { portal } = await import("/src/campaign/api.ts");
      const session = await portal.session(), person = await portal.employee(session.employee!.id), image = (await portal.invitation(person.selectedId!))!;
      const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).map(v => v.toString(16).padStart(2, "0")).join("");
      const bitmap = await createImageBitmap(image.preview!); const dimensions = [bitmap.width, bitmap.height]; bitmap.close();
      return { person, name: image.name, agency: image.agency, campaign: image.campaign, pose: image.selection!.pose, bodyStyle: image.selection!.bodyStyle, publishedStyle: image.issued!.selection.bodyStyle, card: await hash(image.issued!.card), identity: await hash(image.portraitIdentity!), issuedIdentity: await hash(image.issued!.portraitIdentity!), dimensions };
    });
    expect(saved.person.code).toBe(code); expect(saved.person.generated).toBe(1); expect(saved.person.pending).toBe(0);
    expect(saved.person.receivedAt).toBeGreaterThan(0); expect(saved.person.agencyCode).toBe(code);
    expect(saved.name).toBe(code === "ML001" ? "Nguyễn Minh Anh" : "Trần Hoàng Nam"); // locked to the imported name
    expect(saved.campaign?.location).toBe(location);
    expect(saved.bodyStyle).toBe("balanced"); expect(saved.publishedStyle).toBe("balanced");
    expect(saved.identity).toBe(createHash("sha256").update(images[0]!).digest("hex"));
    expect(saved.issuedIdentity).toBe(saved.identity);
    expect(["stronger", "faster", "better"]).toContain(saved.pose); expect(saved.dimensions).toEqual([1080, 1920]);
    expect(sent!.prompt).toContain(`Required pose: ${saved.pose.toUpperCase()}`);
    await guest.setViewportSize({ width: 450, height: 800 }); await capture(guest, `invitation-${location}`);
    const download = guest.waitForEvent("download"); await guest.getByRole("button", { name: "Tải thư mời", exact: true }).click();
    expect(createHash("sha256").update(await readFile((await (await download).path())!)).digest("hex")).toBe(saved.card);
    await (await download).saveAs(`${captures}/invitation-${location}-card.png`);
    await guest.getByRole("button", { name: /^Xem ảnh lớn:/ }).first().click();
    await expect(guest.getByRole("button", { name: "Đóng ảnh", exact: true })).toBeFocused(); await guest.keyboard.press("Escape");
    await guest.reload(); await guest.getByRole("button", { name: "Xem thư mời đã nhận", exact: true }).click(); await expect(guest.getByRole("button", { name: "Tải thư mời", exact: true })).toBeVisible();
    expect(await providerCalls()).toHaveLength(1);
    const row = page.locator(".campaign-employee-table tbody tr").filter({ hasText: code });
    await expect(row).toContainText("Đã nhận", { timeout: 15_000 });
    await row.getByRole("button", { name: "Xem chi tiết", exact: true }).click(); await expect(page.locator(".dashboard-image-history img")).toHaveCount(1);
    await page.getByRole("button", { name: "Đóng chi tiết", exact: true }).click();
    if (location === "dalat") {
      await guest.getByRole("button", { name: "Tạo lại ảnh", exact: true }).click();
      await expect(guest.getByLabel("Dáng người", { exact: true })).toHaveCount(0);
      await guest.getByLabel("Ảnh của bạn", { exact: true }).setInputFiles("public/demo/portrait-3.png");
      await guest.getByRole("button", { name: "Nhận thư mời", exact: true }).click();
      await expect(guest.getByRole("button", { name: "Tải thư mời", exact: true })).toBeVisible();
      const calls = await providerCalls(); expect(calls).toHaveLength(2);
      const identity = createHash("sha256").update(Buffer.from(calls[1]!.images[0]!.split(",")[1]!, "base64")).digest("hex");
      expect(identity).not.toBe(saved.identity);
      const latest = await guest.evaluate(async () => {
        const { portal } = await import("/src/campaign/api.ts");
        const person = (await portal.session()).employee!, image = (await portal.invitation(person.selectedId!))!;
        const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).map(v => v.toString(16).padStart(2, "0")).join("");
        return { original: await hash(image.original), identity: await hash(image.portraitIdentity!), generated: person.generated, receivedAt: person.receivedAt };
      });
      expect(latest.generated).toBe(2); expect(latest.identity).toBe(identity);
      expect(latest.original).toBe(createHash("sha256").update(await readFile("public/demo/portrait-3.png")).digest("hex"));
      await expect(guest.locator(".recipient-strip .recipient-thumb")).toHaveCount(2);
      await guest.getByRole("button", { name: "Chọn ảnh 1", exact: true }).click();
      await expect(guest.getByRole("button", { name: "Chọn ảnh 1", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(guest.getByRole("button", { name: "Chọn ảnh 2", exact: true })).toBeEnabled();
      const chosen = await guest.evaluate(async () => { const { portal } = await import("/src/campaign/api.ts"); const person = (await portal.session()).employee!; return portal.employee(person.id); });
      expect(chosen.generated).toBe(2); expect(chosen.selectedId).toBe(saved.person.selectedId); expect(chosen.receivedAt).toBe(latest.receivedAt);
      const firstDownload = guest.waitForEvent("download"); await guest.getByRole("button", { name: "Tải thư mời", exact: true }).click();
      expect(createHash("sha256").update(await readFile((await (await firstDownload).path())!)).digest("hex")).toBe(saved.card);
      await guest.reload(); await guest.getByRole("button", { name: "Xem thư mời đã nhận", exact: true }).click(); await expect(guest.getByRole("button", { name: "Chọn ảnh 1", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(guest.locator(".recipient-strip .recipient-thumb")).toHaveCount(2); expect(await providerCalls()).toHaveLength(2);
      await guest.setViewportSize({ width: 320, height: 844 }); await capture(guest, "recipient-gallery-320");
      await guest.setViewportSize({ width: 1440, height: 1000 }); await capture(guest, "recipient-gallery-desktop");
      // One screen: preview, download button and thumbnail strip all visible without scrolling.
      for (const size of [{ width: 360, height: 640 }, { width: 1440, height: 900 }]) {
        await guest.setViewportSize(size);
        for (const selector of [".campaign-result-preview img", ".campaign-download", ".recipient-strip"]) {
          for (const element of await guest.locator(selector).all()) {
            const box = (await element.boundingBox())!;
            expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(size.height);
          }
        }
        expect(await guest.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(size.height);
      }
    }
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test("Lỗi tạo ảnh không trừ lượt, giữ form/ảnh, chặn hồ sơ khác và nhận lại được sau lỗi", async ({ page, browser }) => {
  await admin(page); await importSample(page);
  const context = await browser.newContext();
  try {
    const guest = await context.newPage(); await employee(guest, "ML003");
    await guest.getByLabel("Ảnh của bạn", { exact: true }).setInputFiles("public/demo/portrait-2.png");
    await writeFile(providerMode, "moderated");
    await guest.getByRole("button", { name: "Nhận thư mời", exact: true }).click();
    await expect(guest.getByRole("alert")).toContainText("bộ lọc nội dung");
    await expect(guest.getByLabel("Mã số đại lý", { exact: true })).toHaveValue("ML003");
    await expect(guest.getByRole("button", { name: "Nhận thư mời", exact: true })).toBeEnabled();
    const snapshot = await guest.evaluate(async () => { const { portal } = await import("/src/campaign/api.ts"); const session = await portal.session(); return portal.employee(session.employee!.id); });
    expect(snapshot.generated).toBe(0); expect(snapshot.pending).toBe(0); expect(snapshot.receivedAt).toBeUndefined();
    const forbidden = await guest.request.post("/api/data/employees/get", { data: { id: "someone-else" } }); expect(forbidden.status()).toBe(403);
    const blockedDashboard = await guest.request.post("/api/data/employees/dashboard", { data: {} }); expect(blockedDashboard.status()).toBe(403);
    await rm(providerMode);
    await guest.getByRole("button", { name: "Nhận thư mời", exact: true }).click();
    await expect(guest.getByRole("button", { name: "Tải thư mời", exact: true })).toBeVisible();
  } finally { await context.close(); }
});

test("Tên dài, nội dung tên/đại lý trên canvas không thêm Anh/Chị; prompt đủ ba pose và giữ trong giới hạn", async ({ page }) => {
  await admin(page);
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { composeInvitation, campaignGraphic } = await import("/src/campaign/composition.ts"), { eventPortraitPrompt } = await import("/src/campaign/generation.ts");
    const portrait = await (await fetch("/nhan-thu-moi/avatar.png")).blob();
    const texts: string[] = [], original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) { texts.push(text); original.call(this, text, x, y, maxWidth); };
    try { await composeInvitation({ location: "dalat", name: "Nguyễn Thị Hoàng Anh Ánh Dương", agencyName: "HCMC", agencyCode: "000123", portrait }); }
    finally { CanvasRenderingContext2D.prototype.fillText = original; }
    const originalArt = await createImageBitmap(await (await fetch("/da-lat/TEXT%20KV-v2.png")).blob()), cleanArt = await createImageBitmap(await campaignGraphic("/da-lat/TEXT%20KV-v2.png"));
    const c = document.createElement("canvas"); c.width = originalArt.width; c.height = originalArt.height; const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(originalArt, 0, 0); const raw = g.getImageData(0, 0, c.width, c.height).data;
    g.clearRect(0, 0, c.width, c.height); g.drawImage(cleanArt, 0, 0); const clean = g.getImageData(0, 0, c.width, c.height).data;
    let black = 0, blackCleared = 0, coloured = 0, colouredKept = 0;
    for (let i = 0; i < raw.length; i += 4) {
      if (raw[i] === 0 && raw[i+1] === 0 && raw[i+2] === 0 && raw[i+3] === 255) { black++; if (clean[i+3] === 0) blackCleared++; }
      if (Math.max(raw[i], raw[i+1], raw[i+2]) > 80 && raw[i+3] === 255) { coloured++; if (clean[i] === raw[i] && clean[i+1] === raw[i+1] && clean[i+2] === raw[i+2] && clean[i+3] === raw[i+3]) colouredKept++; }
    }
    originalArt.close(); cleanArt.close();
    return { texts, black, blackCleared, coloured, colouredKept, prompts: (["stronger", "faster", "better"] as const).map(pose => eventPortraitPrompt(pose)) };
  });
  expect(result.texts).toEqual(["Nguyễn Thị Hoàng Anh Ánh Dương", "HCMC | 000123"]);

  for (const prompt of result.prompts) {
    expect(prompt.length).toBeLessThanOrEqual(4000); expect(prompt).toContain("Image 3");
    expect(prompt).toContain("render it ONCE");
    expect(prompt).toContain("LEFT hand resting ON THE HIP"); expect(prompt).not.toContain("left arm rests down");
    expect(prompt).toContain("FIVE anatomical digits");
    expect(prompt).toContain("Bare eyes stay bare"); expect(prompt).toContain("EXACT expression");
    expect(prompt).toContain("same visible teeth"); expect(prompt).toContain("never straighten");
    expect(prompt).not.toContain("Retain the original head tilt"); expect(prompt).not.toContain("Gently lift a lowered chin");
    expect(prompt).not.toContain("85mm"); expect(prompt).toContain("both mandatory");
    expect(prompt).toContain("ONLY that hand rests there"); expect(prompt).toContain("upper-chest or shoulder height");
    expect(prompt).not.toContain("Identity has priority over pose");
    expect(prompt).toContain("Required wardrobe for EVERY pose");
    expect(prompt).toContain("BOTH sleeve hems end on the UPPER ARMS");
    expect(prompt).toContain("forearms and wrists are BARE SKIN");
    expect(prompt).toContain("discard ALL clothing shown in that pose reference");
  }
  expect(result.prompts[0]).toContain("Required pose: STRONGER");
  expect(result.prompts[1]).toContain("Required pose: FASTER");
  expect(result.prompts[1]).toContain("Match the Faster v1 reference");
  expect(result.prompts[1]).toContain("four distinct rounded knuckles");
  expect(result.prompts[1]).toContain("ONE separate opposable THUMB");
  expect(result.prompts[1]).not.toContain("UNDERNEATH the four curled fingers");
  expect(result.prompts[2]).toContain("Required pose: BETTER");
  expect(result.prompts[2]).toContain("ONLY the INDEX finger");
  expect(result.prompts[2]).toContain("THREE distinct folded-finger contours");
  expect(result.prompts[2]).toContain("one separate bent THUMB");
  expect(result.prompts[2]).toContain("do not hide the little finger behind the thumb");
  expect(result.black).toBeGreaterThan(1000); expect(result.blackCleared).toBe(result.black);
  expect(result.coloured).toBeGreaterThan(1000); expect(result.colouredKept).toBe(result.coloured);
});

test("Cắt đúng khuôn mặt nằm lệch trong ảnh rộng, không gửi toàn thân hoặc chọn ngầm ảnh nhiều người", async ({ page }) => {
  await admin(page);
  let providerCalls = 0;
  await page.route("**/api/portrait/generate", route => { providerCalls++; return route.abort(); });
  const result = await page.evaluate(async () => {
    const { analyzeFace, campaignIdentity } = await import("/src/campaign/face.ts"), { canvasBlob, loadImage } = await import("/src/activate/image-utils.ts");
    const source = await loadImage(await (await fetch("/demo/portrait-2.png")).blob());
    const canvas = document.createElement("canvas"); canvas.width = 1300; canvas.height = 900;
    const ctx = canvas.getContext("2d")!; ctx.fillStyle = "white"; ctx.fillRect(0, 0, 1300, 900); ctx.drawImage(source, 850, 250, 400, 400);
    const wide = await canvasBlob(canvas), wideFace = await analyzeFace(wide), cropped = await campaignIdentity(wide), croppedFace = await analyzeFace(cropped), bitmap = await createImageBitmap(cropped);
    const dimensions = [bitmap.width, bitmap.height]; bitmap.close();
    ctx.drawImage(source, 100, 250, 400, 400);
    let groupError = "";
    try { await campaignIdentity(await canvasBlob(canvas)); } catch (error) { groupError = (error as Error).message; }
    ctx.fillRect(0, 0, 1300, 900); let emptyError = "";
    try { await campaignIdentity(await canvasBlob(canvas)); } catch (error) { emptyError = (error as Error).message; }
    const { generateEventPortrait } = await import("/src/campaign/generation.ts");
    const { CAMPAIGN_ASSETS } = await import("/src/campaign/locations.ts");
    const object = await (await fetch(CAMPAIGN_ASSETS.shirt)).blob();
    let objectError = "";
    try { await generateEventPortrait(object, "stronger", 1); } catch (error) { objectError = (error as Error).message; }
    return { wideFace, croppedFace, dimensions, groupError, emptyError, objectError };
  });
  expect(result.wideFace.count).toBe(1); expect(result.wideFace.face!.x).toBeGreaterThan(.7);
  expect(result.croppedFace.count).toBe(1); expect(result.croppedFace.face!.width).toBeGreaterThan(.35);
  expect(Math.max(...result.dimensions)).toBeLessThanOrEqual(511);
  expect(result.groupError).toContain("nhiều khuôn mặt"); expect(result.emptyError).toContain("Chưa nhìn rõ");
  expect(result.objectError).toContain("Chưa nhìn rõ"); expect(providerCalls).toBe(0);
});

test("Thêm khoảng trong suốt quanh avatar không đổi bố cục hoặc che lịch trình", async ({ page }) => {
  await admin(page);
  let calls = 0;
  await page.route("**/api/portrait/analyze", route => route.fulfill({ json: { count: 1, face: calls++ === 0
    ? { x: 195/490, y: 62/651, width: 150/490, height: 150/651 }
    : { x: 395/1000, y: 162/1000, width: 150/1000, height: 150/1000 } } }));
  const result = await page.evaluate(async () => {
    const { composeInvitation } = await import("/src/campaign/composition.ts"), { canvasBlob, loadImage } = await import("/src/activate/image-utils.ts");
    const portrait = await (await fetch("/nhan-thu-moi/avatar.png")).blob(), image = await loadImage(portrait);
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1000; canvas.getContext("2d")!.drawImage(image, 200, 100);
    const padded = await canvasBlob(canvas), input = { location: "dalat" as const, name: "Phan Thị Mỹ Tâm", agencyName: "HCMC", agencyCode: "123456" };
    const first = await composeInvitation({ ...input, portrait }), second = await composeInvitation({ ...input, portrait: padded });
    const pixels = async (blob: Blob) => { const image = await loadImage(blob), c = document.createElement("canvas"); c.width = 1080; c.height = 1920; const ctx = c.getContext("2d")!; ctx.drawImage(image, 0, 0); return ctx.getImageData(0, 0, 1080, 1920).data; };
    const [a,b,bg] = await Promise.all([pixels(first.card), pixels(second.card), pixels(first.background)]);
    let maxDelta = 0, scheduleChanges = 0, totalDelta = 0;
    for (let i = 0; i < a.length; i++) { const delta = Math.abs(a[i] - b[i]); maxDelta = Math.max(maxDelta, delta); totalDelta += delta; if (i >= 1560*1080*4 && a[i] !== bg[i]) scheduleChanges++; }
    // Canvas PNG round-trips quantize RGB under partial alpha. Geometry must
    // remain identical, with only a single colour level of edge rounding.
    return { maxDelta, meanDelta: totalDelta / a.length, scheduleChanges };
  });
  expect(calls).toBe(2); expect(result.maxDelta).toBeLessThanOrEqual(1); expect(result.meanDelta).toBeLessThan(.01); expect(result.scheduleChanges).toBe(0);
});

test("Avatar cao/face bị nhận diện nhỏ vẫn không che tiêu đề và lịch trình", async ({ page }) => {
  await admin(page);
  await page.route("**/api/portrait/analyze", route => route.fulfill({ json: { count: 1, face: { x: .4, y: .15, width: .06, height: .045 } } }));
  const result = await page.evaluate(async () => {
    const { composeInvitation } = await import("/src/campaign/composition.ts"), { canvasBlob, loadImage } = await import("/src/activate/image-utils.ts");
    const figure = document.createElement("canvas"); figure.width = 768; figure.height = 1024;
    const fg = figure.getContext("2d")!; fg.fillStyle = "#ff5500"; fg.fillRect(80, 12, 630, 1012);
    // Very faint pixels outside alpha bounds must not leak over the heading.
    fg.fillStyle = "#ff550010"; fg.fillRect(0, 0, 768, 12);
    const portrait = await canvasBlob(figure), checks = [];
    for (const location of ["dalat", "halong"] as const) {
      const { card, background } = await composeInvitation({ location, name: "Tên kiểm tra", agencyName: "HCMC", agencyCode: "123456", portrait });
      const pixels = async (blob: Blob) => { const image = await loadImage(blob), c = document.createElement("canvas"); c.width = 1080; c.height = 1920; const ctx = c.getContext("2d")!; ctx.drawImage(image, 0, 0); return ctx.getImageData(0, 0, 1080, 1920).data; };
      const [out, bg] = await Promise.all([pixels(card), pixels(background)]);
      let headingChanges = 0, scheduleChanges = 0, visibleAvatar = 0;
      for (let y = 450; y < 580; y++) for (let x = 0; x < 1080; x++) for (let c = 0; c < 4; c++) { const i = (y*1080+x)*4+c; if (out[i] !== bg[i]) headingChanges++; }
      for (let i = 1560*1080*4; i < out.length; i++) if (out[i] !== bg[i]) scheduleChanges++;
      for (let y = 600; y < 950; y++) for (let x = 200; x < 880; x++) { const i = (y*1080+x)*4; if (out[i] > 240 && out[i+1] > 70 && out[i+1] < 100 && out[i+2] < 10) visibleAvatar++; }
      checks.push({ headingChanges, scheduleChanges, visibleAvatar });
    }
    return checks;
  });
  for (const check of result) { expect(check.headingChanges).toBe(0); expect(check.scheduleChanges).toBe(0); expect(check.visibleAvatar).toBeGreaterThan(10000); }
});

for (const oldVersion of [1, 2]) test(`Mở thiệp v${oldVersion} tự cập nhật ảnh xem/tải, không gọi AI hoặc trừ thêm lượt`, async ({ page }) => {
  await admin(page); await importSample(page); await employee(page, "ML001");
  let aiCalls = 0;
  await page.route("**/api/portrait/generate", route => { aiCalls++; return route.abort(); });
  const before = await page.evaluate(async version => {
    const { portal } = await import("/src/campaign/api.ts"), { rawDataCall } = await import("/src/activate/data-client.ts"), { CAMPAIGN } = await import("/src/activate/types.ts");
    const person = (await portal.session()).employee!, portrait = await (await fetch("/nhan-thu-moi/avatar.png")).blob();
    const { attempt } = await portal.reserve(person.id, crypto.randomUUID(), { name: person.name, agencyName: "HCMC", agencyCode: person.code, location: "dalat" });
    await portal.complete(attempt.id, { id: attempt.invitationId, employeeId: person.id, eventId: CAMPAIGN.id, code: crypto.randomUUID(), name: person.name, agency: "HCMC", campaign: { location: "dalat", agencyCode: person.code, version }, original: portrait, portraitSource: portrait, portrait, preview: portrait, background: portrait, sourceVersion: 1, portraitVersion: 1, revision: 1, selection: { pose: "stronger", outfit: "custom", model: "demo", seed: 1, palette: [] }, rsvp: "pending", createdAt: 10, updatedAt: 10 });
    const saved = await rawDataCall("invitations/get", { id: attempt.invitationId });
    return { employee: await portal.employee(person.id), issuedAt: saved.issued.issuedAt };
  }, oldVersion);
  await page.reload(); await page.getByRole("button", { name: "Xem thư mời đã nhận", exact: true }).click(); await expect(page.getByRole("button", { name: "Tải thư mời", exact: true })).toBeVisible();
  const after = await page.evaluate(async () => {
    const { portal } = await import("/src/campaign/api.ts"), { rawDataCall } = await import("/src/activate/data-client.ts");
    const person = (await portal.session()).employee!, image = await rawDataCall("invitations/get", { id: person.selectedId! });
    const bitmap = await createImageBitmap(image.preview); const dimensions = [bitmap.width, bitmap.height]; bitmap.close();
    const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).join(",");
    return { employee: await portal.employee(person.id), version: image.campaign.version, dimensions, issuedAt: image.issued.issuedAt, preview: await hash(image.preview), download: await hash(image.issued.card), source: await hash(image.portraitSource), sample: await hash(await (await fetch("/nhan-thu-moi/avatar.png")).blob()) };
  });
  expect(after.version).toBe(CAMPAIGN_COMPOSITION_VERSION); expect(after.dimensions).toEqual([1080,1920]); expect(after.employee).toEqual(before.employee);
  expect(after.issuedAt).toBe(before.issuedAt); expect(after.preview).toBe(after.download); expect(after.source).toBe(after.sample); expect(aiCalls).toBe(0);
});

test("Đăng nhập lại vào thẳng form: chỉ tải thư mời đã nhận khi khách bấm xem", async ({ page }) => {
  await admin(page); await importSample(page); await employee(page, "ML001");
  await expect(page.getByRole("button", { name: "Xem thư mời đã nhận", exact: true })).toHaveCount(0);
  await page.evaluate(async () => {
    const { portal } = await import("/src/campaign/api.ts"), { CAMPAIGN } = await import("/src/activate/types.ts");
    const { CAMPAIGN_COMPOSITION_VERSION: version } = await import("/src/campaign/layout.ts"), { PORTRAIT_MATTE_VERSION } = await import("/src/activate/design.ts");
    const person = (await portal.session()).employee!, image = await (await fetch("/nhan-thu-moi/avatar.png")).blob();
    const { attempt, employee: saved } = await portal.reserve(person.id, crypto.randomUUID(), { name: person.name, agencyName: "HCMC", agencyCode: person.code, location: "dalat" });
    await portal.complete(attempt.id, { id: attempt.invitationId, employeeId: person.id, eventId: CAMPAIGN.id, code: crypto.randomUUID(), name: saved.registeredName!, agency: saved.agencyName ?? "", campaign: { location: saved.location!, agencyCode: saved.agencyCode!, version }, original: image, portraitSource: image, portrait: image, portraitMatteVersion: PORTRAIT_MATTE_VERSION, preview: image, background: image, sourceVersion: 1, portraitVersion: 1, revision: 1, layoutVersion: 1, selection: { style: "photo", bodyStyle: "balanced", concept: "business", outfit: "custom", pose: "stronger", seed: 1 }, rsvp: "pending", createdAt: Date.now(), updatedAt: Date.now() } as any);
  });
  const view = page.getByRole("button", { name: "Xem thư mời đã nhận", exact: true }), download = page.getByRole("button", { name: "Tải thư mời", exact: true });
  await expect(view).toBeVisible(); await page.getByRole("button", { name: "Đăng xuất", exact: true }).click();
  await expect(page.getByLabel("Mã đại lý", { exact: true })).toBeVisible(); await page.reload();
  const loads: string[] = []; page.on("request", request => { if (/\/api\/(assets\/|data\/invitations\/get|data\/employees\/images)/.test(request.url())) loads.push(request.url()); });
  await page.getByLabel("Mã đại lý", { exact: true }).fill("ML001"); await page.getByLabel("Mật khẩu", { exact: true }).fill("ML001");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(view).toBeVisible();
  await page.waitForTimeout(6_000); // Longer than one 5 s refresh.
  await expect(download).toHaveCount(0); await expect(page.getByLabel("Tên của bạn", { exact: true })).toBeVisible();
  expect(loads).toEqual([]);
  await view.click(); await expect(download).toBeVisible(); expect(loads.length).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Chọn ảnh 1", exact: true })).toHaveAttribute("aria-pressed", "true");
  const file = page.waitForEvent("download"); await download.click(); expect((await file).suggestedFilename()).toBe("thu-moi-ML001.png");
});

test("Tải lại trang giữa lúc đang tạo: máy chủ vẫn làm tiếp và trang tự hiện thư mời", async ({ page, browser }) => {
  await admin(page); await importSample(page);
  const context = await browser.newContext();
  try {
    const guest = await context.newPage(); await employee(guest, "ML004");
    await guest.getByLabel("Ảnh của bạn", { exact: true }).setInputFiles("public/demo/portrait-2.png");
    const accepted = guest.waitForResponse("**/api/invitations/create");
    await guest.getByRole("button", { name: "Nhận thư mời", exact: true }).click(); expect((await accepted).status()).toBe(202);
    await guest.reload();
    await expect(guest.getByRole("button", { name: /^(Tải thư mời|Xem thư mời đã nhận)$/ }).first()).toBeVisible({ timeout: 30_000 });
    expect(await providerCalls()).toHaveLength(1);
    const person = await guest.evaluate(async () => { const { portal } = await import("/src/campaign/api.ts"); return portal.employee((await portal.session()).employee!.id); });
    expect(person.generated).toBe(1); expect(person.pending).toBe(0); expect(person.selectedId).toBeTruthy();
  } finally { await context.close(); }
});

test("Mạng chậm: thư mời hiện ngay bằng ảnh nhẹ, nút tải mở khi ảnh gốc về; tải hỏng thì thử lại được", async ({ page, browser }) => {
  await admin(page); await importSample(page);
  const context = await browser.newContext();
  try {
    const guest = await context.newPage(); await employee(guest, "ML005");
    let release!: () => void, broken = true; const gate = new Promise<void>(resolve => { release = resolve; });
    await guest.route(/\/api\/assets\/[a-f0-9]{64}$/, async route => { await gate; return broken ? route.abort() : route.continue(); });
    await guest.getByLabel("Ảnh của bạn", { exact: true }).setInputFiles("public/demo/portrait-2.png");
    await guest.getByRole("button", { name: "Nhận thư mời", exact: true }).click();
    const image = guest.locator(".campaign-result-preview img");
    await expect(image).toHaveAttribute("src", /\/preview$/); await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(720);
    await expect(guest.getByRole("button", { name: /^Đang tải ảnh/ })).toBeDisabled(); await expect(guest.getByRole("button", { name: "Tải thư mời", exact: true })).toHaveCount(0);
    release(); const again = guest.getByRole("button", { name: "Thử tải lại", exact: true }); await expect(again).toBeVisible({ timeout: 20_000 });
    broken = false; await again.click();
    const download = guest.waitForEvent("download"); await guest.getByRole("button", { name: "Tải thư mời", exact: true }).click();
    const file = await readFile((await (await download).path())!); expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([1080, 1920]);
  } finally { await context.close(); }
});
