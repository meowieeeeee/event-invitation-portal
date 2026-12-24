/** The invitation layout, shared by the server (which makes every new card) and the browser (which rebuilds
 * older ones). Only canvas calls: no DOM, network or file access, so both draw exactly the same card. */
import { CANVAS_FONT_STACK } from "../shared/fonts/fonts.ts";
import { portraitPlacement, PORTRAIT_AREA } from "./layout.ts";
import type { FaceBounds } from "./face.ts";

export type DrawContext = CanvasRenderingContext2D;
/** Makes a blank canvas and returns its 2D context. */
export type CanvasFactory = (width: number, height: number, readBack?: boolean) => DrawContext;
export type DrawImage = CanvasImageSource & { naturalWidth: number; naturalHeight: number };
export type CardText = { name: string; agencyName: string; agencyCode: string };
export type CardImages = { background: DrawImage; keyVisual: CanvasImageSource & { width: number; height: number }; portrait: DrawImage };

/** Remove only the near-black matte exported in the supplied light-effect art.
 * Keep coloured navy bands and original RGB, unlike a screen blend that washes
 * out the lettering when the background contains bright light beams. */
export function drawGraphic(create: CanvasFactory, image: DrawImage): DrawContext {
  const width = image.naturalWidth, height = image.naturalHeight, ctx = create(width, height, true);
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height), data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const peak = Math.max(data[i]!, data[i+1]!, data[i+2]!);
    if (peak >= 64) continue;
    const edge = Math.max(0, (peak - 24) / 40);
    data[i+3] = Math.round(data[i+3]! * edge * edge * (3 - 2 * edge));
  }
  ctx.putImageData(pixels, 0, 0); return ctx;
}
function writeText(ctx: DrawContext, text: CardText, colour: string) {
  ctx.textAlign = "center"; ctx.fillStyle = colour; ctx.textBaseline = "middle";
  const name = text.name.trim();
  let size = 60;
  do { ctx.font = `500 ${size}px ${CANVAS_FONT_STACK.sans}`; if (ctx.measureText(name).width <= 950) break; size--; } while (size > 28);
  ctx.fillText(name, 540, 336, 950);
  let agencySize = 30;
  // Agency name is optional now; without it the card shows the agency code alone.
  const agency = [text.agencyName.trim(), text.agencyCode.trim()].filter(Boolean).join(" | ");
  do { ctx.font = `400 ${agencySize}px ${CANVAS_FONT_STACK.sans}`; if (ctx.measureText(agency).width <= 950) break; agencySize--; } while (agencySize > 18);
  ctx.fillText(agency, 540, 405, 950);
}
/** `evenText`: outside a browser, Skia thickens white glyphs. Taking the glyph shapes from neutral grey
 * and tinting them white gives the stroke weight guests see in the browser. */
export function drawCard(create: CanvasFactory, { background, keyVisual, portrait }: CardImages, text: CardText, face: FaceBounds | null, { evenText = false } = {}): DrawContext {
  const ctx = create(1080, 1920); ctx.drawImage(background, 0, 0, 1080, 1920);
  if (evenText) {
    const layer = create(1080, 480); writeText(layer, text, "#808080");
    layer.globalCompositeOperation = "source-in"; layer.fillStyle = "#ffffff"; layer.fillRect(0, 0, 1080, 480);
    ctx.drawImage(layer.canvas, 0, 0);
  } else writeText(ctx, text, "#ffffff");

  // Alpha bounds are only a fallback; hand reach must not determine face size.
  const scanWidth = portrait.naturalWidth, scanHeight = portrait.naturalHeight, scan = create(scanWidth, scanHeight, true);
  scan.drawImage(portrait, 0, 0);
  const pixels = scan.getImageData(0, 0, scanWidth, scanHeight).data;
  let left = scanWidth, top = scanHeight, right = 0, bottom = 0;
  for (let y = 0; y < scanHeight; y++) for (let x = 0; x < scanWidth; x++) if (pixels[(y * scanWidth + x) * 4 + 3]! > 20) {
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  if (left >= right || top >= bottom) throw new Error("Chân dung sau tách nền chưa hợp lệ. Lượt tạo không bị trừ.");
  const width = right - left + 1, height = bottom - top + 1;
  const placement = portraitPlacement(scanWidth, scanHeight, face, { left, top, width, height });
  const figure = create(1080, 1920);
  // Guard even faint alpha outside the scanned silhouette: the baked title
  // must remain pixel-identical above this area, regardless of AI framing.
  figure.beginPath(); figure.rect(PORTRAIT_AREA.left, PORTRAIT_AREA.top, PORTRAIT_AREA.width, PORTRAIT_AREA.height); figure.clip();
  figure.drawImage(portrait, placement.x, placement.y, scanWidth * placement.scale, scanHeight * placement.scale);
  figure.globalCompositeOperation = "destination-in";
  const fade = figure.createLinearGradient(0, 1030, 0, 1150); fade.addColorStop(0, "#000"); fade.addColorStop(1, "#0000");
  figure.fillStyle = fade; figure.fillRect(0, 0, 1080, 1920);
  ctx.drawImage(figure.canvas, 0, 0);
  ctx.drawImage(keyVisual, 180, 980, 840, 840 * keyVisual.height / keyVisual.width);
  return ctx;
}

export type Region = readonly [x: number, y: number, width: number, height: number];
/** The provider reads reference images of at most 511 px: one normalized region, scaled down to fit. */
export function drawReference(create: CanvasFactory, image: DrawImage, region?: Region): DrawContext {
  const [x, y, width, height] = region ?? [0, 0, 1, 1];
  const w = image.naturalWidth, h = image.naturalHeight, cropWidth = Math.round(w * width), cropHeight = Math.round(h * height);
  const scale = Math.min(1, 511 / Math.max(cropWidth, cropHeight));
  let source: CanvasImageSource = image;
  if (region) { const crop = create(cropWidth, cropHeight); crop.drawImage(image, w * x, h * y, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight); source = crop.canvas; }
  const ctx = create(Math.max(1, Math.round(cropWidth * scale)), Math.max(1, Math.round(cropHeight * scale)));
  ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return ctx;
}
/** Neckline, chest emblem and fabric of the shirt, without its flat sleeves. */
export const SHIRT_REGION: Region = [.30, .12, .40, .70];
