import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { test, expect, type Page } from "./fixtures";

async function workbook(rows: (string | number)[][], headers = ["ma_nhan_vien", "ho_ten"]) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Nhan vien");
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await book.xlsx.writeBuffer());
}
async function login(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Mã quản trị", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Danh sách nhân viên", exact: true })).toBeVisible();
}
async function upload(page: Page, buffer: Buffer, filename = "nhan-vien.xlsx") {
  await page.getByLabel("Danh sách Excel").setInputFiles({ name: filename, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
}
async function importList(page: Page, rows: (string | number)[][]) {
  await upload(page, await workbook(rows));
  await page.getByRole("button", { name: /^Import \d+ nhân viên$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã import" })).toBeVisible();
}

test("Admin đăng nhập PIN, đọc Excel có mã 0 đầu, xem trước lỗi, tải mẫu và nhớ phiên đăng nhập", async ({ page }) => {
  await page.goto("/employee/result");
  await expect(page).toHaveURL(/\/join$/);
  await page.goto("/admin");
  await page.getByLabel("Mã quản trị").fill("111111");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Mã quản trị chưa đúng");
  await page.getByLabel("Mã quản trị").fill("123456");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByText("Danh sách đang trống", { exact: true })).toBeVisible();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Tải file mẫu .xlsx", exact: true }).click();
  const template = await downloading;
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile((await template.path())!);
  expect(book.worksheets[0].getCell("A3").text).toBe("000123");
  await upload(page, await workbook([["NV001", "Nguyễn Văn A"], ["000123", "Trần Thị B"], ["NV001", "Trùng"], ["BAD CODE", "Sai mã"], ["NV003", ""]], ["Mã nhân viên", "Họ và tên"]));
  const preview = page.getByRole("region", { name: "Xem trước danh sách import" });
  await expect(preview).toContainText("2 mới · 0 đã có · 3 dòng lỗi");
  await expect(preview).toContainText("Mã trùng trong file");
  await page.getByRole("button", { name: "Import 2 nhân viên", exact: true }).click();
  await expect(page.locator(".employee-directory-table tbody tr")).toHaveCount(2);
  await expect(page.locator('[data-employee-code="000123"]')).toContainText("Trần Thị B");
  await page.reload();
  await expect(page.locator(".employee-directory-table tbody tr")).toHaveCount(2);
  await expect(page.getByLabel("Mã quản trị")).toHaveCount(0);
  await page.getByRole("button", { name: "Đăng xuất", exact: true }).click();
  await page.reload();
  await expect(page.getByLabel("Mã quản trị")).toBeVisible();
});

test("Nhân viên tạo tối đa 5 ảnh thành công, lỗi không trừ lượt; admin đồng bộ, reimport giữ dữ liệu, chọn ảnh/RSVP/PNG/QR hoạt động", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  context.on("page", (tab) => tab.on("pageerror", (error) => errors.push(error.message)));
  await login(page);
  await importList(page, [["NV001", "Nguyễn Văn A"], ["000123", "Trần Thị B"]]);
  const employee = await context.newPage();
  let calls = 0;
  const portrait = await readFile("public/studio/sample-portrait.png");
  await employee.route("**/api/portrait/generate", async (route) => {
    calls++;
    if (calls === 1) await route.fulfill({ status: 502, json: { error: "AI đang bận. Hãy thử lại." } });
    else await route.fulfill({ contentType: "image/png", body: portrait });
  });
  await employee.goto("/join");
  await employee.getByLabel("Mã nhân viên", { exact: true }).fill("WRONG");
  await employee.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await expect(employee.getByRole("alert")).toContainText("Chưa tìm thấy mã");
  await employee.getByLabel("Mã nhân viên", { exact: true }).fill("nv001");
  await employee.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await expect(employee).toHaveURL(/\/employee\/create$/);
  await expect(employee.getByRole("heading", { name: "Xin chào, Nguyễn Văn A", exact: true })).toBeVisible();
  await expect(employee.getByLabel("Họ và tên", { exact: true })).toHaveCount(0);
  await employee.getByLabel("Ảnh chân dung nhân viên", { exact: true }).setInputFiles("public/demo/portrait-2.png");
  await expect(employee.getByAltText("Ảnh chân dung nhân viên", { exact: true })).toBeVisible();
  await employee.getByRole("button", { name: "Tạo ảnh · Còn 5 lượt", exact: true }).click();
  await expect(employee.getByRole("alert")).toContainText("AI đang bận");
  await expect(employee.locator(".employee-quota strong")).toHaveText("0/5");
  await expect(employee.getByRole("button", { name: "Tạo ảnh · Còn 5 lượt", exact: true })).toBeEnabled();
  for (let i = 1; i <= 5; i++) {
    if (i > 1) await employee.getByRole("link", { name: "Tạo ảnh", exact: true }).click();
    await employee.getByRole("button", { name: `Tạo ảnh · Còn ${6 - i} lượt`, exact: true }).click();
    await expect(employee).toHaveURL(/\/employee\/result$/);
    await expect(employee.locator(".employee-result-card")).toHaveCount(i);
    await expect(employee.locator(".employee-quota strong")).toHaveText(`${i}/5`);
  }
  expect(calls).toBe(6);
  await employee.getByRole("link", { name: "Tạo ảnh", exact: true }).click();
  await expect(employee.getByRole("button", { name: "Đã dùng đủ 5 lượt", exact: true })).toBeDisabled();
  await employee.getByRole("link", { name: /Ảnh & tham dự/ }).click();
  await expect(employee.getByRole("button", { name: "Tải thiệp PNG", exact: true })).toBeDisabled();
  await employee.getByRole("button", { name: "Chọn ảnh 2", exact: true }).click();
  await expect(employee.locator(".employee-result-card.is-selected")).toContainText("Ảnh 2");
  await employee.getByRole("button", { name: "Tôi sẽ tham dự", exact: true }).click();
  await expect(employee.getByRole("button", { name: "Đã xác nhận tham dự", exact: true })).toBeDisabled();
  const row = page.locator('[data-employee-code="NV001"]');
  await expect(row).toContainText("5/5");
  await expect(row.locator(".rsvp-badge")).toHaveText("Đã xác nhận");
  await expect(row.locator("td").nth(2)).toHaveText("0");
  await expect(row.locator("td").nth(3)).toHaveText("1");
  const downloadReady = employee.waitForEvent("download");
  await employee.getByRole("button", { name: "Tải thiệp PNG", exact: true }).click();
  const card = await downloadReady;
  expect(card.suggestedFilename()).toBe("thiep-NV001.png");
  const png = await readFile((await card.path())!);
  expect(Array.from(png.subarray(0, 4))).toEqual([137, 80, 78, 71]);
  const resolved = await employee.evaluate(async () => {
    const { findEmployee, getEmployeeInvitation } = await import("/src/activate/employees/storage.ts");
    const { resolveQR } = await import("/src/activate/led-bus.ts");
    const { qrPayload } = await import("/src/activate/render.ts");
    const participant = (await findEmployee("NV001"))!;
    const selected = (await getEmployeeInvitation(participant.selectedId!))!;
    const resolved = await resolveQR(qrPayload(selected.code));
    return { id: resolved.id, expected: selected.id, portrait: resolved.issued!.portrait.size };
  });
  expect(resolved.id).toBe(resolved.expected);
  expect(resolved.portrait).toBeGreaterThan(0);
  const exporting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Xuất báo cáo", exact: true }).click();
  const reportFile = await exporting;
  const report = new ExcelJS.Workbook();
  await report.xlsx.readFile((await reportFile.path())!);
  const cells = report.worksheets[0].getSheetValues().find((values) => Array.isArray(values) && values[1] === "NV001") as ExcelJS.CellValue[];
  expect(cells[3]).toBe(5);
  expect(cells[5]).toBe(1);
  expect(cells[6]).toBe("Đã xác nhận");
  await upload(page, await workbook([["NV001", "Tên mới không ghi đè"], ["NV002", "Nguyễn Ánh Dương"]]));
  await page.getByRole("button", { name: "Import 1 nhân viên", exact: true }).click();
  await expect(row).toContainText("Nguyễn Văn A");
  await expect(row).toContainText("5/5");
  await expect(row.locator(".rsvp-badge")).toHaveText("Đã xác nhận");
  await page.getByLabel("Tìm nhân viên").fill("anh duong");
  await expect(page.locator(".employee-directory-table tbody tr")).toHaveCount(1);
  await expect(page.locator(".employee-directory-table tbody")).toContainText("Nguyễn Ánh Dương");
  await page.getByLabel("Tìm nhân viên").fill("");
  await page.getByLabel("Lọc nhân viên").selectOption("yes");
  await expect(page.locator(".employee-directory-table tbody tr")).toHaveCount(1);
  await page.getByLabel("Lọc nhân viên").selectOption("all");
  await page.getByRole("button", { name: "Xem lịch sử Nguyễn Văn A", exact: true }).click();
  await expect(page.locator(".attempt-history li")).toHaveCount(6);
  await expect(page.locator(".admin-image-history img")).toHaveCount(5);
  await page.getByRole("button", { name: "Đóng lịch sử", exact: true }).click();
  for (const tab of [page, employee]) await tab.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "/tmp/event-portal-admin-desktop.png", fullPage: true });
  await employee.screenshot({ path: "/tmp/event-portal-employee-result-desktop.png", fullPage: true });
  for (const tab of [page, employee]) {
    await tab.setViewportSize({ width: 390, height: 844 });
    await tab.evaluate(() => window.scrollTo(0, 0));
    expect(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.screenshot({ path: "/tmp/event-portal-admin-mobile.png", fullPage: true });
  await employee.screenshot({ path: "/tmp/event-portal-employee-result-mobile.png", fullPage: true });
  await employee.reload();
  await expect(employee.locator(".employee-quota strong")).toHaveText("5/5");
  await expect(employee.locator(".employee-result-card.is-selected")).toContainText("Ảnh 2");
  await expect(employee.getByRole("button", { name: "Tải thiệp PNG", exact: true })).toBeEnabled();
  expect(errors).toEqual([]);
});

test("Transaction giới hạn lượt giữa nhiều tab, yêu cầu lặp không giữ thêm lượt và phiên gián đoạn được hoàn lại", async ({ page, context }) => {
  await page.goto("/join");
  const id = await page.evaluate(async () => {
    const store = await import("/src/activate/employees/storage.ts");
    await store.importEmployees([{ row: 2, code: "NV001", name: "Nhân viên đồng thời" }], "test.xlsx");
    return (await store.findEmployee("NV001"))!.id;
  });
  const other = await context.newPage();
  await other.goto("/join");
  const reserve = (tab: Page, request: string) => tab.evaluate(async ({ id, request }) => {
    try {
      const store = await import("/src/activate/employees/storage.ts");
      return await store.reserveGeneration(id, request);
    } catch { return null; }
  }, { id, request });
  const attempts = await Promise.all(Array.from({ length: 8 }, (_, index) => reserve(index % 2 ? other : page, `request-${index}`)));
  const accepted = attempts.filter((attempt) => !!attempt);
  expect(accepted).toHaveLength(5);
  const replay = await reserve(other, accepted[0]!.attempt.id);
  expect(replay?.reused).toBe(true);
  const state = await page.evaluate(async ({ id, first }) => {
    const store = await import("/src/activate/employees/storage.ts");
    const before = await store.getEmployeeSnapshot(id);
    await store.failGeneration(first, "AI lỗi");
    await store.failGeneration(first, "Không hoàn hai lần");
    const afterFailure = await store.getEmployeeSnapshot(id);
    await store.reserveGeneration(id, "replacement");
    await store.recoverExpiredGenerations(Date.now() + 6 * 60_000);
    const recovered = await store.getEmployeeSnapshot(id);
    return { before: before.employee, afterFailure: afterFailure.employee, recovered: recovered.employee };
  }, { id, first: accepted[0]!.attempt.id });
  expect(state.before!.pending).toBe(5);
  expect(state.afterFailure!.pending).toBe(4);
  expect(state.recovered!.pending).toBe(0);
  expect(state.recovered!.generated).toBe(0);
  expect((await reserve(other, "new-after-expiry"))?.reused).toBe(false);
});

test("Excel lỗi không đổi danh sách; mã số có định dạng 000000 giữ đủ số 0 đầu", async ({ page }) => {
  await login(page);
  await upload(page, Buffer.from("not excel"));
  await expect(page.getByRole("alert")).toContainText("Không đọc được file Excel");
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Nhan vien");
  sheet.addRow(["MSNV", "Tên"]);
  sheet.addRow([123, "Nhân viên có số 0"]);
  sheet.getCell("A2").numFmt = "000000";
  await upload(page, Buffer.from(await book.xlsx.writeBuffer()));
  await expect(page.getByRole("region", { name: "Xem trước danh sách import" })).toContainText("000123");
  await page.getByRole("button", { name: "Import 1 nhân viên", exact: true }).click();
  await expect(page.locator('[data-employee-code="000123"]')).toContainText("Nhân viên có số 0");
});

test("Hoàn tất cùng lượt chỉ tính một ảnh; nhân viên khác không chọn được ảnh và chuyển lựa chọn thu hồi QR cũ", async ({ page }) => {
  await page.goto("/join");
  const result = await page.evaluate(async () => {
    const store = await import("/src/activate/employees/storage.ts");
    const { withPortrait } = await import("/src/activate/render.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const { CAMPAIGN, MODELS } = await import("/src/activate/types.ts");
    await store.importEmployees([{ row: 2, code: "A", name: "Người A" }, { row: 3, code: "B", name: "Người B" }], "test.xlsx");
    const employee = (await store.findEmployee("A"))!;
    const other = (await store.findEmployee("B"))!;
    const portrait = await (await fetch("/studio/sample-portrait.png")).blob();
    const background = await campaignBackground();
    const make = async () => {
      const { attempt } = await store.reserveGeneration(employee.id);
      const now = Date.now();
      const invitation = await withPortrait({ id: attempt.invitationId, employeeId: employee.id, code: crypto.randomUUID(), eventId: CAMPAIGN.id, name: employee.name, agency: "", original: portrait, background, sourceVersion: 1, revision: 0, rsvp: "pending", createdAt: now, updatedAt: now }, { blob: portrait, demo: false, selection: { style: "3d", outfit: "suit", pose: "crossed", seed: 1, palette: ["#123456"], model: MODELS.klein4b } });
      await Promise.all([store.completeGeneration(attempt.id, invitation), store.completeGeneration(attempt.id, invitation)]);
      return invitation;
    };
    const first = await make();
    const one = await store.getEmployeeSnapshot(employee.id);
    let forbidden = false;
    try { await store.selectEmployeeInvitation(other.id, first.id); } catch { forbidden = true; }
    await store.selectEmployeeInvitation(employee.id, first.id);
    await store.respondEmployee(employee.id, "yes");
    const second = await make();
    await store.selectEmployeeInvitation(employee.id, second.id);
    return {
      one: one.employee!.generated,
      pending: one.employee!.pending,
      forbidden,
      other: await store.getEmployee(other.id),
      employee: await store.getEmployee(employee.id),
      oldIssued: !!(await store.getEmployeeInvitation(first.id))!.issued,
      newIssued: !!(await store.getEmployeeInvitation(second.id))!.issued,
    };
  });
  expect(result.one).toBe(1);
  expect(result.pending).toBe(0);
  expect(result.forbidden).toBe(true);
  expect(result.other!.selectedId).toBeUndefined();
  expect(result.employee!.generated).toBe(2);
  expect(result.employee!.rsvp).toBe("yes");
  expect(result.oldIssued).toBe(false);
  expect(result.newIssued).toBe(true);
});

test("Tab không có BroadcastChannel vẫn phục hồi đồng bộ và phiên nhân viên không đăng nhập admin", async ({ page, context }) => {
  await page.goto("/join");
  await page.evaluate(async () => {
    const store = await import("/src/activate/employees/storage.ts");
    await store.importEmployees([{ row: 2, code: "NV001", name: "Nhân viên đầu tiên" }], "first.xlsx");
  });
  const admin = await context.newPage();
  await admin.addInitScript(() => { (window as any).BroadcastChannel = undefined; });
  await login(admin);
  await expect(admin.locator(".employee-directory-table tbody tr")).toHaveCount(1);
  await page.evaluate(async () => {
    const store = await import("/src/activate/employees/storage.ts");
    await store.importEmployees([{ row: 2, code: "NV002", name: "Nhân viên mới" }], "second.xlsx");
  });
  await expect(admin.locator(".employee-directory-table tbody tr")).toHaveCount(2);
  await page.getByLabel("Mã nhân viên", { exact: true }).fill("NV001");
  await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await expect(page).toHaveURL(/\/employee\/create$/);
  await page.goto("/admin");
  await expect(page.getByLabel("Mã quản trị", { exact: true })).toBeVisible();
  await admin.getByRole("button", { name: "Đăng xuất", exact: true }).click();
  await page.goto("/employee/create");
  await expect(page.getByRole("heading", { name: "Xin chào, Nhân viên đầu tiên", exact: true })).toBeVisible();
});

test("Danh sách lớn có phân trang, tìm trên mọi trang và lối vào quản trị/nhân viên hiển thị ở 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/create");
  for (const name of ["Quản trị nhân viên", "Cổng nhân viên"]) {
    const link = page.getByRole("link", { name, exact: true });
    await expect(link.locator("svg").first()).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await login(page);
  await page.evaluate(async () => {
    const { importEmployees } = await import("/src/activate/employees/storage.ts");
    await importEmployees(Array.from({ length: 121 }, (_, index) => ({ row: index + 2, code: `NV${String(index + 1).padStart(3, "0")}`, name: `Nhân viên ${index + 1}` })), "large.xlsx");
  });
  await expect(page.locator(".employee-directory-table tbody tr")).toHaveCount(50);
  await expect(page.getByRole("navigation", { name: "Phân trang nhân viên" })).toContainText("Trang 1/3");
  await page.getByRole("button", { name: "Trang sau", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Phân trang nhân viên" })).toContainText("Trang 2/3");
  await page.getByRole("button", { name: "Trang sau", exact: true }).click();
  await expect(page.locator(".employee-directory-table tbody tr")).toHaveCount(21);
  await page.getByLabel("Tìm nhân viên").fill("NV001");
  await expect(page.locator(".employee-directory-table tbody tr")).toHaveCount(1);
  await expect(page.locator(".employee-directory-table tbody")).toContainText("Nhân viên 1");
  await expect(page.getByRole("navigation", { name: "Phân trang nhân viên" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Rời màn tạo khi AI đang chạy không bị điều hướng ngược; kết quả vẫn được lưu đúng nhân viên", async ({ page, context }) => {
  await login(page);
  await importList(page, [["NV001", "Nhân viên đang tạo"]]);
  const employee = await context.newPage();
  const portrait = await readFile("public/studio/sample-portrait.png");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await employee.route("**/api/portrait/generate", async (route) => {
    await gate;
    await route.fulfill({ contentType: "image/png", body: portrait });
  });
  await employee.goto("/join");
  await employee.getByLabel("Mã nhân viên", { exact: true }).fill("NV001");
  await employee.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await employee.getByLabel("Ảnh chân dung nhân viên", { exact: true }).setInputFiles("public/demo/portrait-2.png");
  await expect(employee.getByAltText("Ảnh chân dung nhân viên", { exact: true })).toBeVisible();
  await employee.getByRole("button", { name: "Tạo ảnh · Còn 5 lượt", exact: true }).click();
  await expect(employee.getByRole("button", { name: "Đang tạo ảnh…", exact: true })).toBeVisible();
  await employee.getByRole("link", { name: "Trang chủ Thiệp Studio", exact: true }).click();
  await expect(employee).toHaveURL(/\/$/);
  release();
  await expect(page.locator('[data-employee-code="NV001"]')).toContainText("1/5");
  await expect(employee).toHaveURL(/\/$/);
  await employee.getByRole("link", { name: "Nhân viên", exact: true }).click();
  await employee.getByLabel("Mã nhân viên", { exact: true }).fill("NV001");
  await employee.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await expect(employee.locator(".employee-result-card")).toHaveCount(1);
});
