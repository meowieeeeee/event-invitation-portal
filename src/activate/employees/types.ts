import type { ConceptId, GenerationPose, Invite } from "../types";
import type { EventLocation } from "../../campaign/locations";
import type { GuestType } from "../../campaign/guest-type";
import type { JobStage, Timings } from "../../campaign/invitation-job";

export const GENERATION_LIMIT = 5;
/** Upper bound an admin can set, globally or per employee. */
export const MAX_GENERATION_LIMIT = 50;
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
  /** `vip` column: decides what the card prints. Absent = regular employee. */
  guestType?: GuestType;
  receivedAt?: number;
  generated: number;
  pending: number;
  /** Admin override for this employee; absent = event default. */
  generationLimit?: number;
  /** Effective limit, computed by the server in responses (not stored). */
  limit?: number;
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
  /** Step that failed and a short technical reason, for the admin queue page. */
  failedStage?: JobStage;
  detail?: string;
  timings?: Timings;
};
export type ImportRow = {
  row: number;
  code: string;
  name: string;
  /** Optional profile columns; once stored they are locked on the recipient form. */
  agencyName?: string;
  agencyCode?: string;
  location?: EventLocation;
  guestType?: GuestType;
  error?: string;
};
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
  /** Event default number of images per employee. */
  generationLimit: number;
};
export type EmployeeInvitation = Invite & { employeeId: string };
