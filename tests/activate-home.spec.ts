import { test, expect } from "./fixtures";

test("Trang chủ chỉ có Quản trị viên và Nhân viên, hướng dẫn và điều hướng hoạt động từ desktop đến mobile", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Chọn màn hình để bắt đầu", exact: true })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Chọn màn hình" });
  await expect(nav.getByRole("link")).toHaveCount(2);
  for (const name of ["LED", "Kiosk", "Demo tất cả"]) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: `Xem hướng dẫn ${name}`, exact: true })).toHaveCount(0);
  }
  const screens = [
    ["Quản trị viên", "/admin"],
    ["Nhân viên", "/join"],
  ] as const;
  for (const [name, href] of screens) {
    const link = nav.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", href);
    const box = await link.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(128);
    await link.hover();
    const guide = page.getByRole("region", { name: `Hướng dẫn · ${name}`, exact: true });
    await expect(guide).toBeVisible();
    await expect(guide.getByRole("listitem")).toHaveCount(3);
    await expect(page).toHaveURL(/\/$/);
  }
  await page.getByRole("heading", { name: "Chọn màn hình để bắt đầu", exact: true }).hover();
  await expect(page.getByRole("heading", { name: "Hướng dẫn · Nhân viên", exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Quản trị viên", exact: true }).focus();
  await expect(page.getByRole("heading", { name: "Hướng dẫn · Quản trị viên", exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Quản trị viên", exact: true }).blur();
  await page.screenshot({ path: "/tmp/event-portal-home-desktop.png", fullPage: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [name] of screens) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.screenshot({ path: "/tmp/event-portal-home-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1100 });
  for (const [name, href] of screens) {
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator(".studio-sidebar")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Trang chủ Thiệp Studio", exact: true })).toHaveAttribute("href", "/");
    await expect(page.getByRole("banner").getByRole("link")).toHaveCount(1);
    await expect(page.getByRole("banner").getByRole("button")).toHaveCount(0);
    if (href === "/admin") await expect(page.getByLabel("Mã quản trị", { exact: true })).toBeVisible();
    if (href === "/join") await expect(page.getByLabel("Mã nhân viên", { exact: true })).toBeVisible();
    await page.goto("/");
  }
  expect(errors).toEqual([]);
});

test.describe("Hướng dẫn trên màn hình cảm ứng", () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 844 }, reducedMotion: "reduce" });

  test("Chạm xem hướng dẫn không điều hướng, nút lớn vẫn mở màn hình", async ({ page }) => {
    await page.goto("/");
    for (const name of ["Quản trị viên", "Nhân viên"]) {
      const preview = page.getByRole("button", { name: `Xem hướng dẫn ${name}`, exact: true });
      await preview.tap();
      await expect(preview).toHaveAttribute("aria-pressed", "true");
      const heading = page.getByRole("heading", { name: `Hướng dẫn · ${name}`, exact: true });
      await expect(heading).toBeInViewport();
      await expect(page).toHaveURL(/\/$/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: "/tmp/event-portal-home-touch.png", fullPage: true });
    await page.getByRole("navigation", { name: "Chọn màn hình" }).getByRole("link", { name: "Nhân viên", exact: true }).tap();
    await expect(page).toHaveURL(/\/join$/);
  });
});

test("Kiosk, admin đã đăng nhập và nhân viên chỉ có logo trong header; thao tác vẫn ở phần nội dung", async ({ page }) => {
  await page.goto("/kiosk");
  await expect(page.locator(".studio-sidebar")).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("link")).toHaveCount(1);
  await page.screenshot({ path: "/tmp/event-portal-kiosk-standalone-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "/tmp/event-portal-kiosk-standalone-mobile.png", fullPage: true });
  await page.goto("/admin");
  await page.getByLabel("Mã quản trị", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Danh sách nhân viên", exact: true })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link")).toHaveCount(1);
  await expect(page.getByRole("banner").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button", { name: "Đăng xuất", exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const { importEmployees, findEmployee } = await import("/src/activate/employees/storage.ts");
    const { loginEmployee } = await import("/src/activate/employees/session.ts");
    await importEmployees([{ row: 2, code: "HOME001", name: "Khách xem giao diện" }], "test.xlsx");
    loginEmployee((await findEmployee("HOME001"))!.id);
  });
  await page.goto("/employee/create");
  await expect(page.getByRole("heading", { name: "Xin chào, Khách xem giao diện", exact: true })).toBeVisible();
  await expect(page.locator(".studio-sidebar")).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("link")).toHaveCount(1);
  await expect(page.getByRole("banner").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button", { name: "Đổi mã nhân viên", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Trang chủ Thiệp Studio", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});
