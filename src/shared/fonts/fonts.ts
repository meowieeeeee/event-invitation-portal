/** Tên family phải khớp với @font-face trong fonts.css. */
export const FONT_FAMILY = {
  sans: "Manulife JH Sans",
  serif: "Manulife JH Serif",
} as const;

export type FontKind = keyof typeof FONT_FAMILY;

/** Font stack dùng cho canvas (ctx.font không đọc được CSS variable). */
export const CANVAS_FONT_STACK: Readonly<Record<FontKind, string>> = {
  sans: `"${FONT_FAMILY.sans}", Arial, sans-serif`,
  serif: `"${FONT_FAMILY.serif}", Georgia, serif`,
};

/**
 * Nạp font trước khi vẽ lên canvas offscreen: document.fonts.ready không tự
 * tải một face chỉ được canvas dùng, nên lần vẽ đầu có thể bị fallback.
 * Lỗi tải font không chặn việc vẽ — canvas sẽ dùng font dự phòng.
 */
export async function loadCanvasFont(
  kind: FontKind,
  text: string,
  style: "normal" | "italic" = kind === "serif" ? "italic" : "normal",
): Promise<void> {
  try {
    await document.fonts.load(`${style} 400 40px "${FONT_FAMILY[kind]}"`, text);
  } catch (error) {
    console.warn(`[fonts] Không tải được "${FONT_FAMILY[kind]}", dùng font dự phòng.`, error);
  }
}
