import type { Invite } from "./types";
import { resolveBrand } from "./branding.ts";

export function publishReady(invite: Invite): Invite {
  if (
    !invite.portrait ||
    !invite.preview ||
    !invite.selection ||
    invite.portraitVersion !== invite.sourceVersion
  )
    throw new Error(
      "Ảnh gốc đã đổi hoặc chưa có chân dung hợp lệ. Hãy tạo lại trước khi duyệt.",
    );
  return {
    ...invite,
    issued: {
      backgroundRevision: invite.backgroundRevision,
      branding: resolveBrand(invite.branding, invite.agency),
      theme: invite.theme,
      layoutVersion: invite.layoutVersion,
      name: invite.name,
      agency: invite.agency,
      portrait: invite.portrait,
      portraitSource: invite.portraitSource,
      portraitIdentity: invite.portraitIdentity,
      portraitMatteVersion: invite.portraitMatteVersion,
      background: invite.background,
      card: invite.preview,
      selection: invite.selection,
      demo: !!invite.demo,
      issuedAt: Date.now(),
      sourceVersion: invite.sourceVersion,
      revision: invite.revision,
    },
    updatedAt: Date.now(),
  };
}
