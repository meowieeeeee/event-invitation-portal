import { PORTRAIT_MATTE_VERSION } from "../activate/design";
import { cutoutGeneratedPortrait } from "../activate/portrait-cutout";
import type { EventLocation } from "./locations";
import { printedAgency } from "./guest-type";
import { rawDataCall, recordCall, retryConnection } from "../activate/data-client";
import { toCard, toThumbnail, type FinishedInvitation, type InvitationCard, type InvitationThumbnail } from "./saved-card";
import type { DashboardSnapshot, Employee, EmployeeImport, EmployeeInvitation, GenerationAttempt, ImportRow } from "../activate/employees/types";
import { CAMPAIGN_COMPOSITION_VERSION, composeInvitation } from "./composition";
import { AttemptLogSchema, type AttemptQuery } from "./attempt-log";
import { QueueStatusSchema } from "./queue-status";
import type { ClearedData } from "./clear-data";
import type { DeletedEmployee, DeleteEmployeeRequest } from "./delete-employee";
import { z } from "zod";

const repairs = new Map<string, Promise<EmployeeInvitation>>();
const needsMatteRepair = (record: EmployeeInvitation) => !!record.portraitSource && (record.portraitMatteVersion ?? 0) < PORTRAIT_MATTE_VERSION;
const outdated = (record: EmployeeInvitation) => !!record.campaign && !!record.portrait && (record.campaign.version < CAMPAIGN_COMPOSITION_VERSION || needsMatteRepair(record));
/** Older cards still take the full download below, once, to be rebuilt. */
const current = async (record: EmployeeInvitation) => outdated(record) ? await invitation(record.id) ?? record : record;
async function card(id: string): Promise<InvitationCard | undefined> {
  const record = await recordCall("invitations/get", { id }) as EmployeeInvitation | undefined;
  return record && toCard(await current(record));
}
async function thumbnails(employeeId: string): Promise<InvitationThumbnail[]> {
  const records = await recordCall("employees/images", { employeeId }) as EmployeeInvitation[];
  return (await Promise.all(records.map(current))).flatMap(record => toThumbnail(record) ?? []);
}
/** Every image of one invitation. Screens should use `card` or `thumbnails`. */
async function invitation(id: string) {
  const record = await rawDataCall<(EmployeeInvitation & { _version: number }) | undefined>("invitations/get", { id });
  if (!record?.campaign || (record.campaign.version >= CAMPAIGN_COMPOSITION_VERSION && !needsMatteRepair(record)) || !record.portrait) return record;
  const key = `${id}:${record._version}`;
  if (!repairs.has(key)) repairs.set(key, (async () => {
    const repairMatte = needsMatteRepair(record);
    const portrait = repairMatte ? await cutoutGeneratedPortrait(record.portraitSource!) : record.portrait!;
    const { card } = await composeInvitation({ location: record.campaign!.location, name: record.name, ...printedAgency(record.campaign!.guestType, record.agency, record.campaign!.agencyCode), portrait });
    const result = await rawDataCall<{ record: EmployeeInvitation }>("campaign/recompose", { id, version: record._version, compositionVersion: CAMPAIGN_COMPOSITION_VERSION, card, ...(repairMatte ? { portrait, matteVersion: PORTRAIT_MATTE_VERSION } : {}) });
    return result.record;
  })().catch(() => record).finally(() => repairs.delete(key)));
  return repairs.get(key)!;
}

export type PortalSession = { admin: boolean; employee?: Employee };
/** Error from the portal API, keeping the machine-readable `code` the server may attach. */
export class PortalError extends Error {
  constructor(message: string, readonly code?: string) { super(message); this.name = "PortalError"; }
}
const ErrorBodySchema = z.object({ error: z.string().optional(), code: z.string().max(64).optional() }).catch({});
export async function authRequest(path: string, body?: unknown): Promise<PortalSession> {
  const response = await fetch(`/api/auth/${path}`, {
    method: body === undefined ? "GET" : "POST", cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = ErrorBodySchema.parse(result);
    throw new PortalError(failure.error || "Chưa kết nối được máy chủ. Hãy thử lại.", failure.code);
  }
  return result;
}
/** Admin-only read endpoints. The payload is validated at the boundary. */
async function adminRead<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try { response = await fetch(`/api/admin/${path}`, { cache: "no-store", signal }); }
  catch (error) { if (signal?.aborted) throw error; throw new Error("Không kết nối được máy chủ để đọc hàng chờ."); }
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(ErrorBodySchema.parse(body ?? {}).error || "Chưa đọc được hàng chờ. Hãy thử lại.");
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new Error("Máy chủ trả dữ liệu hàng chờ chưa hợp lệ.");
  return parsed.data;
}

export const portal = {
  queue: (signal?: AbortSignal) => adminRead("queue", QueueStatusSchema, signal),
  attempts: ({ status, q, page }: AttemptQuery, signal?: AbortSignal) => adminRead(`attempts?${new URLSearchParams({ status, q, page: String(page) })}`, AttemptLogSchema, signal),
  session: () => authRequest("session"),
  login: (role: "admin" | "employee", username: string, password: string) => authRequest(role, { username, password }),
  logout: (role: "admin" | "employee") => authRequest("logout", { role }),
  dashboard: () => rawDataCall<DashboardSnapshot>("employees/dashboard"),
  setDefaultLimit: (limit: number) => rawDataCall<number>("settings/generation-limit", { limit }),
  /** `null` returns the employee to the event default. */
  setEmployeeLimit: (employeeId: string, limit: number | null) => rawDataCall<Employee>("employees/limit", { employeeId, limit }),
  deleteEmployee: (request: DeleteEmployeeRequest) => rawDataCall<DeletedEmployee>("employees/delete", request),
  /** Removes every employee, card, image and import. Event settings stay. */
  clearData: (password: string) => rawDataCall<ClearedData>("employees/clear", { password }),
  import: (rows: ImportRow[], filename: string, password: string) => rawDataCall<EmployeeImport>("employees/import", { rows, filename, password }),
  employee: async (id: string) => (await rawDataCall<{ employee: Employee }>("employees/snapshot", { id })).employee,
  invitation,
  select: (employeeId: string, invitationId: string) => rawDataCall("employees/select", { employeeId, invitationId }),
  card,
  thumbnails,
  reserve: (employeeId: string, requestId: string, registration: { name: string; agencyName: string; agencyCode: string; location?: EventLocation }) => rawDataCall<{ attempt: GenerationAttempt; reused: boolean; employee: Employee }>("attempts/reserve", { employeeId, requestId, registration }),
  renew: (id: string) => rawDataCall("attempts/renew", { id }),
  fail: (id: string, error: string) => rawDataCall("attempts/fail", { id, error }),
  /** Safe to repeat: a second upload of a finished attempt changes nothing. Uploads every image of the card; stays below the reverse proxy's 300 s limit. */
  complete: (id: string, invitation: FinishedInvitation) => retryConnection(() => rawDataCall("attempts/complete", { id, invitation }, 280_000)),
};
