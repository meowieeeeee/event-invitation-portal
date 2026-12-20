import { mkdir } from "node:fs/promises";
import { test, expect, type Page } from "./fixtures";

const captures = "/tmp/event-portal-ui-review";
async function capture(page: Page, name: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images).filter(image => image.src).map(image => image.decode()));
    // Let Chrome repaint after a viewport resize before its full-page capture.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(page.locator("header")).toHaveCount(1);
  await expect(page.locator(".studio-sidebar")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${captures}/${name}.png`, fullPage: true, animations: "disabled" });
}

test("Giao diện trắng xanh: trang chủ, quản trị, tạo ảnh và chọn thiệp trên desktop/mobile", async ({ page }) => {
  await mkdir(captures, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1487, height: 1058 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Chọn màn hình để bắt đầu" })).toBeVisible();
  await capture(page, "home-desktop");
  await page.getByRole("link", { name: "Nhân viên", exact: true }).hover();
  await expect(page.locator("#quick-guide-title")).toHaveText("Hướng dẫn · Nhân viên");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "home-mobile");
  await page.setViewportSize({ width: 320, height: 750 });
  await capture(page, "home-320");

  await page.goto("/admin");
  await capture(page, "admin-login-mobile");
  await page.getByLabel("Mã quản trị", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  const employeeId = await page.evaluate(async () => {
    const store = await import("/src/activate/employees/storage.ts");
    await store.importEmployees([
      { row: 2, code: "NV001", name: "Nguyễn Minh An" },
      { row: 3, code: "NV002", name: "Trần Quang Huy" },
      { row: 4, code: "NV003", name: "Lê Thị Bảo Ngọc" },
      { row: 5, code: "NV004", name: "Phạm Đức Long" },
      { row: 6, code: "NV005", name: "Võ Thị Mai Phương" },
    ], "nhan-vien-su-kien.xlsx");
    return (await store.findEmployee("NV001"))!.id;
  });
  await expect(page.locator(".employee-directory-table tbody tr")).toHaveCount(5);
  await page.setViewportSize({ width: 1487, height: 1058 });
  await capture(page, "admin-desktop");
  await page.getByRole("button", { name: "Cấu hình", exact: true }).click();
  await capture(page, "configuration-desktop");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "admin-mobile");
  await page.setViewportSize({ width: 320, height: 750 });
  await capture(page, "admin-320");
  await page.getByRole("button", { name: "Cấu hình", exact: true }).click();
  const config = page.getByRole("dialog");
  await expect(config).toBeVisible();
  expect(await config.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await capture(page, "configuration-mobile");
  await config.getByRole("button", { name: "Áp dụng cấu hình", exact: true }).click();
  await expect(config).toHaveCount(0);

  await page.goto("/join");
  await capture(page, "join-mobile");
  await page.getByLabel("Mã nhân viên", { exact: true }).fill("NV001");
  await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await expect(page).toHaveURL(/employee\/create$/);
  // Check painted foreground/background contrast, including the active tab.
  const contrast = await page.locator('.employee-tabs a[aria-current="page"]').evaluate(element => {
    const style = getComputedStyle(element);
    const luminance = (color: string) => {
      const rgb = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    };
    const values = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => a - b);
    return (values[1] + 0.05) / (values[0] + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await page.setViewportSize({ width: 1469, height: 1071 });
  await expect(page.getByRole("combobox", { name: "Concept sự kiện", exact: true })).toBeEnabled();
  await capture(page, "employee-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "employee-mobile");
  await page.setViewportSize({ width: 320, height: 750 });
  await capture(page, "employee-320");

  await page.evaluate(async employeeId => {
    const store = await import("/src/activate/employees/storage.ts");
    const { withPortrait } = await import("/src/activate/render.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const { CAMPAIGN, MODELS } = await import("/src/activate/types.ts");
    const portrait = await (await fetch("/studio/sample-portrait.png")).blob();
    for (const [index, pose] of (["stronger", "better", "faster"] as const).entries()) {
      const { attempt } = await store.reserveGeneration(employeeId, `ui-${index}`), now = Date.now();
      const record = await withPortrait({ id: attempt.invitationId, employeeId, eventId: CAMPAIGN.id, code: `ui-card-${index}`, name: "Nguyễn Minh An", agency: "", original: portrait, background: await campaignBackground(), sourceVersion: 1, revision: 0, rsvp: "pending", createdAt: now, updatedAt: now },
        { blob: portrait, demo: false, selection: { style: "3d", concept: "business", outfit: "suit", pose, seed: index, palette: ["#123456"], model: MODELS.klein4b } });
      await store.completeGeneration(attempt.id, record);
    }
  }, employeeId);
  await page.getByRole("link", { name: /Ảnh & tham dự/ }).click();
  await expect(page.locator(".employee-result-card")).toHaveCount(3);
  await page.getByRole("button", { name: "Chọn ảnh 2", exact: true }).click();
  await expect(page.locator(".employee-result-card.is-selected")).toHaveCount(1);
  await page.reload();
  await page.setViewportSize({ width: 1469, height: 1071 });
  await expect(page.locator(".employee-result-card.is-selected")).toBeVisible();
  await capture(page, "results-desktop");
  const trigger = page.getByRole("button", { name: /^Xem ảnh lớn:/ }).nth(1);
  await trigger.click();
  await expect(page.getByRole("button", { name: "Đóng ảnh", exact: true })).toBeFocused();
  await capture(page, "image-fullscreen");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, "results-mobile");
  await page.setViewportSize({ width: 320, height: 750 });
  await capture(page, "results-320");
  expect(errors).toEqual([]);
});
