import type { EventLocation } from "../locations";
import type { Employee, ImportRow } from "../../activate/employees/types";

/** Where an employee is in the invitation journey. Every employee is in exactly one stage. */
export type InvitationStage = "received" | "ready" | "new";
export type StatusFilter = "all" | InvitationStage | "unreceived";
export type LocationFilter = "all" | EventLocation | "none";
export type DirectoryFilters = { query: string; location: LocationFilter; status: StatusFilter };
export type LocationProgress = { total: number; received: number };
export type DirectorySummary = { total: number; stages: Record<InvitationStage, number>; locations: Record<EventLocation, LocationProgress>; withoutLocation: number };

export const PAGE_SIZE = 50;
export const NO_FILTERS: DirectoryFilters = { query: "", location: "all", status: "all" };
export const STAGE_LABELS: Record<InvitationStage, string> = { received: "Đã nhận thư mời", ready: "Có ảnh, chưa nhận", new: "Chưa tạo ảnh" };

export const stageOf = (person: Pick<Employee, "receivedAt" | "generated">): InvitationStage =>
  person.receivedAt ? "received" : person.generated > 0 ? "ready" : "new";

/** Accent-insensitive text for Vietnamese search. */
const searchable = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLocaleLowerCase("vi");

export function filterEmployees(employees: readonly Employee[], { query, location, status }: DirectoryFilters): Employee[] {
  const needle = searchable(query.trim());
  return employees.filter(person => {
    if (location !== "all" && (person.location ?? "none") !== location) return false;
    const stage = stageOf(person);
    if (status === "unreceived" ? stage === "received" : status !== "all" && stage !== status) return false;
    return !needle || searchable(`${person.name} ${person.code} ${person.registeredName ?? ""} ${person.agencyName ?? ""} ${person.agencyCode ?? ""}`).includes(needle);
  });
}

export function summarize(employees: readonly Employee[]): DirectorySummary {
  const summary: DirectorySummary = { total: employees.length, stages: { received: 0, ready: 0, new: 0 }, locations: { dalat: { total: 0, received: 0 }, halong: { total: 0, received: 0 } }, withoutLocation: 0 };
  for (const person of employees) {
    const stage = stageOf(person);
    summary.stages[stage]++;
    if (!person.location) { summary.withoutLocation++; continue; }
    summary.locations[person.location].total++;
    if (stage === "received") summary.locations[person.location].received++;
  }
  return summary;
}

export type ImportCheck = "error" | "ready" | "fills" | "exists";
/** An existing code is still sent when the file fills profile fields it lacks (agency, location). */
export function checkImportRow(row: ImportRow, person: Employee | undefined): ImportCheck {
  if (row.error) return "error";
  if (!person) return "ready";
  const fills = (!person.agencyName && !!row.agencyName) || (!person.agencyCode && !!row.agencyCode) || (!person.location && !!row.location);
  return fills ? "fills" : "exists";
}
