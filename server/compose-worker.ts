/** Worker thread that draws invitation cards and AI reference images, off the main event loop. */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import { drawCard, drawGraphic, drawReference, SHIRT_REGION, type CanvasFactory, type DrawContext, type DrawImage } from "../src/campaign/draw.ts";
import { CAMPAIGN_ASSETS, LOCATIONS } from "../src/campaign/locations.ts";
import { HAND_REGIONS, POSE_REFERENCES } from "../src/activate/pose-assets.ts";
import { FONT_FAMILY } from "../src/shared/fonts/fonts.ts";
import type { ComposeReply, ComposeRequest } from "./composer.ts";

const root = String(workerData.root);
/** Same files the site serves: public/ in development, dist/ in the image. */
const site = [resolve(root, "public"), resolve(root, "dist")].find(folder => existsSync(join(folder, "fonts")));
if (!site) throw new Error("Thiếu thư mục public/ hoặc dist/ để ghép thư mời.");
if (!GlobalFonts.registerFromPath(join(site, "fonts/manulife-jh-sans-regular.ttf"), FONT_FAMILY.sans)) throw new Error("Không nạp được font thư mời.");

// Skia implements the browser's 2D canvas; the two type definitions differ only in DOM-specific members.
const create: CanvasFactory = (width, height) => createCanvas(width, height).getContext("2d") as unknown as DrawContext;
const asImage = (image: Awaited<ReturnType<typeof loadImage>>) => image as unknown as DrawImage;
const encode = (ctx: DrawContext) => (ctx as unknown as SKRSContext2D).canvas.encode("png");
/** Site artwork never changes while the server runs: decode it once. */
const cache = new Map<string, Promise<unknown>>();
function once<T>(key: string, make: () => Promise<T>): Promise<T> {
  let value = cache.get(key) as Promise<T> | undefined;
  if (!value) { value = make(); cache.set(key, value); value.catch(() => cache.delete(key)); }
  return value;
}
const artwork = (url: string) => once(url, async () => asImage(await loadImage(await readFile(join(site, decodeURIComponent(url))))));

async function handle(request: ComposeRequest): Promise<Uint8Array[]> {
  if (request.kind === "references") {
    const pose = await artwork(POSE_REFERENCES[request.pose]), shirt = await artwork(CAMPAIGN_ASSETS.shirt);
    return Promise.all([drawReference(create, shirt, SHIRT_REGION), drawReference(create, pose), drawReference(create, pose, HAND_REGIONS[request.pose])].map(encode));
  }
  const place = LOCATIONS[request.location];
  const [background, keyVisual, portrait] = await Promise.all([artwork(place.background),
    once(`graphic:${place.keyVisual}`, async () => drawGraphic(create, await artwork(place.keyVisual)).canvas),
    loadImage(Buffer.from(request.portrait)).then(asImage)]);
  return [await encode(drawCard(create, { background, keyVisual, portrait }, request, request.face, { evenText: true }))];
}
parentPort!.on("message", ({ id, request }: { id: number; request: ComposeRequest }) => {
  handle(request).then((images): ComposeReply => ({ id, images }), (error): ComposeReply => ({ id, error: error instanceof Error ? error.message : String(error) }))
    .then(reply => parentPort!.postMessage(reply));
});
