import { dataCall } from "./data-client";
import type { Invite, SessionAI } from "./types";

/** Persist rebuilt card pixels with a version check; never replace RSVP/selection metadata. */
export async function repairStoredInvitation<T extends Invite>(image: T, configuration?: SessionAI, retries = 0): Promise<T> {
  const { repairCardImages } = await import("./render");
  const clean = await repairCardImages(image, configuration);
  if (clean === image) return image;
  const result = await dataCall<{ saved: boolean; record: T }>("invitations/repair", { id: image.id, version: (image as T & { _version?: number })._version, record: clean });
  if (!result) return clean;
  if (result.saved) return result.record;
  if (retries >= 4) throw new Error("Thiệp đang được cập nhật. Hãy mở lại sau giây lát.");
  return repairStoredInvitation(result.record, undefined, retries + 1);
}
