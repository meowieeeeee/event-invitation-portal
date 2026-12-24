import { expect, test, type Page } from "@playwright/test";
import { createDataHandler } from "../server/data-handler";
import { PortalAuth } from "../server/portal-auth";
import { readAttemptLog } from "../server/attempt-log";
import { SqliteStore } from "../server/sqlite-store";
import { storeService } from "../server/store-service";
import { AttemptLogSchema, AttemptQuerySchema } from "../src/campaign/attempt-log";

const query = (patch: Record<string, unknown> = {}) => AttemptQuerySchema.parse(patch);
function seed() {
  const db = new SqliteStore(":memory:");
  storeService(db, "employees/import", { rows: [{ code: "A1", name: "Đỗ Thị Ánh" }, { code: "B2", name: "Trần Văn Bình" }], filename: "a.xlsx" });
  const [a, b] = ["A1", "B2"].map(code => db.all("employees", "AND code=?", [code])[0]!);
  const reserve = (person: { id: string }, id: string) => storeService(db, "attempts/reserve", { employeeId: person.id, requestId: id, registration: { location: "dalat" } });
  reserve(a, "a-failed"); storeService(db, "attempts/fail", { id: "a-failed", error: "Không kết nối được", stage: "portrait", detail: "ECONNREFUSED" });
  reserve(a, "a-running"); reserve(b, "b-old"); storeService(db, "attempts/fail", { id: "b-old", error: "Lỗi cũ", stage: "<script>" });
  return db;
}
test("Danh sách lượt tạo: ai, bước nào, lỗi gì; lọc, tìm không dấu và đếm đúng", () => {
  const db = seed();
  try {
    const log = AttemptLogSchema.parse(JSON.parse(JSON.stringify(readAttemptLog(db, query(), id => id === "a-running" ? "cutout" : undefined))));
    expect(log.counts).toEqual({ all: 3, running: 1, failed: 2, succeeded: 0 });
    const row = (id: string) => log.rows.find(row => row.id === id)!;
    expect(row("a-running")).toMatchObject({ name: "Đỗ Thị Ánh", code: "A1", status: "running", stage: "cutout" });
    expect(row("a-failed")).toMatchObject({ status: "failed", stage: "portrait", error: "Không kết nối được", detail: "ECONNREFUSED" });
    expect(row("b-old").stage).toBeUndefined(); // Only known steps are stored.
    const none = () => undefined;
    expect(readAttemptLog(db, query({ status: "failed" }), none).rows.map(row => row.id).sort()).toEqual(["a-failed", "b-old"]);
    expect(readAttemptLog(db, query({ q: "do thi anh" }), none).counts.all).toBe(2); expect(readAttemptLog(db, query({ q: "b2", status: "running" }), none).rows).toEqual([]);
    expect(readAttemptLog(db, query({ page: 99 }), none)).toMatchObject({ page: 0, pages: 1 }); expect(query({ status: "x", page: "-1" })).toEqual({ status: "all", q: "", page: 0 });
    // A lease nobody renewed is over: it must not look as if it were still running.
    db.put("attempts", { ...db.get("attempts", "a-running"), expiresAt: 1 });
    expect(readAttemptLog(db, query(), none).counts).toMatchObject({ running: 0, failed: 3 });
  } finally { db.close(); }
});
test("Chỉ quản trị đọc được danh sách lượt tạo", async () => {
  const db = seed(), auth = new PortalAuth({ username: "admin", password: "secret" }), handle = createDataHandler(db, false, auth);
  const call = (path: string, body?: unknown, cookie = "") => handle(new Request(`http://t.local${path}`, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", cookie }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  const login = async (role: string, username: string, password: string) => (await call(`/api/auth/${role}`, { username, password })).headers.get("set-cookie")!.split(";")[0]!;
  try {
    expect((await call("/api/admin/attempts")).status).toBe(401);
    expect((await call("/api/admin/attempts", undefined, await login("employee", "A1", "A1"))).status).toBe(401);
    const admin = await login("admin", "admin", "secret"), response = await call("/api/admin/attempts?status=failed", undefined, admin);
    expect(response.status).toBe(200); expect(AttemptLogSchema.parse(await response.json()).rows).toHaveLength(2);
    expect((await call("/api/admin/attempts", {}, admin)).status).toBe(405);
  } finally { db.close(); }
});
async function signIn(page: Page, path: string) {
  await page.goto(path); await page.getByLabel("Tài khoản", { exact: true }).fill("manulife"); await page.getByLabel("Mật khẩu", { exact: true }).fill("Manulife1");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}
test("Hai mục quản lý ở thanh bên: mở thẳng bằng link, chuyển qua lại, tìm lượt lỗi", async ({ page }) => {
  await page.route("**/api/admin/attempts?*", route => {
    const failed = new URL(route.request().url()).searchParams.get("status") === "failed";
    const rows = [{ id: "1", name: "Nguyễn Văn A", code: "A1", status: "failed", stage: "portrait", error: "Không kết nối được BFL.", detail: "ECONNREFUSED", createdAt: 1, durationMs: 12_000 }, { id: "2", name: "Trần Thị B", code: "B2", status: "running", stage: "cutout", createdAt: 2, durationMs: 9_000 }];
    return route.fulfill({ json: { rows: failed ? rows.slice(0, 1) : rows, page: 0, pages: 1, counts: { all: 2, running: 1, failed: 1, succeeded: 0 }, at: 3 } });
  });
  await signIn(page, "/dashboard/hang-cho");
  await expect(page.getByRole("heading", { name: "Quản lý hàng chờ", exact: true })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Quản trị" }), table = page.getByRole("table");
  await expect(nav.getByRole("link", { name: "Quản lý hàng chờ" })).toHaveAttribute("aria-current", "page"); await expect(page.locator(".dashboard-queue-step")).toHaveCount(5);
  await expect(table.locator("tbody tr")).toHaveCount(2); await expect(table).toContainText("Ở bước AI vẽ chân dung"); await expect(table).toContainText("ECONNREFUSED");
  await page.getByRole("button", { name: /^Lỗi/ }).click(); await expect(table.locator("tbody tr")).toHaveCount(1);
  await nav.getByRole("link", { name: "Quản lý thư mời" }).click();
  await expect(page.getByRole("heading", { name: "Quản lý thư mời", exact: true })).toBeVisible(); await expect(page.locator(".dashboard-queue-step")).toHaveCount(0);
  await page.goBack(); await expect(page).toHaveURL(/\/dashboard\/hang-cho$/);
  for (const width of [1440, 1024, 768, 390, 320]) { await page.setViewportSize({ width, height: 844 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width)).toBe(true); }
  await page.getByRole("button", { name: "Đăng xuất", exact: true }).click(); await expect(page.getByRole("heading", { name: "Quản trị sự kiện" })).toBeVisible();
});
