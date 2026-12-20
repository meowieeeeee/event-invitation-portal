import { publishReady } from "./publication";
export { publishReady } from "./publication";
import { drawPortraitInScene } from "./portrait-scene";
import { cutoutGeneratedPortrait } from "./portrait-cutout";
import { CAMPAIGN, type Invite, type PortraitResult, type SessionAI } from "./types";
import { cover, loadImage, canvasBlob, resolveInvitationBackground } from "./images";
import { getInvite, saveInvite, getEventConfiguration } from "./db";
import {
  themeForBackground,
  resolveBrand,
  withKnownLogo,
  DESIGN_VERSION,
  QR_FREE_LAYOUT_VERSION,
  PORTRAIT_MATTE_VERSION,
} from "./design";

export function qrPayload(code: string) {
  return JSON.stringify({ v: 2, event: CAMPAIGN.id, invitation: code });
}
export function invitationURL(id: string) {
  return `${window.location.origin}/invitations/${encodeURIComponent(id)}`;
}
function fittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
  fontSize: number,
  color: string,
  weight = 500,
) {
  let size = fontSize;
  do {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (ctx.measureText(text).width <= width) break;
    size--;
  } while (size > 15);
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.fillText(text, x, y, width);
}
// Be Vietnam Pro: thiết kế riêng cho tiếng Việt, dấu rõ và đậm nét ở cỡ lớn.
const FONT = '"Be Vietnam Pro", Arial, sans-serif';
async function loadFonts(text: string) {
  try {
    await Promise.all(
      ["800", "700", "600"].map((spec) =>
        document.fonts.load(`${spec} 40px "Be Vietnam Pro"`, text),
      ),
    );
  } catch {
    // Không tải được font thì canvas tự dùng Arial.
  }
}
// Chia tên thành tối đa 2 dòng vừa bề rộng; trả về các dòng, cỡ chữ và khoảng cách dòng.
function measureName(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  maxSize: number,
) {
  let size = Math.round(maxSize),
    lines: string[] = [];
  const minimum = Math.max(10, Math.min(22, Math.round(maxSize * 0.65)));
  while (size >= minimum) {
    ctx.font = `800 ${size}px ${FONT}`;
    lines = [""];
    for (const word of text.trim().split(/\s+/)) {
      const i = lines.length - 1,
        next = `${lines[i]}${lines[i] ? " " : ""}${word}`;
      if (ctx.measureText(next).width > width && lines[i]) lines.push(word);
      else lines[i] = next;
    }
    if (
      lines.length <= 2 &&
      lines.every((l) => ctx.measureText(l).width <= width)
    )
      break;
    size--;
  }
  const visible =
    lines.length > 2 ? [lines[0], lines.slice(1).join(" ")] : lines;
  return { lines: visible, size, gap: Math.round(size * 1.12) };
}
// Vẽ các dòng tên căn giữa tại cx; `bottom` là đường chân của dòng cuối.
function drawName(
  ctx: CanvasRenderingContext2D,
  info: ReturnType<typeof measureName>,
  cx: number,
  bottom: number,
  width: number,
  color: string,
  glow: string,
) {
  ctx.save();
  ctx.font = `800 ${info.size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.shadowColor = glow + "cc";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 2;
  info.lines.forEach((line, i) =>
    ctx.fillText(
      line,
      cx,
      bottom - (info.lines.length - 1 - i) * info.gap,
      width,
    ),
  );
  ctx.restore();
}
export async function renderCard(
  invite: Pick<
    Invite,
    | "name"
    | "agency"
    | "background"
    | "portrait"
    | "demo"
    | "branding"
    | "theme"
  >,
): Promise<Blob> {
  if (!invite.portrait)
    throw new Error("Cần tạo chân dung trước khi dựng thiệp.");
  const brand = resolveBrand(invite.branding, invite.agency),
    theme = invite.theme ?? (await themeForBackground(invite.background));
  const [background, portrait, logo] = await Promise.all([
    loadImage(invite.background),
    loadImage(invite.portrait),
    brand.logo ? loadImage(brand.logo) : Promise.resolve(undefined),
  ]);
  await loadFonts(
    `${invite.name} ${invite.agency} TRÂN TRỌNG KÍNH MỜI ăâêôơưđ`,
  );
  // Kích thước thiệp theo đúng tỉ lệ ảnh nền (chỉ giới hạn các tỉ lệ cực đoan để bố cục không vỡ).
  const aspect = Math.min(
    2.4,
    Math.max(0.45, background.naturalWidth / background.naturalHeight),
  );
  const LONG = 1600;
  const W = aspect >= 1 ? LONG : Math.round(LONG * aspect),
    H = aspect >= 1 ? Math.round(LONG / aspect) : LONG;
  // Ảnh dọc: chân dung phía trên tên; ảnh ngang: chân dung trái, tên phải.
  const tall = H / W >= 1.2;
  const u = tall ? W / 1080 : Math.min(H / 560, W / 1300);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  // Ảnh nền gốc, không phủ lớp màu tối.
  cover(ctx, background, 0, 0, W, H);

  // --- Bố cục: vùng chân dung, cột chữ ---
  let box: { x: number; y: number; w: number; h: number };
  let cx: number, colW: number;
  let nameBottom: number, nameInfo: ReturnType<typeof measureName>;
  let inviteY: number;
  if (tall) {
    colW = W * 0.82;
    cx = W / 2;
    nameInfo = measureName(ctx, invite.name, colW, 60 * u);
    nameBottom = H - 70 * u;
    inviteY =
      nameBottom -
      (nameInfo.lines.length - 1) * nameInfo.gap -
      nameInfo.size * 0.8 -
      22 * u;
    // Reserve the upper 28% for the headline and tagline baked into the background.
    const top = H * 0.28;
    box = {
      x: W * 0.055,
      y: top,
      w: W * 0.89,
      h: Math.max(H * 0.25, nameBottom - 108 * u - top),
    };
  } else {
    colW = W * 0.43;
    cx = W * 0.745;
    nameInfo = measureName(ctx, invite.name, colW, 58 * u);
    const nameBlock =
      nameInfo.size * 0.85 + (nameInfo.lines.length - 1) * nameInfo.gap;
    const total = 24 * u + 22 * u + nameBlock;
    const top = Math.max(H * 0.22, (H - total) / 2);
    inviteY = top + 24 * u;
    nameBottom = inviteY + 22 * u + nameBlock;
    box = { x: W * 0.04, y: H * 0.1, w: W * 0.46, h: H * 0.88 };
  }

  drawPortraitInScene(ctx, portrait, box);

  // --- Chữ và logo ---
  const mid = (
    text: string,
    y: number,
    size: number,
    color: string,
    weight = 600,
    spacing = 0,
  ) => {
    let sz = size;
    ctx.save();
    ctx.letterSpacing = `${spacing}px`;
    do {
      ctx.font = `${weight} ${sz}px ${FONT}`;
      if (ctx.measureText(text).width <= colW) break;
      sz--;
    } while (sz > 12);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.shadowColor = theme.shade + "cc";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 1;
    // letterSpacing thêm khoảng trống sau chữ cuối; bù lại để căn giữa đúng.
    ctx.fillText(text, cx + spacing / 2, y, colW);
    ctx.restore();
  };
  mid("TRÂN TRỌNG KÍNH MỜI", inviteY, 24 * u, theme.text, 600, 4 * u);
  drawName(ctx, nameInfo, cx, nameBottom, colW, theme.text, theme.shade);
  // Existing records may still have a company lockup. New cards leave it empty.
  if (brand.company || logo) {
    // Company lockup in the top-right safe area, separate from the recipient.
    const inset = Math.round(Math.min(W, H) * 0.04);
    const brandWidth = W * (tall ? 0.43 : 0.38);
    const logoRatio = logo ? logo.naturalWidth / logo.naturalHeight : 1;
    const logoW = logo ? Math.min(brandWidth * 0.32, 42 * u * logoRatio) : 0;
    const logoH = logo ? logoW / logoRatio : 0;
    const textWidth = brandWidth - (logo ? logoW + 24 * u : 0);
    const info = measureName(ctx, brand.company, textWidth, 28 * u);
    ctx.save();
    ctx.font = `800 ${info.size}px ${FONT}`;
    const companyW = Math.min(
      textWidth,
      Math.max(0, ...info.lines.map((line) => ctx.measureText(line).width)),
    );
    ctx.restore();
    const lockupH = Math.max(
      logoH + (logo ? 12 * u : 0),
      info.gap * info.lines.length,
    );
    const right = W - inset;
    // Choose lettering against the actual corner, rather than a global palette.
    const corner = ctx.getImageData(
      Math.round(right - brandWidth),
      inset,
      Math.max(1, Math.round(brandWidth)),
      Math.max(1, Math.round(lockupH)),
    );
    let brightness = 0;
    for (let i = 0; i < corner.data.length; i += 4)
      brightness +=
        corner.data[i] * 0.2126 +
        corner.data[i + 1] * 0.7152 +
        corner.data[i + 2] * 0.0722;
    const lightCorner = brightness / (corner.data.length / 4) > 155;
    ctx.save();
    ctx.fillStyle = lightCorner ? theme.shade : theme.text;
    ctx.font = `800 ${info.size}px ${FONT}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.shadowColor = lightCorner ? "#ffffffcc" : "#000000cc";
    ctx.shadowBlur = 5 * u;
    info.lines.forEach((line, i) =>
      ctx.fillText(
        line,
        right,
        inset + lockupH / 2 + (i - (info.lines.length - 1) / 2) * info.gap,
        textWidth,
      ),
    );
    ctx.restore();
    if (logo) {
      const lx = right - companyW - 24 * u - logoW,
        ly = inset + (lockupH - logoH) / 2;
      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.94)";
      ctx.beginPath();
      ctx.roundRect(
        lx - 6 * u,
        ly - 6 * u,
        logoW + 12 * u,
        logoH + 12 * u,
        5 * u,
      );
      ctx.fill();
      ctx.drawImage(logo, lx, ly, logoW, logoH);
      ctx.restore();
    }
  }
  if (invite.demo)
    fittedText(
      ctx,
      "CHÂN DUNG DEMO",
      24 * u,
      H - 16 * u,
      400 * u,
      16 * u,
      theme.muted,
    );
  return canvasBlob(canvas);
}
const upgrades = new Map<string, Promise<Invite>>();
/** Rebuild local matte/card pixels, preserving generation, selection and RSVP metadata. */
export async function repairCardImages<T extends Invite>(invite: T, configuration?: SessionAI): Promise<T> {
  const settings = configuration ?? (await getEventConfiguration()).settings;
  const backgroundChanged = !!settings?.backgroundRevision && invite.backgroundRevision !== settings.backgroundRevision;
  const issuedBackgroundChanged = !!settings?.backgroundRevision && !!invite.issued && invite.issued.backgroundRevision !== settings.backgroundRevision;
  let next = invite;
  const background = backgroundChanged || issuedBackgroundChanged ? await resolveInvitationBackground(settings!) : undefined;
  const theme = background ? await themeForBackground(background) : undefined;
  if (backgroundChanged) next = { ...next, background: background!, theme, backgroundRevision: settings!.backgroundRevision };
  const repairPortrait = !!invite.portrait && invite.portraitMatteVersion !== PORTRAIT_MATTE_VERSION;
  if (repairPortrait) {
    next = { ...next, portrait: await cutoutGeneratedPortrait(invite.portraitSource ?? invite.portrait!, !!invite.demo), portraitMatteVersion: PORTRAIT_MATTE_VERSION };
  }
  if (next.portrait && (backgroundChanged || repairPortrait || !next.preview || (next.layoutVersion ?? 0) < QR_FREE_LAYOUT_VERSION)) {
    next = { ...next, preview: await renderCard(next), layoutVersion: DESIGN_VERSION };
  }
  const issued = invite.issued;
  if (issued && (issuedBackgroundChanged || issued.portraitMatteVersion !== PORTRAIT_MATTE_VERSION || (issued.layoutVersion ?? 0) < QR_FREE_LAYOUT_VERSION)) {
    // An older published selection may differ from the current draft. Never
    // replace it with the draft's AI source unless both source/revision match.
    const source = issued.portraitSource ?? (issued.revision === invite.revision && issued.sourceVersion === invite.portraitVersion ? invite.portraitSource : undefined);
    const clean = { ...issued, portrait: issued.portraitMatteVersion !== PORTRAIT_MATTE_VERSION ? await cutoutGeneratedPortrait(source ?? issued.portrait, issued.selection.model === "demo") : issued.portrait,
      portraitSource: source, portraitMatteVersion: PORTRAIT_MATTE_VERSION, layoutVersion: DESIGN_VERSION,
      ...(issuedBackgroundChanged ? { background: background!, theme, backgroundRevision: settings!.backgroundRevision } : {}) };
    next = { ...next, issued: { ...clean, card: await renderCard(clean) } };
  }
  return next;
}
function hasCurrentDesign(invite: Invite) {
  return (
    invite.layoutVersion === DESIGN_VERSION &&
    (!invite.issued || ((invite.issued.layoutVersion ?? 0) >= QR_FREE_LAYOUT_VERSION && invite.issued.portraitMatteVersion === PORTRAIT_MATTE_VERSION)) &&
    (!invite.portrait ||
      invite.portraitMatteVersion === PORTRAIT_MATTE_VERSION)
  );
}
export async function upgradeInviteDesign(invite: Invite): Promise<Invite> {
  if (hasCurrentDesign(invite) || !invite.portrait) return invite;
  let pending = upgrades.get(invite.id);
  if (pending) return pending;
  pending = (async () => {
    const current = (await getInvite(invite.id)) ?? invite;
    if (hasCurrentDesign(current)) return current;
    const repaired = await repairCardImages(current);
    const next = {
      ...repaired,
      branding: await withKnownLogo(current.branding, current.agency),
      theme: await themeForBackground(current.background),
      layoutVersion: DESIGN_VERSION,
      revision: current.revision + 1,
    };
    next.preview = await renderCard(next);
    await saveInvite(next);
    return next;
  })();
  upgrades.set(invite.id, pending);
  try {
    return await pending;
  } finally {
    upgrades.delete(invite.id);
  }
}
export async function withPortrait(
  invite: Invite,
  result: PortraitResult,
): Promise<Invite> {
  const next = {
    ...invite,
    portrait: await cutoutGeneratedPortrait(result.blob, result.demo),
    portraitSource: result.demo ? undefined : result.blob,
    portraitMatteVersion: PORTRAIT_MATTE_VERSION,
    branding: await withKnownLogo(invite.branding, invite.agency),
    theme: await themeForBackground(invite.background),
    layoutVersion: DESIGN_VERSION,
    selection: result.selection,
    demo: result.demo,
    portraitVersion: invite.sourceVersion,
    revision: invite.revision + 1,
    updatedAt: Date.now(),
  };
  return { ...next, preview: await renderCard(next) };
}
export async function publishInvite(invite: Invite) {
  const next = publishReady(invite);
  await saveInvite(next);
  return next;
}
