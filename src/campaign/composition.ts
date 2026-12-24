import { loadCanvasFont } from "../shared/fonts/fonts";
import { canvasBlob, loadImage } from "../activate/image-utils";
import { LOCATIONS, type EventLocation } from "./locations";
import { analyzeFace } from "./face";
import { drawCard, drawGraphic, type CanvasFactory } from "./draw";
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
const browserCanvas: CanvasFactory = (width, height, readBack = false) => {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  return canvas.getContext("2d", { willReadFrequently: readBack })!;
};
export function campaignGraphic(url: string) {
  if (!graphics.has(url)) graphics.set(url, (async () => canvasBlob(drawGraphic(browserCanvas, await loadImage(await campaignAsset(url))).canvas))()
    .catch(error => { graphics.delete(url); throw error; }));
  return graphics.get(url)!;
}
/** Rebuilds an older card in the browser. New cards are made on the server with the same drawing code. */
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
  const [bg, keyVisual, portrait, analysis] = await Promise.all([loadImage(background), campaignGraphic(location.keyVisual).then(loadImage), loadImage(input.portrait), analyzeFace(input.portrait)]);
  const ctx = drawCard(browserCanvas, { background: bg, keyVisual, portrait }, input, analysis.face);
  return { card: await canvasBlob(ctx.canvas), background };
}
