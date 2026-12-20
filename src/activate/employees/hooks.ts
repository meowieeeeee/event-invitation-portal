import { useEffect, useState } from "react";
import { getDashboard, getEmployeeSnapshot, getEmployeeInvitations, subscribeEmployees } from "./storage";
import type { EmployeeSnapshot, DashboardSnapshot, EmployeeInvitation } from "./types";

function useEmployeeData<T>(read: () => Promise<T>, key: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true, reading = false, queued = false;
    setData(undefined);
    async function refresh() {
      if (!active) return;
      if (reading) { queued = true; return; }
      reading = true;
      try {
        const value = await read();
        if (active && !queued) { setData(value); setError(""); }
      } catch {
        if (active) setError("Không đọc được dữ liệu. Hãy tải lại trang.");
      } finally {
        reading = false;
        if (queued) { queued = false; void refresh(); }
      }
    }
    const unsubscribe = subscribeEmployees(() => { void refresh(); });
    return () => { active = false; unsubscribe(); };
  }, [key]);
  return { data, error };
}
export function useDashboard() { return useEmployeeData<DashboardSnapshot>(getDashboard, "dashboard"); }
export function useEmployee(id: string) { return useEmployeeData<EmployeeSnapshot>(() => getEmployeeSnapshot(id), id); }

export function useEmployeeImages(employeeId: string, revision: string) {
  const [images, setImages] = useState<EmployeeInvitation[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void getEmployeeInvitations(employeeId).then((value) => {
      if (active) { setImages(value); setError(""); }
    }).catch(() => { if (active) setError("Chưa đọc được bộ ảnh. Hãy tải lại trang."); });
    return () => { active = false; };
  }, [employeeId, revision]);
  return { images, error };
}
export function formatTime(value?: number) {
  return value ? new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(value) : "—";
}
