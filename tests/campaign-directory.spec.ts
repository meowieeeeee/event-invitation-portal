import { test, expect } from "@playwright/test";
import { checkImportRow, filterEmployees, NO_FILTERS, summarize } from "../src/campaign/dashboard/directory";
import type { Employee } from "../src/activate/employees/types";

const person = (code: string, extra: Partial<Employee> = {}): Employee => ({ id: code, eventId: "e", code, name: `Người ${code}`, generated: 0, pending: 0, rsvp: "pending", createdAt: 1, updatedAt: 1, ...extra });
const people = [
  person("A1", { name: "Đặng Ngọc Linh", location: "dalat", generated: 2, receivedAt: 10 }),
  person("A2", { location: "dalat", generated: 1 }),
  person("A3", { location: "halong", agencyName: "Đại lý Hà Nội" }),
  person("A4"),
];
const codes = (filters: Partial<typeof NO_FILTERS>) => filterEmployees(people, { ...NO_FILTERS, ...filters }).map(item => item.code);

test("Bộ lọc danh sách: địa điểm, tiến độ và tìm không dấu", () => {
  expect(codes({})).toHaveLength(4);
  expect(codes({ location: "dalat" })).toEqual(["A1", "A2"]);
  expect(codes({ location: "none" })).toEqual(["A4"]);
  expect(codes({ status: "ready" })).toEqual(["A2"]);
  expect(codes({ status: "unreceived" })).toEqual(["A2", "A3", "A4"]);
  expect(codes({ location: "dalat", status: "received" })).toEqual(["A1"]);
  expect(codes({ query: "dang ngoc" })).toEqual(["A1"]);
  expect(codes({ query: "ha noi" })).toEqual(["A3"]);
});
test("Tổng hợp tiến độ: mỗi người thuộc đúng một nhóm", () => {
  expect(summarize(people)).toEqual({ total: 4, stages: { received: 1, ready: 1, new: 2 }, locations: { dalat: { total: 2, received: 1 }, halong: { total: 1, received: 0 } }, withoutLocation: 1 });
});
test("Kiểm tra dòng import so với mã đã có", () => {
  const row = { row: 2, code: "A4", name: "A" };
  expect(checkImportRow({ ...row, error: "Thiếu" }, undefined)).toBe("error");
  expect(checkImportRow(row, undefined)).toBe("ready");
  expect(checkImportRow(row, people[3])).toBe("exists");
  expect(checkImportRow({ ...row, location: "halong" }, people[3])).toBe("fills");
});
