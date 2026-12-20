import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, expect } from "./fixtures";
import { SqliteStore } from "../server/sqlite-store";
import { storeService } from "../server/store-service";
import { CAMPAIGN } from "../src/activate/types";
import { createDataHandler } from "../server/data-handler";
import { readFile } from "node:fs/promises";

test("Nhân viên tạo ảnh qua mạng LAN khi trình duyệt thiếu UUID và SubtleCrypto", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, "randomUUID", { value: undefined });
    Object.defineProperty(crypto, "subtle", { value: undefined });
    Object.defineProperty(navigator, "locks", { value: undefined });
  });
  await page.route("**/api/portrait/generate", async route => route.fulfill({ contentType: "image/png", body: await readFile("public/studio/sample-portrait.png") }));
  await page.goto("/join");
  await page.evaluate(async () => {
    const { importEmployees } = await import("/src/activate/employees/storage.ts");
    await importEmployees([{ row: 2, code: "LAN001", name: "Nhân viên mạng nội bộ" }], "lan.xlsx");
  });
  await page.getByLabel("Mã nhân viên", { exact: true }).fill("LAN001");
  await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await page.getByLabel("Ảnh chân dung nhân viên", { exact: true }).setInputFiles("public/demo/portrait-2.png");
  await page.getByRole("button", { name: "Tạo ảnh · Còn 5 lượt", exact: true }).click();
  await expect(page).toHaveURL(/employee\/result$/);
  await expect(page.locator(".employee-result-card")).toHaveCount(1);
  await expect(page.locator(".employee-quota strong")).toHaveText("1/5");
});

test("API đọc được BLOB rỗng để nhận diện và báo ảnh thiếu", async () => {
  const db = new SqliteStore(":memory:");
  try {
    const handle = createDataHandler(db, true), form = new FormData();
    form.set("file0", new Blob([], { type: "image/png" }), "empty.png");
    form.set("json", JSON.stringify({ store: "settings", key: "empty", value: { image: { $upload: "file0" } } }));
    const saved = await handle(new Request("http://localhost/api/data/test/put", { method: "POST", body: form }));
    expect(saved.status).toBe(200);
    const { value } = await saved.json();
    expect(db.getAsset(value.image.$asset)).toBeTruthy();
    const response = await handle(new Request(`http://localhost/api/assets/${value.image.$asset}`));
    expect(response.status).toBe(200);
    expect((await response.blob()).size).toBe(0);
  } finally { db.close(); }
});

test("SQLite giữ metadata và BLOB sau khi mở lại; transaction lỗi rollback toàn bộ", async () => {
  const directory = mkdtempSync(join(tmpdir(), "event-portal-sqlite-")), path = join(directory, "test.sqlite");
  let db = new SqliteStore(path);
  try {
    storeService(db, "employees/import", { rows: [{ row: 2, code: "000123", name: "Người giữ dữ liệu" }], filename: "test.xlsx" });
    const person = storeService(db, "employees/find", { code: "000123" });
    const asset = db.asset(new Uint8Array([10,20,30,40]), "image/png");
    db.put("settings", { original: asset }, "blob-test");
    const instance = db.instanceId;
    expect(() => db.transaction(() => {
      db.put("employees", { ...person, generated: 5 });
      throw new Error("rollback");
    })).toThrow("rollback");
    expect(db.get("employees", person.id).generated).toBe(0);
    db.close(); db = new SqliteStore(path);
    expect(db.instanceId).toBe(instance);
    expect(db.get("employees", person.id).code).toBe("000123");
    expect(db.get("settings", "blob-test").original.$asset).toBe(asset.$asset);
    expect(Array.from(db.getAsset(asset.$asset)!.bytes as Uint8Array)).toEqual([10,20,30,40]);
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("Chuyển dữ liệu lặp hoặc trùng mã không ghi đè dữ liệu server, bản trùng được lưu riêng", () => {
  const db = new SqliteStore(":memory:");
  try {
    storeService(db, "employees/import", { rows: [{ row: 2, code: "NV001", name: "Tên trên server" }], filename: "test.xlsx" });
    const current = storeService(db, "employees/find", { code: "NV001" });
    db.put("employees", { ...current, generated: 5, rsvp: "yes" });
    const bundle = { employee: { ...current, id: "legacy-id", name: "Tên cũ", generated: 1 }, invitations: [], attempts: [] };
    const request = { source: "legacy-browser", kind: "employee", key: "legacy-id", value: bundle };
    expect(storeService(db, "migration/import", request)).toEqual({ imported: 0, conflicts: 1 });
    expect(storeService(db, "migration/import", request)).toEqual({ imported: 0, conflicts: 1 });
    expect(db.all("archive")).toHaveLength(1);
    expect(db.all("archive")[0].value.employee.name).toBe("Tên cũ");
    expect(db.get("employees", current.id)).toMatchObject({ name: "Tên trên server", generated: 5, rsvp: "yes" });
  } finally { db.close(); }
});

test("Hai trình duyệt độc lập đọc cùng dữ liệu và không giữ quá 5 lượt", async ({ page, browser }) => {
  await page.goto("/join");
  const id = await page.evaluate(async () => {
    const store = await import("/src/activate/employees/storage.ts");
    await store.importEmployees([{ row: 2, code: "CROSS01", name: "Nhân viên nhiều thiết bị" }], "cross.xlsx");
    return (await store.findEmployee("CROSS01"))!.id;
  });
  const other = await browser.newContext();
  try {
    const tab = await other.newPage(); await tab.goto("/join");
    const remote = await tab.evaluate(async () => (await import("/src/activate/employees/storage.ts")).findEmployee("CROSS01"));
    expect(remote!.id).toBe(id);
    const reserve = (p: typeof page, index: number) => p.evaluate(async ({ id, index }) => {
      try { return await (await import("/src/activate/employees/storage.ts")).reserveGeneration(id, `cross-${index}`); } catch { return null; }
    }, { id, index });
    const reservations = await Promise.all(Array.from({ length: 9 }, (_, index) => reserve(index % 2 ? tab : page, index)));
    expect(reservations.filter(Boolean)).toHaveLength(5);
    const snapshot = await tab.evaluate(async id => (await import("/src/activate/employees/storage.ts")).getEmployeeSnapshot(id), id);
    expect(snapshot.employee).toMatchObject({ generated: 0, pending: 5 });
  } finally { await other.close(); }
});

test("Dữ liệu IndexedDB cũ được chuyển cùng ảnh, lựa chọn và RSVP; dữ liệu gốc vẫn được giữ", async ({ page, browser }) => {
  await page.route("**/legacy-seed", route => route.fulfill({ contentType: "text/html", body: "<html><body>Legacy fixture</body></html>" }));
  await page.goto("/legacy-seed");
  const legacy = await page.evaluate(async () => {
    const { openDB } = await import("/node_modules/idb/build/index.js");
    const { withPortrait, publishReady } = await import("/src/activate/render.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const { CAMPAIGN, MODELS } = await import("/src/activate/types.ts");
    const portrait = await (await fetch("/studio/sample-portrait.png")).blob(), now = Date.now();
    const id = "employee-legacy-portrait", employeeId = "legacy-employee";
    const image = publishReady(await withPortrait({ id, employeeId, eventId: CAMPAIGN.id, code: "legacy-code", name: "Nhân viên cũ", agency: "", original: portrait, background: await campaignBackground(), sourceVersion: 1, revision: 0, rsvp: "yes", createdAt: now, updatedAt: now },
      { blob: portrait, demo: false, selection: { style: "photo", concept: "business", outfit: "suit", pose: "better", seed: 5, palette: ["#123456"], model: MODELS.klein4b } }));
    const db = await openDB("activate-employees-v1", 1, { upgrade(db) {
      for (const name of ["employees","attempts","invitations","imports"]) db.createObjectStore(name, { keyPath: "id" });
    } });
    await db.put("employees", { id: employeeId, eventId: CAMPAIGN.id, code: "OLD001", name: "Nhân viên cũ", generated: 1, pending: 1, selectedId: id, rsvp: "yes", respondedAt: now, createdAt: now, updatedAt: now });
    await db.put("invitations", image);
    await db.put("attempts", { id: "old-pending", employeeId, invitationId: "pending-image", status: "pending", createdAt: now, expiresAt: now + 300000 });
    db.close();
    const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).join(",");
    return { id, employeeId, original: await hash(portrait), card: await hash(image.issued!.card), respondedAt: now };
  });
  await page.goto("/join");
  const moved = await page.evaluate(async ({ employeeId, id }) => {
    const store = await import("/src/activate/employees/storage.ts");
    const { openDB } = await import("/node_modules/idb/build/index.js");
    const snapshot = await store.getEmployeeSnapshot(employeeId), image = (await store.getEmployeeInvitation(id))!;
    const db = await openDB("activate-employees-v1"), old = await db.get("employees", employeeId); db.close();
    const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).join(",");
    return { employee: snapshot.employee, pendingStatus: snapshot.attempts[0].status, original: await hash(image.original), card: await hash(image.issued!.card), oldPending: old.pending };
  }, legacy);
  expect(moved.employee).toMatchObject({ generated: 1, pending: 0, rsvp: "yes", selectedId: legacy.id, respondedAt: legacy.respondedAt });
  expect(moved.pendingStatus).toBe("failed"); expect(moved.oldPending).toBe(1);
  expect(moved.original).toBe(legacy.original); expect(moved.card).toBe(legacy.card);
  await page.reload();
  const other = await browser.newContext();
  try {
    const tab = await other.newPage(); await tab.goto("/join");
    const person = await tab.evaluate(async () => (await import("/src/activate/employees/storage.ts")).findEmployee("OLD001"));
    expect(person).toMatchObject({ id: legacy.employeeId, generated: 1, pending: 0, rsvp: "yes" });
  } finally { await other.close(); }
});
