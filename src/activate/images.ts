import { loadImage, canvasBlob, cover } from "./image-utils";
import type { SessionAI } from "./types";
export { loadImage, canvasBlob, cover, download } from "./image-utils";
const MB = 1024 * 1024;
export const MAX_IMAGE_SIZE = 5 * MB;
/** Guest portrait. Must stay below the 20 MB body limit of /api/portrait/analyze. */
export const MAX_PORTRAIT_SIZE = 15 * MB;
export async function validateImage(file: File, maxSize: number = MAX_IMAGE_SIZE): Promise<Blob> {
  if (
    !["image/jpeg", "image/png"].includes(file.type) ||
    !/\.(png|jpe?g)$/i.test(file.name)
  )
    throw new Error("Chỉ nhận ảnh JPG hoặc PNG.");
  if (file.size > maxSize)
    throw new Error(`Ảnh vượt quá ${maxSize / MB} MB. Hãy chọn ảnh nhỏ hơn.`);
  const image = await loadImage(file);
  if (
    !image.naturalWidth ||
    !image.naturalHeight ||
    image.naturalWidth * image.naturalHeight > 40_000_000
  )
    throw new Error("Ảnh không hợp lệ hoặc vượt 40 megapixel.");
  return file;
}
const COMPACT_ABOVE = 1.5 * MB, COMPACT_SIDE = 2560;
/** Large phone photos are re-encoded once in the browser: the photo is uploaded several times per
 * invitation, and slow uplinks timed out. Face detection uses 800 px and the identity crop 511 px. */
export async function compactPhoto(photo: Blob): Promise<Blob> {
  // A WebP or HEIC renamed to .jpg opens in the browser but not on the server: re-encode it whatever its size.
  const [a, b] = new Uint8Array(await photo.slice(0, 2).arrayBuffer()), readable = (a === 0xff && b === 0xd8) || (a === 0x89 && b === 0x50);
  if (readable && photo.size <= COMPACT_ABOVE) return photo;
  const image = await loadImage(photo), scale = Math.min(1, COMPACT_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return photo;
  context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height); // JPEG has no alpha.
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const compact = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.88));
  return compact && (!readable || compact.size < photo.size) ? compact : photo;
}
export async function identityImage(blob: Blob) {
  const img = await loadImage(blob),
    scale = Math.min(1, 511 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  // Preserve the entire upload: a centered crop can remove an off-center face.
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#e2ede9";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(new Error("Không xử lý được chân dung.")),
      "image/jpeg",
      0.96,
    ),
  );
}
export async function referenceImage(blob: Blob) {
  const img = await loadImage(blob),
    scale = Math.min(1, 511 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvasBlob(canvas);
}
export async function backgroundPalette(blob: Blob): Promise<string[]> {
  const img = await loadImage(blob),
    canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  cover(ctx, img, 0, 0, 64, 64);
  const data = ctx.getImageData(0, 0, 64, 64).data,
    buckets = new Map<string, number>();
  for (let i = 0; i < data.length; i += 16) {
    if (data[i + 3] < 150) continue;
    const rgb = [data[i], data[i + 1], data[i + 2]].map((n) =>
      Math.min(255, Math.round(n / 32) * 32),
    );
    const key = "#" + rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return [...buckets]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key]) => key);
}
let defaultBackground: Promise<Blob> | undefined;
// Nền mặc định trung tính (xanh đêm, ánh tím và cyan), dựng bằng canvas nên không phụ thuộc file ảnh thương hiệu.
export function campaignBackground() {
  return (defaultBackground ??= drawDefaultBackground());
}
export async function resolveInvitationBackground(settings: SessionAI, fallback?: Blob): Promise<Blob> {
  return settings.invitationBackground ?? (settings.backgroundRevision ? undefined : fallback) ?? await campaignBackground();
}
async function drawDefaultBackground(): Promise<Blob> {
  const W = 1080,
    H = 1440;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, "#0a1030");
  base.addColorStop(0.45, "#101a52");
  base.addColorStop(1, "#060a1f");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  const glow = (x: number, y: number, r: number, color: string, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(
      0,
      color +
        Math.round(a * 255)
          .toString(16)
          .padStart(2, "0"),
    );
    g.addColorStop(1, color + "00");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  glow(540, 420, 760, "#5b6cff", 0.5);
  glow(110, 1120, 620, "#22d3ee", 0.26);
  glow(990, 760, 640, "#a855f7", 0.3);
  // Các vệt sáng chéo mảnh (ngẫu nhiên có hạt giống cố định để nền luôn giống nhau).
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (let i = 0; i < 16; i++) {
    const x = rnd() * W * 1.4 - W * 0.2,
      len = 500 + rnd() * 700,
      y = rnd() * H * 0.8,
      tilt = 0.55;
    const g = ctx.createLinearGradient(x, y, x + len * tilt, y + len);
    const color = ["#7c8cff", "#22d3ee", "#c084fc"][i % 3];
    g.addColorStop(0, color + "00");
    g.addColorStop(0.5, color + "55");
    g.addColorStop(1, color + "00");
    ctx.strokeStyle = g;
    ctx.lineWidth = 1 + rnd() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len * tilt, y + len);
    ctx.stroke();
  }
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(210,225,255,${0.15 + rnd() * 0.45})`;
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, 0.6 + rnd() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Ánh sáng ở chân trời phía dưới.
  const horizon = ctx.createRadialGradient(540, 1330, 0, 540, 1330, 620);
  horizon.addColorStop(0, "#38bdf855");
  horizon.addColorStop(1, "#38bdf800");
  ctx.fillStyle = horizon;
  ctx.fillRect(0, 0, W, H);
  return canvasBlob(canvas);
}
