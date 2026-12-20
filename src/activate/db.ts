import { dataCall } from "./data-client";
import { repairStoredInvitation } from "./invitation-storage";
import type { Invite, LedState, LedSnapshot, PublicSettings, LedBackgroundMedia, SessionAI } from "./types";

const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("activate-data-v1");
export function changed() { window.dispatchEvent(new Event("activate-data")); channel?.postMessage("changed"); }
if (channel) channel.onmessage = () => window.dispatchEvent(new Event("activate-data"));
export async function getInvite(id: string): Promise<Invite | undefined> {
  const image = await dataCall<Invite | undefined>("invitations/get", { id });
  return image ? repairStoredInvitation(image) : undefined;
}
export function getEventConfiguration(revision?: string): Promise<{ revision: string; settings?: SessionAI }> {
  return dataCall("configuration/get", { revision });
}
export async function saveEventConfiguration(settings: SessionAI) { await dataCall("configuration/save", { settings }); changed(); }
export async function saveInvitationBackground(background?: Blob) { await dataCall("configuration/background/save", { background }); changed(); }
export function getLedBackground(revision?: string): Promise<{ revision: string; background?: LedBackgroundMedia }> {
  return dataCall("led/background/get", { revision });
}
export async function saveLedBackground(background?: LedBackgroundMedia) { await dataCall("led/background/save", { background }); changed(); }
export async function listInvites(): Promise<Invite[]> {
  const [images, config] = await Promise.all([dataCall<Invite[]>("invitations/list"), getEventConfiguration()]);
  return Promise.all(images.map(image => repairStoredInvitation(image, config.settings)));
}
export async function findByCode(code: string): Promise<Invite | undefined> {
  const image = await dataCall<Invite | undefined>("invitations/find", { code });
  return image ? repairStoredInvitation(image) : undefined;
}
export async function saveInvite(record: Invite) { await dataCall("invitations/save", { record }); changed(); }
export async function patchInvite(id: string, patch: Partial<Invite>): Promise<Invite> {
  const next = await dataCall<Invite>("invitations/patch", { id, patch }); changed(); return next;
}
export function getLed(): Promise<LedState | undefined> { return dataCall("led/get"); }
export async function saveLed(value: LedState) { await dataCall("led/save", { value }); }
export function enqueueLed(invitationId: string, settings: PublicSettings): Promise<LedState> { return dataCall("led/enqueue", { invitationId, settings }); }
export function getLedSnapshot(): Promise<LedSnapshot> { return dataCall("led/snapshot"); }
export function confirmLed(id: string, error?: string): Promise<LedSnapshot | undefined> { return dataCall("led/confirm", { id, error }); }
