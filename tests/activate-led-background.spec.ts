import { test, expect } from "./fixtures";
import { seedLedInvites, displayLedInvite, waitForLedAck } from "./helpers/led-fixtures";

test("Cấu hình nền đồng bộ ảnh/video giữa hai LED, giữ sau reload và khôi phục nền mà không thay avatar", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  context.on("page", (tab) => tab.on("pageerror", (error) => errors.push(error.message)));
  const [id] = await seedLedInvites(page, 1);
  await page.goto("/led");
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  await expect(page.getByRole("link", { name: "Mở tab trình chiếu" })).toHaveCount(0);
  const led = await context.newPage();
  await led.goto("/led");
  await waitForLedAck(page, await displayLedInvite(page, id));
  const portrait = led.locator(".led-portrait img");
  await expect(portrait).toBeVisible();
  await portrait.evaluate((element) => { (window as any).__portrait = element; });
  const input = page.getByLabel("Ảnh hoặc video nền LED");
  await input.setInputFiles("public/demo/Gemini_Generated_Image_t6y331t6y331t6y3.png");
  await expect(page.getByAltText("Xem trước ảnh nền LED")).toBeVisible();
  await expect(led.locator(".led-background-video")).toHaveAttribute("src", /Motion_video_for_banner/);
  await expect(page.locator(".led-background-image")).toHaveCount(0);
  await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
  for (const tab of [page, led]) {
    const image = tab.locator(".led-background-image");
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(tab.locator(".led-background-video")).toHaveCount(0);
  }
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  await led.reload();
  await expect(led.locator(".led-background-image")).toBeVisible();
  await expect(portrait).toBeVisible();
  await portrait.evaluate((element) => { (window as any).__portrait = element; });
  const motion = led.locator(".led-portrait-motion");
  await expect(motion).toHaveCSS("opacity", "1");
  await motion.evaluate((element) => {
    (window as any).__portraitHidden = false;
    new MutationObserver(() => {
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || Number(style.opacity) < 1)
        (window as any).__portraitHidden = true;
    }).observe(element, { attributes: true, attributeFilter: ["style"] });
  });
  await input.setInputFiles("tests/fixtures/led-background-30s.mp4");
  await expect(page.getByLabel("Xem trước video nền")).toBeVisible();
  await expect(led.locator(".led-background-image")).toBeVisible();
  await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
  for (const tab of [page, led]) {
    const video = tab.locator(".led-background-video");
    await expect(video).toHaveClass(/is-custom.*is-playing/);
    await expect(video).toHaveJSProperty("loop", true);
    await expect(video).toHaveJSProperty("paused", false);
    await expect(video).toHaveCSS("top", "0px");
    await expect(video).toHaveCSS("object-fit", "cover");
    await expect(tab.locator(".led-background-image")).toHaveCount(0);
  }
  expect(await portrait.evaluate((element) => element === (window as any).__portrait)).toBe(true);
  expect(await led.evaluate(() => (window as any).__portraitHidden)).toBe(false);
  const late = await context.newPage();
  await late.goto("/led");
  await expect(late.locator(".led-background-video")).toHaveClass(/is-custom.*is-playing/);
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  await page.screenshot({ path: "/tmp/event-portal-led-config-desktop.png" });
  await led.screenshot({ path: "/tmp/event-portal-led-background-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = page.getByRole("dialog", { name: "Nền màn hình LED" });
  const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: "/tmp/event-portal-led-config-mobile.png" });
  await page.getByRole("button", { name: "Khôi phục nền mặc định" }).click();
  for (const tab of [page, led, late]) {
    await expect(tab.locator(".led-background-video")).toHaveAttribute("src", /Motion_video_for_banner/);
    await expect(tab.locator(".led-background-video")).toHaveClass(/is-playing/);
  }
  expect(await portrait.evaluate((element) => element === (window as any).__portrait)).toBe(true);
  expect(await led.evaluate(() => (window as any).__portraitHidden)).toBe(false);
  await page.reload();
  await expect(page.locator(".led-background-video")).toHaveAttribute("src", /Motion_video_for_banner/);
  expect(errors).toEqual([]);
});

test("Tệp lỗi bị từ chối và không thay nền đang dùng", async ({ page }) => {
  await page.goto("/led");
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  const input = page.getByLabel("Ảnh hoặc video nền LED");
  await input.setInputFiles("public/demo/Gemini_Generated_Image_t6y331t6y331t6y3.png");
  await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
  await expect(page.locator(".led-background-image")).toBeVisible();
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  const before = await page.locator(".led-background-image").getAttribute("src");
  for (const [name, mimeType, message] of [
    ["bad.png", "image/png", "Tệp bị lỗi"],
    ["bad.mp4", "video/mp4", "Tệp bị lỗi"],
    ["bad.txt", "text/plain", "Hãy chọn ảnh"],
  ]) {
    await input.setInputFiles({ name, mimeType, buffer: Buffer.from("invalid media") });
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(page.locator(".led-background-image")).toHaveAttribute("src", before!);
    await expect(input).toBeEnabled();
  }
  await page.getByRole("button", { name: "Đóng cấu hình nền" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  await input.setInputFiles("tests/fixtures/led-background-30s.mp4");
  await expect(page.getByLabel("Xem trước video nền")).toBeVisible();
  await expect(page.getByRole("button", { name: "Áp dụng", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Đóng cấu hình nền" }).click();
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  await expect(page.getByAltText("Xem trước ảnh nền LED")).toBeVisible();
  await expect(page.getByLabel("Xem trước video nền")).toHaveCount(0);
  await expect(page.locator(".led-background-image")).toHaveAttribute("src", before!);
});

test("Tab LED tự phục hồi đồng bộ khi không có BroadcastChannel", async ({ page, context }) => {
  await page.goto("/led");
  const led = await context.newPage();
  await led.addInitScript(() => { (window as any).BroadcastChannel = undefined; });
  await led.goto("/led");
  await expect(led.locator(".led-background-video")).toHaveClass(/is-playing/);
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  await page.getByLabel("Ảnh hoặc video nền LED").setInputFiles("public/demo/Gemini_Generated_Image_t6y331t6y331t6y3.png");
  await page.getByRole("button", { name: "Áp dụng", exact: true }).click();
  await expect(led.locator(".led-background-image")).toBeVisible();
  await page.getByRole("button", { name: "Cấu hình nền", exact: true }).click();
  await page.getByRole("button", { name: "Khôi phục nền mặc định" }).click();
  await expect(led.locator(".led-background-video")).toHaveClass(/is-playing/);
});
