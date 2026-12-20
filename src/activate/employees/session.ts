import { CAMPAIGN } from "../types";

const adminKey = "activate-admin-demo-v1";
const employeeKey = "activate-employee-demo-v1";
export const DEMO_ADMIN_PIN = "123456";

export function isAdminSession() { return sessionStorage.getItem(adminKey) === "yes"; }
export function loginAdmin(pin: string) {
  if (pin !== DEMO_ADMIN_PIN) throw new Error("Mã quản trị chưa đúng. Hãy nhập lại.");
  sessionStorage.setItem(adminKey, "yes");
}
export function logoutAdmin() { sessionStorage.removeItem(adminKey); }
export function employeeSession() {
  try {
    const value = JSON.parse(sessionStorage.getItem(employeeKey) ?? "null");
    return value?.eventId === CAMPAIGN.id && typeof value?.id === "string" ? value.id as string : undefined;
  } catch { return undefined; }
}
export function loginEmployee(id: string) { sessionStorage.setItem(employeeKey, JSON.stringify({ eventId: CAMPAIGN.id, id })); }
export function logoutEmployee() { sessionStorage.removeItem(employeeKey); }
