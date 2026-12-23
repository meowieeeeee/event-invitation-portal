import { useCallback, useEffect, useRef, useState } from "react";
import { portal } from "../api";
import type { DashboardSnapshot, Employee } from "../../activate/employees/types";
import { errorText } from "./format";

const REFRESH_MS = 5000;

/** Dashboard server state: polls while visible, runs one action at a time, saves limits optimistically. */
export function useDashboard() {
  const [data, setData] = useState<DashboardSnapshot>(), [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const working = useRef(false), epoch = useRef(0), alive = useRef(true), saving = useRef(Promise.resolve());

  const refresh = useCallback(async () => {
    const version = ++epoch.current;
    try { const value = await portal.dashboard(); if (alive.current && version === epoch.current) { setData(value); setLoadError(""); } }
    catch (error) { if (alive.current && version === epoch.current) setLoadError(errorText(error)); }
  }, []);
  useEffect(() => {
    alive.current = true; void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, REFRESH_MS);
    const wake = () => void refresh(); window.addEventListener("focus", wake);
    return () => { alive.current = false; window.clearInterval(timer); window.removeEventListener("focus", wake); };
  }, [refresh]);

  /** `onError` keeps a failure next to the control that caused it instead of the page-level message. */
  async function action(work: () => Promise<unknown>, onError: (message: string) => void = setError) {
    if (working.current) return; working.current = true; setBusy(true); setError("");
    try { await work(); } catch (error) { onError(errorText(error)); }
    finally { working.current = false; setBusy(false); }
  }
  // Optimistic: update the number on screen, then save; reload from the server on failure.
  // Saves run one after another so fast clicks reach the server in order.
  function saveLimit(patch: (value: DashboardSnapshot) => DashboardSnapshot, save: () => Promise<unknown>) {
    epoch.current++; setData(value => value && patch(value)); setError("");
    saving.current = saving.current.then(async () => { await save(); }).catch(error => { if (alive.current) setError(errorText(error)); }).finally(() => { void refresh(); });
  }
  const setDefaultLimit = (limit: number) => saveLimit(
    value => ({ ...value, generationLimit: limit, employees: value.employees.map(person => person.generationLimit === undefined ? { ...person, limit } : person) }),
    () => portal.setDefaultLimit(limit));
  /** `null` returns the employee to the event default. */
  const setEmployeeLimit = (person: Employee, limit: number | null) => saveLimit(
    value => ({ ...value, employees: value.employees.map(item => item.id !== person.id ? item : { ...item, generationLimit: limit ?? undefined, limit: limit ?? value.generationLimit }) }),
    () => portal.setEmployeeLimit(person.id, limit));

  /** Not optimistic: the row leaves the list only after the server has accepted the password. Errors go to the caller. */
  async function deleteEmployee(person: Employee, password: string) {
    await portal.deleteEmployee({ employeeId: person.id, password });
    epoch.current++; // Ignore a poll that started before the deletion.
    if (alive.current) setData(value => value && { ...value, employees: value.employees.filter(item => item.id !== person.id) });
    void refresh();
  }
  /** Returns what was removed. Errors go to the caller. */
  async function clearData(password: string) {
    const cleared = await portal.clearData(password);
    epoch.current++; // Ignore a poll that started before the deletion.
    if (alive.current) setData(value => value && { ...value, employees: [], attempts: [], imports: [], legacyArchives: 0 });
    void refresh();
    return cleared;
  }

  return { data, busy, error: error || loadError, refresh, action, setDefaultLimit, setEmployeeLimit, deleteEmployee, clearData };
}
