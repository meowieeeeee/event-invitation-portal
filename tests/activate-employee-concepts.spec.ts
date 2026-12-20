import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures";

test("Nhân viên tự chọn concept/avatar/prompt, giữ lựa chọn sau reload và không ghi đè cấu hình chung hoặc thiệp đã chọn", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/join");
  await page.evaluate(async () => {
    const { importEmployees } = await import("/src/activate/employees/storage.ts");
    const { saveEventConfiguration } = await import("/src/activate/db.ts");
    const background = await (await fetch("/demo/portrait-2.png")).blob();
    await saveEventConfiguration({ concept: "business", portraitStyle: "3d", conceptDescription: "Trang phục công sở lịch lãm.", conceptBackgrounds: { superhero: background } });
    await importEmployees([{ row: 2, code: "A001", name: "Nhân viên chọn concept" }, { row: 3, code: "B001", name: "Nhân viên khác" }], "concepts.xlsx");
  });
  const portrait = await readFile("public/studio/sample-portrait.png");
  const calls: FormData[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/portrait/generate", async (route) => {
    const request = route.request();
    calls.push(await new Request("http://test.local", { method: "POST", headers: { "Content-Type": request.headers()["content-type"] }, body: request.postDataBuffer()! }).formData());
    if (calls.length === 1) await gate;
    await route.fulfill({ contentType: "image/png", body: portrait });
  });
  await page.getByLabel("Mã nhân viên", { exact: true }).fill("A001");
  await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  const options = page.locator(".employee-portrait-options");
  await expect(options.getByLabel("Concept sự kiện")).toHaveValue("business");
  await expect(options.getByLabel(/Mô tả bổ sung/)).toHaveValue("Trang phục công sở lịch lãm.");
  await page.getByLabel("Ảnh chân dung nhân viên", { exact: true }).setInputFiles("public/demo/portrait-2.png");
  await expect(page.getByAltText("Ảnh chân dung nhân viên", { exact: true })).toBeVisible();
  await options.getByLabel("Concept sự kiện").selectOption("custom");
  await options.getByLabel(/Mô tả bổ sung/).fill("   ");
  await page.getByRole("button", { name: "Tạo ảnh · Còn 5 lượt", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Hãy mô tả concept tùy chỉnh");
  expect(calls).toHaveLength(0);
  const emptyAttempts = await page.evaluate(async () => {
    const store = await import("/src/activate/employees/storage.ts");
    return (await store.getEmployeeSnapshot((await store.findEmployee("A001"))!.id)).attempts.length;
  });
  expect(emptyAttempts).toBe(0);
  await options.getByLabel("Concept sự kiện").selectOption("superhero");
  await options.getByLabel("Phong cách chân dung").selectOption("photo");
  await options.getByLabel("Pose", { exact: true }).selectOption("better");
  await options.getByLabel(/Mô tả bổ sung/).fill("Giáp trắng xanh, ánh sáng điện ảnh.");
  await expect(options.getByLabel(/Mô tả bổ sung/)).toHaveAttribute("maxlength", "400");
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path: "/tmp/event-portal-employee-options-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/tmp/event-portal-employee-options-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Tạo ảnh · Còn 5 lượt", exact: true }).click();
  await expect.poll(() => calls.length).toBe(1);
  await expect(options.getByLabel("Concept sự kiện")).toBeDisabled();
  await expect(options.getByLabel("Phong cách chân dung")).toBeDisabled();
  await expect(options.getByLabel("Pose", { exact: true })).toBeDisabled();
  await expect(options.getByLabel(/Mô tả bổ sung/)).toBeDisabled();
  release();
  await expect(page).toHaveURL(/\/employee\/result$/);
  await expect(page.locator(".employee-result-card")).toHaveCount(1);
  const prompt = calls[0].get("prompt") as string;
  expect(prompt).toContain("original superhero");
  expect(prompt).toContain("photorealistic");
  expect(prompt).toContain("Giáp trắng xanh, ánh sáng điện ảnh.");
  expect(prompt).not.toContain("Trang phục công sở lịch lãm.");
  await page.getByRole("button", { name: "Chọn ảnh 1", exact: true }).click();
  await page.getByRole("button", { name: "Tôi sẽ tham dự", exact: true }).click();
  await expect(page.getByRole("button", { name: "Đã xác nhận tham dự", exact: true })).toBeDisabled();
  async function snapshot() {
    return page.evaluate(async () => {
      const { findEmployee, getEmployeeInvitations } = await import("/src/activate/employees/storage.ts");
      const { getEventConfiguration } = await import("/src/activate/db.ts");
      const employee = (await findEmployee("A001"))!;
      const images = await getEmployeeInvitations(employee.id);
      const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).join(",");
      const settings = (await getEventConfiguration()).settings!;
      return {
        preferences: employee.preferences, generated: employee.generated, rsvp: employee.rsvp,
        selection: images.map((image) => image.selection),
        firstCard: images[0].issued ? await hash(images[0].issued.card) : "",
        background: await hash(images[0].background), expectedBackground: await hash(settings.conceptBackgrounds!.superhero!),
        global: { concept: settings.concept, style: settings.portraitStyle, description: settings.conceptDescription },
      };
    });
  }
  const before = await snapshot();
  expect(before.preferences).toEqual({ concept: "superhero", portraitStyle: "photo", pose: "better", conceptDescription: "Giáp trắng xanh, ánh sáng điện ảnh." });
  expect(before.background).toBe(before.expectedBackground);
  expect(before.selection[0]).toMatchObject({ concept: "superhero", style: "photo", pose: "better", conceptDescription: "Giáp trắng xanh, ánh sáng điện ảnh." });
  const poses = { stronger: "Stronger", faster: "Faster", better: "Better" };
  expect(Object.keys(poses)).toContain(before.selection[0].pose);
  await expect(page.locator(".employee-result-card").first()).toContainText(poses[before.selection[0].pose as keyof typeof poses]);
  await page.getByRole("link", { name: "Tạo ảnh", exact: true }).click();
  await page.reload();
  await expect(options.getByLabel("Concept sự kiện")).toHaveValue("superhero");
  await expect(options.getByLabel("Phong cách chân dung")).toHaveValue("photo");
  await expect(options.getByLabel("Pose", { exact: true })).toHaveValue("better");
  await expect(options.getByLabel(/Mô tả bổ sung/)).toHaveValue("Giáp trắng xanh, ánh sáng điện ảnh.");
  await options.getByLabel("Concept sự kiện").selectOption("custom");
  await options.getByLabel("Phong cách chân dung").selectOption("3d");
  await options.getByLabel("Pose", { exact: true }).selectOption("faster");
  await options.getByLabel(/Mô tả bổ sung/).fill("Phi hành gia hoạt hình, bộ đồ bạc, tư thế vui vẻ.");
  await page.getByRole("button", { name: "Tạo ảnh · Còn 4 lượt", exact: true }).click();
  await expect(page.locator(".employee-result-card")).toHaveCount(2);
  const after = await snapshot();
  expect(after.generated).toBe(2);
  expect(after.rsvp).toBe("yes");
  expect(after.firstCard).toBe(before.firstCard);
  expect(after.selection[0]).toEqual(before.selection[0]);
  expect(after.selection[1]).toMatchObject({ concept: "custom", style: "3d", pose: "faster", conceptDescription: "Phi hành gia hoạt hình, bộ đồ bạc, tư thế vui vẻ." });
  expect(after.global).toEqual({ concept: "business", style: "3d", description: "Trang phục công sở lịch lãm." });
  expect(calls[1].get("prompt")).toContain("3D rendered portrait");
  expect(calls[1].get("prompt")).toContain("Phi hành gia hoạt hình");
  const other = await context.newPage();
  await other.goto("/join");
  await other.getByLabel("Mã nhân viên", { exact: true }).fill("B001");
  await other.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  const otherOptions = other.locator(".employee-portrait-options");
  await expect(otherOptions.getByLabel("Concept sự kiện")).toHaveValue("business");
  await expect(otherOptions.getByLabel("Phong cách chân dung")).toHaveValue("3d");
  await expect(otherOptions.getByLabel(/Mô tả bổ sung/)).toHaveValue("Trang phục công sở lịch lãm.");
  expect(errors).toEqual([]);
});
