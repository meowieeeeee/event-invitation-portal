import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "./fixtures";
import { SqliteStore } from "../server/sqlite-store";
import { createDataHandler } from "../server/data-handler";
import { PortalAuth } from "../server/portal-auth";
import { storeService } from "../server/store-service";
import { CAMPAIGN } from "../src/activate/types";

function create(secondPassword: string | undefined = "level-2") {
  const folder = mkdtempSync(join(tmpdir(), "portal-delete-")), db = new SqliteStore(":memory:", { imageDir: folder });
  const handle = createDataHandler(db, false, new PortalAuth({ username: "manulife", password: "Manulife1", secondPassword }));
  const call = (path: string, body: unknown, cookie = "") => handle(new Request(`http://test.local${path}`, { method: "POST", headers: { Cookie: cookie, Origin: "http://test.local", "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  const login = async (role: "admin" | "employee", username: string) => (await call(`/api/auth/${role}`, { username, password: role === "admin" ? "Manulife1" : username })).headers.get("set-cookie")!.split(";")[0]!;
  storeService(db, "employees/import", { rows: [{ code: "A1", name: "Người A", location: "dalat" }, { code: "B1", name: "Người B", location: "halong" }] });
  const [first, second] = storeService(db, "employees/dashboard").employees;
  const remove = (cookie: string, password: unknown, employeeId = first.id) => call("/api/data/employees/delete", { employeeId, password }, cookie);
  const files = () => readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).length;
  return { db, call, login, remove, first, second, files, close: () => { db.close(); rmSync(folder, { recursive: true, force: true }); } };
}
const addImage = (db: SqliteStore, employeeId: string, id: string, own: number, shared: { $asset: string }) => {
  const portrait = db.asset(new Uint8Array([own, 1, 2]), "image/png");
  db.put("invitations", { id, employeeId, eventId: CAMPAIGN.id, code: id, preview: portrait, portrait, background: shared });
  db.put("attempts", { id: `attempt-${id}`, employeeId, invitationId: id, status: "succeeded", createdAt: 1 });
  return portrait;
};

test("Xóa nhân viên cần đăng nhập admin và đúng mật khẩu cấp 2", async () => {
  const { db, login, remove, first, close } = create();
  try {
    expect((await remove("", "level-2")).status).toBe(401);
    expect((await remove(await login("employee", "A1"), "level-2")).status).toBe(403);
    const admin = await login("admin", "manulife");
    for (const password of [undefined, ""]) expect((await remove(admin, password)).status).toBe(400);
    expect((await remove(admin, "Manulife1")).status).toBe(403);
    expect(db.get("employees", first.id)).toBeTruthy();
    expect((await remove(admin, "level-2")).status).toBe(200);
    expect(db.get("employees", first.id)).toBeUndefined();
    expect((await remove(admin, "level-2")).status).toBe(404);
  } finally { close(); }
});
test("Xóa cả ảnh, lượt tạo và phiên đăng nhập; giữ người khác và ảnh dùng chung", async () => {
  const { db, call, login, remove, first, second, files, close } = create();
  try {
    const shared = db.asset(new Uint8Array([9, 9, 9]), "image/png");
    const mine = addImage(db, first.id, "card-a", 1, shared), other = addImage(db, second.id, "card-b", 2, shared);
    const mineFile = db.assetFile(mine.$asset)!.file, employee = await login("employee", "A1"), admin = await login("admin", "manulife");
    expect(files()).toBe(3);
    expect((await (await remove(admin, "level-2")).json()).value).toEqual({ id: first.id, code: "A1", name: "Người A", images: 1 });
    expect(existsSync(mineFile)).toBe(false); expect(files()).toBe(2);
    expect(db.assetInfo(mine.$asset)).toBeUndefined(); expect(db.assetFile(shared.$asset)).toBeTruthy(); expect(db.assetFile(other.$asset)).toBeTruthy();
    expect(db.get("invitations", "card-a")).toBeUndefined(); expect(db.get("attempts", "attempt-card-a")).toBeUndefined();
    expect(db.get("invitations", "card-b")).toBeTruthy(); expect(db.get("employees", second.id)).toBeTruthy();
    expect((await call("/api/data/employees/get", { id: first.id }, employee)).status).toBe(401);
    expect(storeService(db, "employees/import", { rows: [{ code: "A1", name: "Người A" }] }).inserted).toBe(1);
  } finally { close(); }
});
test("Sai mật khẩu cấp 2 nhiều lần thì khóa, đăng nhập lại không gỡ; chưa cấu hình thì từ chối", async () => {
  const locked = create(), missing = create("");
  try {
    let admin = await locked.login("admin", "manulife");
    for (let index = 0; index < 5; index++) expect((await locked.remove(admin, "sai")).status).toBe(403);
    admin = await locked.login("admin", "manulife");
    expect((await locked.remove(admin, "level-2")).status).toBe(429);
    const response = await missing.remove(await missing.login("admin", "manulife"), "bất kỳ");
    expect(response.status).toBe(503); expect((await response.json()).error).toContain("ADMIN_DELETE_PASSWORD");
    expect(missing.db.get("employees", missing.first.id)).toBeTruthy();
  } finally { locked.close(); missing.close(); }
});
test("Import cần mật khẩu cấp 2, dùng chung bộ đếm khóa với xóa; mật khẩu không bị lưu", async () => {
  const { db, call, login, remove, close } = create();
  try {
    const admin = await login("admin", "manulife"), rows = [{ code: "C1", name: "Người C" }];
    const send = (body: object, cookie = admin) => call("/api/data/employees/import", { rows, filename: "c.xlsx", ...body }, cookie);
    expect((await send({ password: "level-2" }, "")).status).toBe(401);
    expect((await send({ password: "level-2" }, await login("employee", "A1"))).status).toBe(403);
    expect((await send({})).status).toBe(400); expect((await send({ password: "Manulife1" })).status).toBe(403);
    expect(db.count("employees")).toBe(2);
    expect((await (await send({ password: "level-2" })).json()).value.inserted).toBe(1);
    expect(db.count("employees")).toBe(3); expect(JSON.stringify(db.all("imports"))).not.toContain("level-2");
    for (let index = 0; index < 5; index++) await send({ password: "sai" });
    expect((await remove(admin, "level-2")).status).toBe(429); expect((await send({ password: "level-2" })).status).toBe(429);
  } finally { close(); }
});
test("Dashboard: nút xóa đứng sau Xem chi tiết; import và xóa đều hỏi mật khẩu cấp 2", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByLabel("Tài khoản", { exact: true }).fill("manulife"); await page.getByLabel("Mật khẩu", { exact: true }).fill("Manulife1");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByRole("link", { name: "Quản lý dữ liệu", exact: true }).click();
  await page.getByLabel("Chọn file Excel", { exact: true }).setInputFiles("docs/templates/mau-nhan-vien.xlsx");
  // Import asks for the same second-level password; a wrong one keeps the preview open.
  const importButton = page.getByRole("button", { name: "Import 5 nhân viên", exact: true }), preview = page.getByRole("region", { name: "Xem trước danh sách" });
  await expect(importButton).toBeDisabled(); await preview.getByLabel("Mật khẩu cấp 2").fill("Manulife1"); await importButton.click();
  await expect(preview.getByRole("alert")).toContainText("chưa đúng"); await expect(preview.getByLabel("Mật khẩu cấp 2")).toBeFocused();
  await preview.getByLabel("Mật khẩu cấp 2").fill("test-level-2"); await importButton.click(); await expect(preview).toHaveCount(0);
  await page.getByRole("link", { name: "Quản lý thư mời", exact: true }).click();
  const rows = page.locator(".campaign-employee-table tbody tr"), target = rows.filter({ hasText: "ML005" });
  await expect(rows).toHaveCount(5); await expect(target.getByRole("button").last()).toHaveText("Xóa");
  await target.getByRole("button", { name: /^Xóa / }).click();
  const dialog = page.getByRole("dialog"), remove = dialog.getByRole("button", { name: "Xóa nhân viên", exact: true }), password = dialog.getByLabel("Mật khẩu cấp 2");
  await expect(password).toBeFocused(); await expect(remove).toBeDisabled();
  await password.fill("Manulife1"); await remove.click();
  await expect(dialog.getByRole("alert")).toContainText("chưa đúng"); await expect(rows).toHaveCount(5);
  await password.fill("test-level-2"); await password.press("Enter");
  await expect(dialog).toHaveCount(0); await expect(rows).toHaveCount(4); await expect(target).toHaveCount(0);
  await expect(page.getByText(/^Đã xóa .*\(ML005\)\.$/)).toBeVisible();
  await page.reload(); await expect(rows).toHaveCount(4);
});
test("Xóa toàn bộ: cần admin và mật khẩu cấp 2; xóa hồ sơ, ảnh, import, phiên khách; giữ cài đặt", async () => {
  const { db, call, login, first, second, files, close } = create();
  try {
    const clear = (cookie: string, password?: string) => call("/api/data/employees/clear", { password }, cookie);
    const kept = db.asset(new Uint8Array([7, 7]), "image/png"), shared = db.asset(new Uint8Array([9, 9, 9]), "image/png");
    addImage(db, first.id, "card-a", 1, shared); addImage(db, second.id, "card-b", 2, shared);
    db.put("settings", { revision: "r1", settings: { invitationBackground: kept } }, "event-config"); storeService(db, "settings/generation-limit", { limit: 4 });
    const guest = await login("employee", "A1"), admin = await login("admin", "manulife");
    expect((await clear("", "level-2")).status).toBe(401); expect((await clear(guest, "level-2")).status).toBe(403);
    expect((await clear(admin)).status).toBe(400); expect((await clear(admin, "Manulife1")).status).toBe(403);
    expect(db.count("employees")).toBe(2); expect(files()).toBe(4);
    const response = await clear(admin, "level-2");
    expect(response.status).toBe(200); expect((await response.json()).value).toEqual({ employees: 2, images: 2 });
    for (const store of ["employees", "attempts", "invitations", "imports"] as const) expect(db.count(store)).toBe(0);
    expect(files()).toBe(1); expect(db.assetFile(kept.$asset)).toBeTruthy(); expect(db.get("settings", "event-config")).toBeTruthy();
    expect((await call("/api/data/employees/get", { id: first.id }, guest)).status).toBe(401);
    const dashboard = await call("/api/data/employees/dashboard", {}, admin); expect(dashboard.status).toBe(200);
    expect((await dashboard.json()).value).toMatchObject({ employees: [], imports: [], generationLimit: 4 });
    expect(storeService(db, "employees/import", { rows: [{ code: "A1", name: "Người A" }] }).inserted).toBe(1);
  } finally { close(); }
});
test("Dashboard: nút xóa toàn bộ dữ liệu hỏi mật khẩu cấp 2, sau đó import lại được", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByLabel("Tài khoản", { exact: true }).fill("manulife"); await page.getByLabel("Mật khẩu", { exact: true }).fill("Manulife1");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByRole("link", { name: "Quản lý dữ liệu", exact: true }).click();
  const open = page.getByRole("button", { name: "Xóa toàn bộ dữ liệu", exact: true }), dialog = page.getByRole("dialog");
  await expect(open).toBeDisabled();
  const importSample = async () => {
    await page.getByLabel("Chọn file Excel", { exact: true }).setInputFiles("docs/templates/mau-nhan-vien.xlsx");
    await page.getByLabel("Mật khẩu cấp 2", { exact: true }).fill("test-level-2"); await page.getByRole("button", { name: "Import 5 nhân viên", exact: true }).click(); await expect(page.getByText(/^Đã import 5 nhân viên/)).toBeVisible();
  };
  await importSample(); await open.click();
  const password = dialog.getByLabel("Mật khẩu cấp 2"), confirm = dialog.getByRole("button", { name: "Xóa toàn bộ", exact: true });
  await expect(dialog).toContainText("5 nhân viên"); await expect(password).toBeFocused(); await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click(); await expect(dialog).toHaveCount(0);
  await open.click(); await password.fill("Manulife1"); await confirm.click();
  await expect(dialog.getByRole("alert")).toContainText("chưa đúng");
  await password.fill("test-level-2"); await confirm.click();
  await expect(dialog).toHaveCount(0); await expect(page.getByText("Đã xóa toàn bộ dữ liệu: 5 nhân viên và 0 ảnh.", { exact: true })).toBeVisible();
  await page.reload(); await expect(open).toBeDisabled();
  await page.getByRole("link", { name: "Quản lý thư mời", exact: true }).click(); await expect(page.getByRole("heading", { name: "Danh sách đang trống" })).toBeVisible();
  await page.getByRole("link", { name: "Quản lý dữ liệu", exact: true }).click();
  await importSample();
});
