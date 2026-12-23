import { CANVAS_FONT_STACK, loadCanvasFont } from "../shared/fonts/fonts";
import { canvasBlob, loadImage } from "../activate/image-utils";
import { LOCATIONS, type EventLocation } from "./locations";
import { analyzeFace } from "./face";
import { portraitPlacement, PORTRAIT_AREA } from "./layout";
export { CAMPAIGN_COMPOSITION_VERSION, CAMPAIGN_LAYOUT_VERSION } from "./layout";

const assets = new Map<string, Promise<Blob>>();
const graphics = new Map<string, Promise<Blob>>();
export function campaignAsset(url: string) {
  if (!assets.has(url)) assets.set(url, fetch(url, { signal: AbortSignal.timeout(15_000) }).then(response => {
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Không tải được tài nguyên thiệp. Hãy tải lại trang.");
    return response.blob();
  }).catch(error => { assets.delete(url); throw error; }));
  return assets.get(url)!;
}
/** Remove only the near-black matte exported in the supplied light-effect art.
 * Keep coloured navy bands and original RGB, unlike a screen blend that washes
 * out the lettering when the background contains bright light beams. */
export function campaignGraphic(url: string) {
  if (!graphics.has(url)) graphics.set(url, (async () => {
    const image = await loadImage(await campaignAsset(url)), canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!; ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const peak = Math.max(pixels.data[i], pixels.data[i+1], pixels.data[i+2]);
      if (peak >= 64) continue;
      const edge = Math.max(0, (peak - 24) / 40);
      pixels.data[i+3] = Math.round(pixels.data[i+3] * edge * edge * (3 - 2 * edge));
    }
    ctx.putImageData(pixels, 0, 0); return canvasBlob(canvas);
  })().catch(error => { graphics.delete(url); throw error; }));
  return graphics.get(url)!;
}
/** Best effort: a failure here is reported when the card is composed. */
export function preloadComposition(location: EventLocation) {
  void campaignAsset(LOCATIONS[location].background).catch(() => {});
  void campaignGraphic(LOCATIONS[location].keyVisual).catch(() => {});
}
export async function composeInvitation(input: { location: EventLocation; name: string; agencyName: string; agencyCode: string; portrait: Blob }) {
  // fonts.ready alone does not load a face first used by an offscreen canvas.
  // Otherwise the first PNG can use a fallback font and differ after a reload.
  await Promise.all([
    loadCanvasFont("sans", input.name),
    loadCanvasFont("sans", `${input.agencyName} | ${input.agencyCode}`),
  ]);
  await document.fonts.ready;
  const location = LOCATIONS[input.location];
  const background = await campaignAsset(location.background);
  const [bg, kv, portrait, analysis] = await Promise.all([loadImage(background), campaignGraphic(location.keyVisual).then(loadImage), loadImage(input.portrait), analyzeFace(input.portrait)]);
  const canvas = document.createElement("canvas"); canvas.width = 1080; canvas.height = 1920;
  const ctx = canvas.getContext("2d")!; ctx.drawImage(bg, 0, 0, 1080, 1920);
  ctx.textAlign = "center"; ctx.fillStyle = "#ffffff"; ctx.textBaseline = "middle";
  const name = input.name.trim();
  let size = 60;
  do { ctx.font = `500 ${size}px ${CANVAS_FONT_STACK.sans}`; if (ctx.measureText(name).width <= 950) break; size--; } while (size > 28);
  ctx.fillText(name, 540, 336, 950);
  let agencySize = 30;
  // Agency name is optional now; without it the card shows the agency code alone.
  const agency = [input.agencyName.trim(), input.agencyCode.trim()].filter(Boolean).join(" | ");
  do { ctx.font = `400 ${agencySize}px ${CANVAS_FONT_STACK.sans}`; if (ctx.measureText(agency).width <= 950) break; agencySize--; } while (agencySize > 18);
  ctx.fillText(agency, 540, 405, 950);

  // Alpha bounds are only a fallback; hand reach must not determine face size.
  const scan = document.createElement("canvas"); scan.width = portrait.naturalWidth; scan.height = portrait.naturalHeight;
  const sc = scan.getContext("2d", { willReadFrequently: true })!; sc.drawImage(portrait, 0, 0);
  const pixels = sc.getImageData(0, 0, scan.width, scan.height).data;
  let left = scan.width, top = scan.height, right = 0, bottom = 0;
  for (let y = 0; y < scan.height; y++) for (let x = 0; x < scan.width; x++) if (pixels[(y * scan.width + x) * 4 + 3] > 20) {
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  if (left >= right || top >= bottom) throw new Error("Chân dung sau tách nền chưa hợp lệ. Lượt tạo không bị trừ.");
  const width = right - left + 1, height = bottom - top + 1;
  const placement = portraitPlacement(scan.width, scan.height, analysis.face, { left, top, width, height });
  const figure = document.createElement("canvas"); figure.width = 1080; figure.height = 1920;
  const fg = figure.getContext("2d")!;
  // Guard even faint alpha outside the scanned silhouette: the baked title
  // must remain pixel-identical above this area, regardless of AI framing.
  fg.beginPath(); fg.rect(PORTRAIT_AREA.left, PORTRAIT_AREA.top, PORTRAIT_AREA.width, PORTRAIT_AREA.height); fg.clip();
  fg.drawImage(portrait, placement.x, placement.y, scan.width * placement.scale, scan.height * placement.scale);
  fg.globalCompositeOperation = "destination-in";
  const fade = fg.createLinearGradient(0, 1030, 0, 1150); fade.addColorStop(0, "#000"); fade.addColorStop(1, "#0000");
  fg.fillStyle = fade; fg.fillRect(0, 0, 1080, 1920);
  ctx.drawImage(figure, 0, 0);
  ctx.drawImage(kv, 180, 980, 840, 840 * kv.naturalHeight / kv.naturalWidth);
  return { card: await canvasBlob(canvas), background };
}
