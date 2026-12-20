import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "./fixtures";

const configButton = (page: Page) => page.getByRole("button", { name: "Cấu hình demo", exact: true });
const applyButton = (page: Page) => page.getByRole("button", { name: "Áp dụng cấu hình", exact: true });

async function mockPortraits(page: Page) {
  const body = await readFile("public/studio/sample-portrait.png");
  const calls: FormData[] = [];
  await page.route("**/api/logo?**", (route) => route.fulfill({ status: 404, json: { error: "not found" } }));
  await page.route("**/api/portrait/generate", async (route) => {
    const request = route.request();
    calls.push(await new Request("http://test.local", {
      method: "POST",
      headers: { "Content-Type": request.headers()["content-type"] },
      body: request.postDataBuffer()!,
    }).formData());
    await route.fulfill({ contentType: "image/png", body });
  });
  return calls;
}

test("Concept chỉ lưu khi áp dụng, đồng bộ tab, nhớ nền chung, giữ sau reload và kiểm tra mô tả tùy chỉnh", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/create");
  const other = await context.newPage();
  await other.addInitScript(() => { (window as any).BroadcastChannel = undefined; });
  await other.goto("/create");
  await configButton(page).click();
  await page.getByLabel("Concept sự kiện").selectOption("superhero");
  await page.getByLabel("Đóng cấu hình", { exact: true }).click();
  await expect(page.locator(".active-concept")).toContainText("Doanh nhân");
  await expect(other.locator(".active-concept")).toContainText("Doanh nhân");

  await configButton(page).click();
  await page.getByLabel("Concept sự kiện").selectOption("superhero");
  await page.getByLabel("Phong cách chân dung").selectOption("photo");
  await page.getByLabel("Pose", { exact: true }).selectOption("faster");
  await page.getByLabel(/Mô tả bổ sung/).fill("Giáp trắng xanh, ánh sáng điện ảnh.");
  await page.getByLabel("Nền thiệp chung").setInputFiles("public/demo/portrait-2.png");
  await expect(page.getByAltText("Nền thiệp chung", { exact: true })).toBeVisible();
  await expect(applyButton(page)).toBeEnabled();
  await page.getByLabel("Concept sự kiện").selectOption("astronaut");
  await expect(page.getByAltText("Nền thiệp chung", { exact: true })).toBeVisible();
  await page.getByLabel("Concept sự kiện").selectOption("superhero");
  await expect(page.getByAltText("Nền thiệp chung", { exact: true })).toBeVisible();
  await applyButton(page).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(other.locator(".active-concept")).toContainText("Superhero");
  await expect(other.locator(".active-concept")).toContainText("Chân thực");
  await page.reload();
  await expect(page.locator(".active-concept")).toContainText("Superhero");
  await configButton(page).click();
  await expect(page.getByLabel(/Mô tả bổ sung/)).toHaveValue("Giáp trắng xanh, ánh sáng điện ảnh.");
  await expect(page.getByLabel("Pose", { exact: true })).toHaveValue("faster");
  await expect(page.getByAltText("Nền thiệp chung", { exact: true })).toBeVisible();
  await page.screenshot({ path: "/tmp/event-portal-concepts-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = page.getByRole("dialog");
  const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: "/tmp/event-portal-concepts-mobile.png" });

  await page.getByLabel("Concept sự kiện").selectOption("custom");
  await page.getByLabel(/Mô tả bổ sung/).fill("   ");
  await applyButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Hãy mô tả concept tùy chỉnh");
  await expect(other.locator(".active-concept")).toContainText("Superhero");
  await page.getByLabel(/Mô tả bổ sung/).fill("Chiến binh tương lai, trang phục bạc xanh.");
  await applyButton(page).click();
  await expect(other.locator(".active-concept")).toContainText("Tùy chỉnh");
  expect(errors).toEqual([]);
});

test("Mọi concept gửi trang phục và tư thế phù hợp, tách phong cách 3D/chân thực và giữ prompt trong giới hạn API", async ({ page }) => {
  await page.goto("/create");
  const calls = await mockPortraits(page);
  const selections = await page.evaluate(async () => {
    const { generatePortrait } = await import("/src/activate/ai.ts");
    const { CONCEPTS } = await import("/src/activate/concepts.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const original = await (await fetch("/demo/portrait-2.png")).blob();
    const background = await campaignBackground();
    const results = [];
    for (const concept of Object.keys(CONCEPTS)) {
      const result = await generatePortrait(original, background, {
        concept,
        portraitStyle: concept === "astronaut" ? "photo" : "3d",
        conceptDescription: "Giáp trắng xanh, sang trọng. ".padEnd(400, '"'),
      });
      results.push(result.selection);
    }
    return results;
  });
  expect(calls).toHaveLength(5);
  for (const [index, selection] of selections.entries()) {
    const prompt = calls[index].get("prompt") as string;
    expect(prompt.length).toBeLessThanOrEqual(4000);
    expect(prompt).toContain("SAME person");
    expect(prompt).toContain("SOLID NEUTRAL GRAY #B8B8B8");
    expect(prompt).toContain("face fully visible");
    expect(prompt).toContain("Giáp trắng xanh");
    expect(selection.conceptVersion).toBe(10);
    expect(selection.pose).toBe("stronger");
    expect(selection.conceptDescription).toHaveLength(400);
    if (selection.concept !== "business") expect(selection.outfit).toBe(selection.concept);
  }
  expect(calls[1].get("prompt")).toContain("original superhero");
  expect(calls[1].get("prompt")).toContain("3D rendered portrait");
  expect(calls[2].get("prompt")).toContain("photorealistic");
  expect(calls[2].get("prompt")).toContain("spacesuit");
  expect(calls[3].get("prompt")).toContain("royal ceremonial");
});

test("Thiệp dùng nền concept, thiệp phát hành giữ nguyên khi đổi concept và tạo lại chỉ sửa bản nháp", async ({ page }) => {
  const calls = await mockPortraits(page);
  await page.goto("/create");
  await configButton(page).click();
  await page.getByLabel("Concept sự kiện").selectOption("superhero");
  await page.getByLabel("Nền thiệp chung").setInputFiles("public/demo/portrait-2.png");
  await expect(page.getByAltText("Nền thiệp chung", { exact: true })).toBeVisible();
  await applyButton(page).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByLabel("Họ và tên", { exact: true }).fill("Khách Superhero");
  await page.getByLabel("Ảnh chân dung", { exact: true }).setInputFiles("public/demo/portrait-2.png");
  await page.getByRole("button", { name: "Tạo thiệp mời", exact: true }).click();
  await expect(page).toHaveURL(/\/invitations\/[\w-]+$/);
  await expect(page.locator(".selection-note")).toContainText("Superhero");
  await page.getByRole("button", { name: "Duyệt và phát hành", exact: true }).click();
  await expect(page.getByRole("button", { name: "Tải thiệp", exact: true })).toBeVisible();
  async function snapshot() {
    return page.evaluate(async () => {
      const { listInvites } = await import("/src/activate/db.ts");
      const record = (await listInvites())[0];
      const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).join(",");
      return {
        issued: { concept: record.issued!.selection.concept, card: await hash(record.issued!.card), portrait: await hash(record.issued!.portrait), revision: record.issued!.revision },
        concept: record.selection!.concept,
        background: await hash(record.background),
        uploaded: await hash(await (await fetch("/demo/portrait-2.png")).blob()),
      };
    });
  }
  const before = await snapshot();
  expect(before.background).toBe(before.uploaded);
  await configButton(page).click();
  await page.getByLabel("Concept sự kiện").selectOption("astronaut");
  await page.getByLabel("Phong cách chân dung").selectOption("photo");
  await applyButton(page).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect((await snapshot()).issued).toEqual(before.issued);
  await expect(page.getByRole("button", { name: "Tải thiệp", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tạo lại", exact: true }).click();
  await expect(page.getByRole("button", { name: "Tạo lại", exact: true })).toBeEnabled();
  await expect(page.locator(".selection-note")).toContainText("Phi hành gia");
  const after = await snapshot();
  expect(after.issued).toEqual(before.issued);
  expect(after.concept).toBe("astronaut");
  expect(after.background).toBe(before.background);
  expect(calls).toHaveLength(2);
  expect(calls[1].get("prompt")).toContain("photorealistic");
  expect(calls[1].get("prompt")).toContain("spacesuit");
  await expect(page.getByRole("button", { name: "Duyệt và phát hành", exact: true })).toBeEnabled();
});
