import type { FaceBounds } from "./face";

export const CAMPAIGN_COMPOSITION_VERSION = 3;
export const CAMPAIGN_LAYOUT_VERSION = 1003;
export const PORTRAIT_AREA = { left: 200, top: 580, width: 680, height: 650 };
// Native 1080x1920 coordinates, calibrated against the supplied client poster.
export function portraitPlacement(width: number, height: number, face: FaceBounds | null, bounds: { left: number; top: number; width: number; height: number }) {
  // A small/partial face detection must never enlarge the whole person. Fit
  // the complete silhouette first, including hats/hair and reaching hands.
  const scale = Math.min(490 / bounds.width, PORTRAIT_AREA.height / bounds.height, face ? 150 / (face.width * width) : Infinity);
  const desiredX = face ? 540 - (face.x + face.width / 2) * width * scale : 540 - (bounds.left + bounds.width / 2) * scale;
  const desiredY = face ? 700 - (face.y + face.height / 2) * height * scale : PORTRAIT_AREA.top - bounds.top * scale;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  return {
    scale,
    x: clamp(desiredX, PORTRAIT_AREA.left - bounds.left * scale, PORTRAIT_AREA.left + PORTRAIT_AREA.width - (bounds.left + bounds.width) * scale),
    y: clamp(desiredY, PORTRAIT_AREA.top - bounds.top * scale, PORTRAIT_AREA.top + PORTRAIT_AREA.height - (bounds.top + bounds.height) * scale),
  };
}
