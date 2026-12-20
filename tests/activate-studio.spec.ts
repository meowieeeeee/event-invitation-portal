import { test, expect } from "./fixtures";

test("Thư viện: tìm tên không dấu, kết hợp trạng thái và xóa bộ lọc", async ({
  page,
}) => {
  await page.goto("/invitations");
  await page.evaluate(async () => {
    const { saveInvite } = await import("/src/activate/db.ts");
    const { withPortrait, publishReady } =
      await import("/src/activate/render.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const { CAMPAIGN, MODELS } = await import("/src/activate/types.ts");
    const photo = await (await fetch("/demo/portrait-2.png")).blob();
    const background = await campaignBackground();
    for (const [name, agency, issued] of [
      ["Nguyễn Ánh Dương", "FPT", true],
      ["Trần Đại Minh", "NAB", false],
    ] as const) {
      const record = await withPortrait(
        {
          id: crypto.randomUUID(),
          code: crypto.randomUUID(),
          eventId: CAMPAIGN.id,
          name,
          agency,
          original: photo,
          background,
          command: "",
          sourceVersion: 1,
          revision: 0,
          rsvp: "pending",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
        {
          blob: photo,
          demo: true,
          selection: {
            style: "3d",
            model: MODELS.klein4b,
            outfit: "blazer",
            pose: "crossed",
            seed: 17,
            palette: ["#17624b"],
          },
        },
      );
      await saveInvite(issued ? publishReady(record) : record);
    }
  });
  await page.reload();
  const rows = page.locator(".invite-list li");
  await expect(rows).toHaveCount(2);
  const search = page.getByRole("searchbox", {
    name: "Tìm thiệp theo tên hoặc công ty",
  });
  await search.fill("nguyen anh duong");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Nguyễn Ánh Dương");
  await page.getByLabel("Lọc trạng thái thiệp").selectOption("draft");
  await expect(page.getByText("Không tìm thấy thiệp phù hợp.")).toBeVisible();
  await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
  await expect(rows).toHaveCount(2);
  await expect(search).toHaveValue("");
  await search.fill("nab");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Trần Đại Minh");
  await page.getByLabel("Lọc trạng thái thiệp").selectOption("issued");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
  await page.getByLabel("Lọc trạng thái thiệp").selectOption("issued");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Nguyễn Ánh Dương");
});

test("Điều hướng mobile: thao tác được các màn hình và cấu hình, không tràn ngang", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/create");
  const nav = page.getByRole("navigation", { name: "Điều hướng" });
  await expect(
    nav.getByRole("link", { name: "Tạo thiệp", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  for (const [label, url] of [
    ["Thiệp của tôi", /\/invitations$/],
    ["Kiosk", /\/kiosk/],
    ["Tạo thiệp", /\/create$/],
  ] as const) {
    await nav.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(
      nav.getByRole("link", { name: label, exact: true }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page
    .getByRole("button", { name: "Cấu hình demo", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(
    page.getByLabel("Cloudflare Account ID", { exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByLabel("Cloudflare API token", { exact: true }),
  ).toHaveValue("*****");
  await expect(
    page.getByLabel("Cloudflare API token", { exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText("Kiosk, LED và xử lý lô", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Áp dụng cấu hình", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(
    page.getByText("Chân dung demo · Chưa dùng AI", { exact: true }),
  ).toHaveCount(0);
});

test("Tạo tập thể đã gỡ; cấu hình hiển thị tài khoản cố định và không lộ token", async ({
  page,
  request,
}) => {
  const status = await request.get("/api/portrait/status");
  expect(status.ok()).toBe(true);
  const publicConfig = await status.json();
  expect(typeof publicConfig.account).toBe("string");
  expect(publicConfig).not.toHaveProperty("token");
  if (publicConfig.configured) {
    // Invalid browser credentials cannot override the fixed server account.
    // JSON is rejected before any Cloudflare request, so this spends no credits.
    const overridden = await request.post("/api/portrait/generate", {
      headers: {
        "X-CF-Account-ID": "invalid-client-account",
        Authorization: "Bearer invalid-client-token",
      },
      data: {},
    });
    expect(overridden.status()).toBe(415);
  }
  await page.goto("/batch");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Demo tất cả", exact: true })).toHaveCount(0);
  await page.goto("/create");
  await expect(page).toHaveURL(/\/create$/);
  await expect(page.getByRole("link", { name: /Tạo.*tập thể/ })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Cấu hình demo", exact: true })
    .click();
  if (publicConfig.account)
    await expect(
      page.getByLabel("Cloudflare Account ID", { exact: true }),
    ).toHaveValue(publicConfig.account);
  await expect(
    page.getByLabel("Cloudflare API token", { exact: true }),
  ).toHaveValue("*****");
  await expect(
    page.getByLabel("Cloudflare API token", { exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("radio")).toHaveCount(0);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Concept sự kiện")).toHaveValue("business");
  await expect(dialog.getByLabel("Nền thiệp chung")).toBeEnabled();
  await page.getByLabel("Phong cách chân dung").selectOption("photo");
  await page
    .getByRole("button", { name: "Áp dụng cấu hình", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Cấu hình demo", exact: true })
    .click();
  await expect(page.getByLabel("Phong cách chân dung")).toHaveValue("photo");
  await page
    .getByRole("button", { name: "Đóng cấu hình", exact: true })
    .click();
  await page.reload();
  await page
    .getByRole("button", { name: "Cấu hình demo", exact: true })
    .click();
  await expect(page.getByLabel("Phong cách chân dung")).toHaveValue("photo");
  await expect(
    page.getByLabel("Cloudflare API token", { exact: true }),
  ).toHaveValue("*****");
});
