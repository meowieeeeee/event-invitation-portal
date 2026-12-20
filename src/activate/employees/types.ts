import type { ConceptId, GenerationPose, Invite } from "../types";
import type { EventLocation } from "../../campaign/locations";

export const GENERATION_LIMIT = 5;
export const GENERATION_LEASE_MS = 5 * 60_000;
export type EmployeePreferences = {
  concept: ConceptId;
  portraitStyle: "3d" | "photo";
  pose?: GenerationPose;
  conceptDescription: string;
};
export type Employee = {
  id: string;
  eventId: string;
  code: string;
  name: string;
  location?: EventLocation;
  registeredName?: string;
  agencyName?: string;
  agencyCode?: string;
  receivedAt?: number;
  generated: number;
  pending: number;
  selectedId?: string;
  preferences?: EmployeePreferences;
  rsvp: "pending" | "yes" | "no";
  respondedAt?: number;
  createdAt: number;
  updatedAt: number;
};
export type GenerationAttempt = {
  id: string;
  employeeId: string;
  invitationId: string;
  status: "pending" | "succeeded" | "failed";
  createdAt: number;
  expiresAt: number;
  finishedAt?: number;
  error?: string;
};
export type ImportRow = { row: number; code: string; name: string; location?: EventLocation; error?: string };
export type EmployeeImport = {
  id: string;
  eventId: string;
  filename: string;
  inserted: number;
  skipped: number;
  invalid: number;
  updatedLocations?: number;
  createdAt: number;
};
export type EmployeeSnapshot = {
  employee?: Employee;
  attempts: GenerationAttempt[];
};
export type DashboardSnapshot = {
  employees: Employee[];
  attempts: GenerationAttempt[];
  imports: EmployeeImport[];
  legacyArchives?: number;
};
export type EmployeeInvitation = Invite & { employeeId: string };
