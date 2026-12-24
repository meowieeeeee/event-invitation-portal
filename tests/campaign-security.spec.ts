import { PORTRAIT_MATTE_VERSION } from "../src/activate/matte-version";
import { bflMock } from "./helpers/bfl";
import { readFile, readdir } from "node:fs/promises";
import { test, expect } from "./fixtures";
import { SqliteStore } from "../server/sqlite-store";
import { createDataHandler } from "../server/data-handler";
import { PortalAuth, NOT_QUALIFIED_MESSAGE } from "../server/portal-auth";
import { storeService } from "../server/store-service";
import { CAMPAIGN } from "../src/activate/types";
import { createPortraitHandler } from "../server/portrait-handler";
import { CAMPAIGN_COMPOSITION_VERSION } from "../src/campaign/layout";
import { Limiter } from "../server/concurrency";
import { registerQueue } from "../server/queue-registry";
import { QueueStatusSchema } from "../src/campaign/queue-status";

function create() {
  const db = new SqliteStore(":memory:"), auth = new PortalAuth({ username: "manulife", password: "Manulife1", secondPassword: "level-2" }), handle = createDataHandler(db, false, auth);
  const call = (path: string, body?: unknown, cookie?: string, origin = "http://test.local") => handle(new Request(`http://test.local${path}`, {
    method: body === undefined ? "GET" : "POST", headers: { ...(cookie ? { Cookie: cookie } : {}), Origin: origin, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
  const login = async (role = "admin", username = "manulife") => {
    const response = await call(`/api/auth/${role}`, { username, password: role === "employee" ? username : "Manulife1" }); expect(response.ok).toBe(true);
    return response.headers.get("set-cookie")!.split(";")[0];
  };
  return { db, auth, call, login };
}

test("Mã đại lý không có trong danh sách: báo chưa đạt vé dù mật khẩu đúng hay sai", async () => {
  const { db, call } = create();
  try {
    for (const password of ["Manulife1", "wrong"]) {
      const missing = await call("/api/auth/employee", { username: "KHONGCO01", password });
      expect(missing.status).toBe(403);
      const body = await missing.json();
      expect(body.error).toBe(NOT_QUALIFIED_MESSAGE);
      expect(body.code).toBe("NOT_QUALIFIED");
      expect(missing.headers.get("set-cookie")).toBeNull();
    }
  } finally { db.close(); }
});

test("Tài khoản được kiểm tra phía server; cookie HttpOnly, thu hồi logout và chặn import/dashboard/ảnh khi chưa đăng nhập", async () => {
  const { db, call, login } = create();
  try {
    expect((await call("/api/data/employees/dashboard", {})).status).toBe(401);
    expect((await call("/api/data/employees/import", { rows: [] })).status).toBe(401);
    const asset = db.asset(new Uint8Array([1, 2, 3]), "image/png");
    expect((await call(`/api/assets/${asset.$asset}`)).status).toBe(401);
    expect((await call("/api/auth/admin", { username: "manulife", password: "wrong" })).status).toBe(401);
    expect((await call("/api/auth/admin", { username: "manulife", password: "Manulife1" }, undefined, "https://elsewhere.test")).status).toBe(403);
    const response = await call("/api/auth/admin", { username: "manulife", password: "Manulife1" });
    expect(response.headers.get("set-cookie")).toContain("HttpOnly"); expect(response.headers.get("set-cookie")).toContain("SameSite=Strict");
    const cookie = await login();
    expect((await call("/api/data/employees/dashboard", {}, cookie)).status).toBe(200);
    expect((await call(`/api/assets/${asset.$asset}`, undefined, cookie)).status).toBe(200);
    await call("/api/auth/logout", { role: "admin" }, cookie);
    expect((await call("/api/data/employees/dashboard", {}, cookie)).status).toBe(401);
  } finally { db.close(); }
});

test("Import không bắt buộc địa điểm; nhân viên dùng password chung, không đọc/sửa người khác hoặc import", async () => {
  const { db, call, login } = create();
  try {
    const admin = await login();
    const response = await call("/api/data/employees/import", { filename: "locations.xlsx", password: "level-2", rows: [
      { row: 2, code: "00001", name: "Nhân viên A", location: "Đà Lạt" },
      { row: 3, code: "00002", name: "Nhân viên B", location: "Hạ Long" },
      { row: 4, code: "00003", name: "Sai địa điểm", location: "Hà Nội" },
      { row: 5, code: "00004", name: "Thiếu địa điểm" },
    ] }, admin);
    const batch = (await response.json()).value; expect(batch.inserted).toBe(3); expect(batch.invalid).toBe(1);
    const people = storeService(db, "employees/dashboard").employees;
    const first = people.find((person: any) => person.code === "00001"), second = people.find((person: any) => person.code === "00002");
    expect(first.location).toBe("dalat"); expect(second.location).toBe("halong");
    expect(people.find((person: any) => person.code === "00004").location).toBeUndefined();
    const old = { ...first, id: "legacy-person", code: "OLD001", name: "Tên cũ giữ nguyên", generated: 2, location: undefined };
    db.put("employees", old);
    const supplementation = await call("/api/data/employees/import", { password: "level-2", rows: [{ code: "OLD001", name: "Tên trong file mới", location: "Hạ Long" }] }, admin);
    expect((await supplementation.json()).value.updatedLocations).toBe(1);
    const upgraded = db.get("employees", old.id); expect(upgraded.location).toBe("halong"); expect(upgraded.name).toBe(old.name); expect(upgraded.generated).toBe(2);
    const employee = await login("employee", "00001");
    db.put("invitations", { id: "another-person-image", employeeId: second.id });
    expect((await call("/api/data/employees/select", { employeeId: second.id, invitationId: "another-person-image" }, employee)).status).toBe(403);
    expect((await call("/api/data/employees/select", { employeeId: first.id, invitationId: "another-person-image" }, employee)).status).toBe(404);
    expect((await call("/api/data/employees/get", { id: first.id }, employee)).status).toBe(200);
    expect((await call("/api/data/employees/get", { id: second.id }, employee)).status).toBe(403);
    expect((await call("/api/data/employees/dashboard", {}, employee)).status).toBe(403);
    expect((await call("/api/data/employees/import", { rows: [] }, employee)).status).toBe(403);
    const start = await call("/api/data/attempts/reserve", { employeeId: first.id, requestId: "a", registration: { name: "Tên trên form", agencyName: "HCMC", agencyCode: "AG000123" } }, employee);
    expect(start.status).toBe(200); const result = (await start.json()).value;
    expect(result.employee.code).toBe("00001"); expect(result.employee.agencyCode).toBe("00001"); // the code typed on the form is ignored
    expect((await call("/api/data/attempts/reserve", { employeeId: first.id, requestId: "b", registration: { name: "Tên khác", agencyName: "HCMC", agencyCode: "AG000123" } }, employee)).status).toBe(409);
    expect(storeService(db, "employees/get", { id: first.id }).registeredName).toBe("Nhân viên A"); // name is locked to the employee list
    await call("/api/data/attempts/fail", { id: result.attempt.id, error: "test" }, employee);
    expect(storeService(db, "employees/get", { id: first.id }).pending).toBe(0);
  } finally { db.close(); }
});

test("Hoàn tất/nhận thiệp atomic, idempotent; sai địa điểm rollback, giới hạn 5 lượt và nguồn ảnh được giữ", () => {
  const db = new SqliteStore(":memory:");
  try {
    storeService(db, "employees/import", { rows: [{ code: "ML", name: "Tên import", location: "dalat" }], requireLocation: true });
    const person = storeService(db, "employees/find", { code: "ML" });
    const image = db.asset(new Uint8Array([1, 2, 3]), "image/png");
    for (let index = 0; index < 5; index++) {
      const { attempt } = storeService(db, "attempts/reserve", { employeeId: person.id, requestId: `generation-${index}`, registration: { name: "Tên đăng ký", agencyName: "HCMC", agencyCode: "000123" } });
      const invitation = { id: attempt.invitationId, employeeId: person.id, eventId: CAMPAIGN.id, code: `card-${index}`, name: "Tên import", agency: "HCMC", campaign: { location: "dalat", agencyCode: "ML", version: 1 }, original: image, portraitSource: image, portrait: image, preview: image, background: image, sourceVersion: 1, portraitVersion: 1, revision: 1, selection: { pose: "better", outfit: "custom", model: "demo", seed: 1, palette: [] }, createdAt: Date.now(), updatedAt: Date.now(), rsvp: "pending" };
      expect(() => storeService(db, "attempts/complete", { id: attempt.id, invitation: { ...invitation, campaign: { ...invitation.campaign, location: "halong" } } })).toThrow("khớp");
      expect(() => storeService(db, "attempts/complete", { id: attempt.id, invitation: { ...invitation, campaign: { ...invitation.campaign, agencyCode: "000123" } } })).toThrow("khớp");
      expect(storeService(db, "employees/get", { id: person.id }).generated).toBe(index);
      storeService(db, "attempts/complete", { id: attempt.id, invitation });
      storeService(db, "attempts/complete", { id: attempt.id, invitation });
      const current = storeService(db, "employees/get", { id: person.id });
      expect(current.generated).toBe(index + 1); expect(current.pending).toBe(0); expect(current.selectedId).toBe(invitation.id); expect(current.receivedAt).toBeGreaterThan(0);
      const saved = storeService(db, "invitations/get", { id: invitation.id }); expect(saved.issued.card.$asset).toBe(image.$asset); expect(saved.portraitSource.$asset).toBe(image.$asset);
    }
    expect(() => storeService(db, "attempts/reserve", { employeeId: person.id, requestId: "six", registration: { name: "Tên đăng ký", agencyName: "HCMC", agencyCode: "000123" } })).toThrow("hết lượt tạo ảnh");
    const cards = storeService(db, "employees/images", { employeeId: person.id }); expect(cards.filter((image: any) => !!image.issued)).toHaveLength(1);
  } finally { db.close(); }
});

test("Credential env không xuất hiện trong bundle trình duyệt", async () => {
  const { loadEnv } = await import("vite");
  const apiKey = loadEnv("production", process.cwd(), "").BFL_API_KEY;
  const files = (await readdir("dist/assets")).filter(file => file.endsWith(".js"));
  for (const file of files) {
    const text = await readFile(`dist/assets/${file}`, "utf8");
    expect(text).not.toContain("Manulife1"); expect(text).not.toContain("ADMIN_PASSWORD"); expect(!apiKey || !text.includes(apiKey)).toBe(true);
  }
});

test("Cập nhật bố cục thiệp cũ giữ nguyên nguồn, lượt, trạng thái nhận; chặn ghi đè phiên mới và người khác", async () => {
  const { db, call, login } = create();
  try {
    storeService(db, "employees/import", { rows: [{ code: "LAYOUT1", name: "Người A", location: "dalat" }, { code: "LAYOUT2", name: "Người B", location: "halong" }] });
    const person = storeService(db, "employees/find", { code: "LAYOUT1" }), cookie = await login("employee", "LAYOUT1"), other = await login("employee", "LAYOUT2");
    const old = db.asset(new Uint8Array([1,2,3]), "image/png"), replacement = db.asset(new Uint8Array([4,5,6]), "image/png");
    const { attempt } = storeService(db, "attempts/reserve", { employeeId: person.id, requestId: "layout-attempt", registration: { name: "Tên giữ nguyên", agencyName: "HCMC", agencyCode: "000123" } });
    storeService(db, "attempts/complete", { id: attempt.id, invitation: { id: attempt.invitationId, employeeId: person.id, eventId: CAMPAIGN.id, code: "layout-code", name: "Người A", agency: "HCMC", campaign: { location: "dalat", agencyCode: "LAYOUT1", version: 1 }, original: old, portraitSource: old, portrait: old, preview: old, background: old, sourceVersion: 1, portraitVersion: 1, revision: 1, selection: { pose: "faster" }, rsvp: "pending", createdAt: 10, updatedAt: 10 } });
    const before = db.get("invitations", attempt.invitationId), employeeBefore = db.get("employees", person.id);
    const args = { id: before.id, version: before._version, compositionVersion: CAMPAIGN_COMPOSITION_VERSION, card: replacement, name: "Cannot overwrite", employeeId: "Cannot overwrite" };
    expect((await call("/api/data/campaign/recompose", args, other)).status).toBe(403);
    expect(storeService(db, "campaign/recompose", { ...args, version: -1 }).saved).toBe(false);
    expect((await call("/api/data/campaign/recompose", args, cookie)).status).toBe(200);
    const after = db.get("invitations", before.id);
    expect(after.preview).toEqual(replacement); expect(after.issued.card).toEqual(replacement); expect(after.campaign.version).toBe(CAMPAIGN_COMPOSITION_VERSION);
    expect(after.name).toBe(before.name); expect(after.employeeId).toBe(person.id); expect(after.issued.issuedAt).toBe(before.issued.issuedAt);
    expect(after.original).toEqual(old); expect(after.portraitSource).toEqual(old); expect(after.portrait).toEqual(old); expect(after.selection).toEqual(before.selection);
    expect(db.get("employees", person.id)).toEqual(employeeBefore);
    expect(storeService(db, "campaign/recompose", args).saved).toBe(false);
    // Repair an old matte on an already-current layout without regenerating AI or charging quota.
    const repaired = storeService(db, "campaign/recompose", { ...args, version: after._version, portrait: replacement, matteVersion: PORTRAIT_MATTE_VERSION });
    expect(repaired.saved).toBe(true);
    const fixed = db.get("invitations", before.id);
    expect(fixed.portrait).toEqual(replacement); expect(fixed.issued.portrait).toEqual(replacement);
    expect(fixed.portraitMatteVersion).toBe(PORTRAIT_MATTE_VERSION); expect(fixed.original).toEqual(old); expect(fixed.portraitSource).toEqual(old);
    expect(fixed.selection).toEqual(before.selection); expect(fixed.issued.issuedAt).toBe(before.issued.issuedAt);
    expect(db.get("employees", person.id)).toEqual(employeeBefore);
    expect(storeService(db, "campaign/recompose", { ...args, version: fixed._version, portrait: replacement, matteVersion: PORTRAIT_MATTE_VERSION }).saved).toBe(false);
  } finally { db.close(); }
});

test("Relay chuyển đúng 4 ảnh nhỏ tới FLUX 3.1 fast và từ chối ảnh tham chiếu thứ năm", async () => {
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64");
  let calls = 0;
  const handle = createPortraitHandler(bflMock(pixel, async (_url, options) => {
    calls++; expect(String(_url)).toContain("/flux-3.1-image"); const body = JSON.parse(options!.body as string);
    expect(body.images).toEqual(Array(4).fill(`data:image/png;base64,${pixel.toString("base64")}`));
    expect(body.mode).toBe("fast");
    expect(body.width).toBe(768); expect(body.height).toBe(1024);
    return Response.json({ polling_url: "https://api.bfl.ai/v1/get_result?id=test" });
  }), { apiKey: "local-test-key-never-sent" });
  const form = new FormData(); form.set("model", "flux-3.1-image"); form.set("prompt", "Corporate portrait");
  for (const key of ["input_image_0", "input_image_1", "input_image_2", "input_image_3"]) form.set(key, new Blob([pixel], { type: "image/png" }), `${key}.png`);
  const response = await handle(new Request("http://test.local/api/portrait/generate", { method: "POST", body: form }));
  expect(response.status).toBe(200); expect(calls).toBe(1);
  form.set("input_image_4", new Blob([pixel], { type: "image/png" }), "extra.png");
  expect((await handle(new Request("http://test.local/api/portrait/generate", { method: "POST", body: form }))).status).toBe(400);
  expect(calls).toBe(1);
});

test("Hàng chờ chỉ admin đọc được, trả số đang chạy/đang chờ của limiter", async () => {
  const { db, call, login } = create();
  const limiter = new Limiter({ concurrency: 1, maxQueue: 5, maxWaitMs: 5_000 });
  const unregister = registerQueue("portrait", () => { const stats = limiter.stats; return { running: stats.running, queued: stats.queued, capacity: stats.concurrency, maxQueue: stats.maxQueue }; });
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  const jobs = [limiter.run(() => gate), limiter.run(async () => {})];
  try {
    expect((await call("/api/admin/queue")).status).toBe(401);
    const cookie = await login();
    const response = await call("/api/admin/queue", undefined, cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = QueueStatusSchema.parse(await response.json());
    expect(body.portrait).toEqual({ running: 1, queued: 1, capacity: 1, maxQueue: 5 });
    expect(body.pendingAttempts).toBe(0); expect(body.steps).toEqual([]);
    expect((await call("/api/admin/queue", {}, cookie)).status).toBe(405);
  } finally { release(); await Promise.all(jobs); unregister(); db.close(); }
});
