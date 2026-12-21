import { uuid } from "../uuid";
import { dataCall } from "../data-client";
import { repairStoredInvitation } from "../invitation-storage";
import type { SessionAI } from "../types";
import type { Employee, EmployeeImport, GenerationAttempt, EmployeeInvitation, ImportRow, DashboardSnapshot, EmployeePreferences, EmployeeSnapshot } from "./types";

const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("activate-employees-v1");
const event = "activate-employees";
export function employeesChanged() { window.dispatchEvent(new Event(event)); channel?.postMessage("changed"); }
channel?.addEventListener("message", () => window.dispatchEvent(new Event(event)));
export function subscribeEmployees(refresh: () => void) {
  window.addEventListener(event, refresh); window.addEventListener("focus", refresh); window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", refresh);
  const timer = window.setInterval(refresh, 1500); refresh();
  return () => {
    window.clearInterval(timer); window.removeEventListener(event, refresh); window.removeEventListener("focus", refresh);
    window.removeEventListener("pageshow", refresh); document.removeEventListener("visibilitychange", refresh);
  };
}
export function normalizeCode(value: string) { return value.normalize("NFKC").trim().toLocaleUpperCase("vi"); }
export function validateEmployeeRow(code: string, name: string) {
  if (!code) return "Thiếu mã nhân viên";
  if (!/^[\p{L}\p{N}_.-]{1,64}$/u.test(code)) return "Mã tối đa 64 ký tự, gồm chữ, số, dấu chấm, gạch ngang hoặc gạch dưới";
  if (!name || name.length > 160) return "Họ tên cần có từ 1 đến 160 ký tự";
  return "";
}
const CONTROL = /[\r\n\x00-\x1f]/;
/** Optional agency columns: same limits as the recipient registration. */
export function validateAgency(agencyName: string, agencyCode: string) {
  if (agencyName.length > 120 || CONTROL.test(agencyName)) return "Tên đại lý tối đa 120 ký tự";
  if (agencyCode.length > 64 || CONTROL.test(agencyCode)) return "Mã đại lý tối đa 64 ký tự";
  return "";
}
export async function importEmployees(rows: ImportRow[], filename: string): Promise<EmployeeImport> {
  const result = await dataCall<EmployeeImport>("employees/import", { rows, filename }); employeesChanged(); return result;
}
export function findEmployee(code: string): Promise<Employee | undefined> { return dataCall("employees/find", { code }); }
export function getEmployee(id: string): Promise<Employee | undefined> { return dataCall("employees/get", { id }); }
export async function recoverExpiredGenerations(now?: number) { await dataCall("employees/recover", { now }); }
export function getEmployeeSnapshot(id: string): Promise<EmployeeSnapshot> { return dataCall("employees/snapshot", { id }); }
export function getDashboard(): Promise<DashboardSnapshot> { return dataCall("employees/dashboard"); }
export async function reserveGeneration(employeeId: string, requestId = uuid(), preferences?: EmployeePreferences): Promise<{ attempt: GenerationAttempt; reused: boolean }> {
  const result = await dataCall<{ attempt: GenerationAttempt; reused: boolean }>("attempts/reserve", { employeeId, requestId, preferences }); employeesChanged(); return result;
}
export async function renewGeneration(id: string) { await dataCall("attempts/renew", { id }); }
export async function failGeneration(id: string, error: string) { await dataCall("attempts/fail", { id, error }); employeesChanged(); }
export async function completeGeneration(id: string, invitation: EmployeeInvitation) { await dataCall("attempts/complete", { id, invitation }); employeesChanged(); }
export async function getEmployeeInvitations(employeeId: string): Promise<EmployeeInvitation[]> {
  const [images, config] = await Promise.all([dataCall<EmployeeInvitation[]>("employees/images", { employeeId }), dataCall<{ settings?: SessionAI }>("configuration/get")]);
  return Promise.all(images.map(image => repairStoredInvitation(image, config.settings)));
}
export async function getEmployeeInvitation(id: string): Promise<EmployeeInvitation | undefined> {
  const image = await dataCall<EmployeeInvitation | undefined>("invitations/get", { id }); return image ? repairStoredInvitation(image) : undefined;
}
export async function findEmployeeInvitationByCode(code: string): Promise<EmployeeInvitation | undefined> {
  const image = await dataCall<EmployeeInvitation | undefined>("invitations/find", { code }); return image?.employeeId ? repairStoredInvitation(image) : undefined;
}
export async function selectEmployeeInvitation(employeeId: string, invitationId: string) {
  const candidate = await getEmployeeInvitation(invitationId);
  if (!candidate || candidate.employeeId !== employeeId) throw new Error("Không tìm thấy ảnh của nhân viên này.");
  await dataCall("employees/select", { employeeId, invitationId }); employeesChanged();
}
export async function respondEmployee(employeeId: string, rsvp: "yes" | "no") {
  await dataCall("employees/respond", { employeeId, rsvp }); employeesChanged();
}
