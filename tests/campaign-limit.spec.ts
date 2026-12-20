import { test, expect } from "./fixtures";
import { SqliteStore } from "../server/sqlite-store";
import { storeService } from "../server/store-service";

function setup() {
  const db = new SqliteStore(":memory:");
  const call = (operation: string, args: any = {}) => storeService(db, operation, args);
  const attempt = (operation: string, args: any) => { try { return call(operation, args); } catch (error: any) { return { error: error.message, status: error.status }; } };
  call("employees/import", { rows: [{ row: 2, code: "ML001", name: "A", location: "dalat" }, { row: 3, code: "ML002", name: "B", location: "halong" }], filename: "list.xlsx" });
  const [first, second] = call("employees/dashboard").employees;
  return { call, attempt, first, second };
}
const registration = { name: "B", agencyName: "HN", agencyCode: "2" };
const image = { $asset: "a".repeat(64), type: "image/png", size: 1 };

test("Admin đổi số ảnh mặc định; nhân viên không có giới hạn riêng theo mức mới", () => {
  const { call, attempt } = setup();
  expect(call("employees/dashboard").generationLimit).toBe(5);
  call("settings/generation-limit", { limit: 2 });
  const dashboard = call("employees/dashboard");
  expect(dashboard.generationLimit).toBe(2);
  expect(dashboard.employees.map((person: any) => person.limit)).toEqual([2, 2]);
  for (const limit of [0, 51, 1.5, "abc"]) expect(attempt("settings/generation-limit", { limit }).status).toBe(400);
});

test("Giới hạn riêng được kiểm tra khi tạo; hạ giới hạn không làm mất ảnh đang tạo; Dùng mặc định khôi phục", () => {
  const { call, attempt, second } = setup();
  expect(call("employees/limit", { employeeId: second.id, limit: 1 })).toMatchObject({ generationLimit: 1, limit: 1 });
  const reserved = call("attempts/reserve", { employeeId: second.id, requestId: "r1", registration });
  expect(reserved.employee.limit).toBe(1);
  call("employees/limit", { employeeId: second.id, limit: 0 });
  const invitation = { id: reserved.attempt.invitationId, employeeId: second.id, eventId: reserved.employee.eventId, code: "c1", name: "B", agency: "HN", preview: image, portrait: image, selection: {}, createdAt: 1, updatedAt: 1, rsvp: "pending" };
  expect(attempt("attempts/complete", { id: "r1", invitation })?.error).toBeUndefined();
  expect(attempt("attempts/reserve", { employeeId: second.id, requestId: "r2", registration })).toMatchObject({ status: 409 });
  const restored = call("employees/limit", { employeeId: second.id, limit: null });
  expect(restored.generationLimit).toBeUndefined(); expect(restored.limit).toBe(5);
  expect(call("attempts/reserve", { employeeId: second.id, requestId: "r3", registration }).employee).toMatchObject({ generated: 1, pending: 1, limit: 5 });
});
