import { assetOf, hydrate } from "../activate/data-client";
import type { EmployeeInvitation } from "../activate/employees/types";

/** What the result screen needs from a saved invitation: one image, not all six. */
export type InvitationCard = {
  id: string; name: string; location?: NonNullable<EmployeeInvitation["campaign"]>["location"];
  /** Light copy for the screen, and the full PNG to download or share. */
  preview: string; full: string;
  /** The guest's photo, downloaded only when they create another invitation. */
  original: () => Promise<Blob>;
};
/** A finished card as uploaded. The background is a fixed file of the site, already drawn into `preview`: it is not sent again. */
export type FinishedInvitation = Omit<EmployeeInvitation, "background">;
export type InvitationThumbnail = { id: string; name: string; thumbnail: string; full: string };

/** `record` may hold blobs or references to saved images. */
export function toCard(record: FinishedInvitation): InvitationCard {
  const asset = assetOf(record.issued?.card ?? record.preview);
  if (!asset) throw new Error("Không tìm thấy ảnh thư mời. Hãy thử lại.");
  const full = `/api/assets/${asset.$asset}`;
  return { id: record.id, name: record.name, location: record.campaign?.location, preview: `${full}/preview`, full, original: () => hydrate(record.original) };
}
export function toThumbnail(record: EmployeeInvitation): InvitationThumbnail | undefined {
  const asset = assetOf(record.preview); if (!asset) return undefined;
  const full = `/api/assets/${asset.$asset}`;
  return { id: record.id, name: record.name, thumbnail: `${full}/thumbnail`, full };
}
