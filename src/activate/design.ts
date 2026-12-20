import type { Branding, CardTheme } from "./types";
import { loadImage, cover, canvasBlob } from "./images";
export const DESIGN_VERSION = 11;
export const QR_FREE_LAYOUT_VERSION = 11;
export { PORTRAIT_MATTE_VERSION } from "./matte-version";
import { resolveBrand } from "./branding";
export { resolveBrand };
// Uploaded logos belong to the user's selection; automatic logos belong to a name.
export function brandForCompany(
  brand: Branding | undefined,
  company: string,
): Branding {
  const base = resolveBrand(brand, company);
  if (
    base.logoSource &&
    base.logoSource !== "upload" &&
    plain(base.logoCompany ?? "") !== plain(company)
  ) {
    return {
      ...base,
      logo: undefined,
      logoSource: undefined,
      logoCompany: undefined,
    };
  }
  return base;
}
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c: number[]) =>
  "#" +
  c
    .map((n) =>
      Math.round(Math.max(0, Math.min(255, n)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
const luminance = (color: string) =>
  rgb(color)
    .map((n) => {
      const v = n / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    })
    .reduce((v, n, i) => v + n * [0.2126, 0.7152, 0.0722][i], 0);
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function themeFromPalette(palette: string[]): CardTheme {
  const colors = palette.filter((c) => /^#[\da-f]{6}$/i.test(c));
  const primary =
    [...colors].sort((a, b) => {
      const sat = (s: string) => {
        const c = rgb(s);
        return Math.max(...c) - Math.min(...c);
      };
      return sat(b) - sat(a);
    })[0] ?? "#28bfa2";
  const base = rgb(primary),
    shade = hex(base.map((c) => c * 0.1));
  const tint = (amount: number) => hex(base.map((c) => c + (255 - c) * amount));
  let accent = tint(0.52);
  for (let i = 0.52; contrast(accent, shade) < 4.5 && i < 1; i += 0.04)
    accent = tint(i);
  return { accent, text: tint(0.96), muted: tint(0.78), shade };
}
export async function themeForBackground(blob: Blob): Promise<CardTheme> {
  // Sample the same centre crop that appears in the card; do not bias toward the old emerald campaign.
  const image = await loadImage(blob),
    canvas = document.createElement("canvas");
  canvas.width = 48;
  canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  cover(ctx, image, 0, 0, 48, 64);
  const { data } = ctx.getImageData(0, 0, 48, 64),
    counts = new Map<string, number>();
  for (let i = 0; i < data.length; i += 16) {
    const c = [data[i], data[i + 1], data[i + 2]].map((n) =>
      Math.min(255, Math.round(n / 24) * 24),
    );
    if (Math.max(...c) < 18 || Math.min(...c) > 242) continue;
    const key = hex(c);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return themeFromPalette(
    [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([c]) => c),
  );
}
// Edge-connected studio-background matte. No remote image upload or face replacement.
// Magenta is reserved for the new AI background and explicitly excluded from clothing.
export async function cutoutPortrait(blob: Blob, { repair = false, magentaOnly = false }: { repair?: boolean; magentaOnly?: boolean } = {}): Promise<Blob> {
  const img = await loadImage(blob),
    scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)),
    w = Math.round(img.naturalWidth * scale),
    h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h),
    d = image.data;
  const at = (x: number, y: number) => {
    const i =
      (Math.max(0, Math.min(h - 1, Math.round(y))) * w +
        Math.max(0, Math.min(w - 1, Math.round(x)))) *
      4;
    return [d[i], d[i + 1], d[i + 2], d[i + 3]];
  };
  const samples = [at(2, 2), at(w - 3, 2), at(2, h - 3), at(w - 3, h - 3)];
  // Chân dung nửa người thường có vai chạm góc dưới, nên lấy thêm mẫu dọc viền trên và hai bên.
  const border = [
    ...samples,
    ...[0.08, 0.25, 0.5, 0.75, 0.92].map((f) => at(w * f, 2)),
    ...[0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95].flatMap((f) => [at(2, h * f), at(w - 3, h * f)]),
  ];
  // A transparent corner alone does not mean the whole screen was removed.
  // Reprocess only when opaque border samples still establish a magenta screen;
  // a completed alpha PNG has no such evidence and must remain untouched.
  const alreadyCut = border.some((c) => c[3] < 230);
  const isMagenta = (c: number[]) =>
    c[0] >= 65 && c[2] >= 40 && Math.min(c[0], c[2]) - c[1] > 22 &&
    c[1] < Math.min(c[0], c[2]) * 0.78 && c[0] < c[2] * 3 && c[2] < c[0] * 1.8;
  const opaqueBorder = border.filter((c) => c[3] >= 230);
  let magentaSamples = opaqueBorder.filter(isMagenta);
  let magenta = magentaSamples.length >= Math.max(3, Math.ceil(opaqueBorder.length * 0.5));
  if (alreadyCut && !magenta && repair) {
    // Old cutouts without their raw AI source may have clear borders but leave
    // an interior screen patch. Require a solid, saturated patch beside alpha;
    // isolated lip colours and mixed hair edges do not establish a studio key.
    const interiorKeys: number[][] = [];
    for (let y = 3; y < h - 3 && interiorKeys.length < 24; y++) {
      for (let x = 3; x < w - 3 && interiorKeys.length < 24; x++) {
        const c = at(x, y);
        if (c[3] < 230 || !isMagenta(c) || c[1] >= Math.min(c[0], c[2]) * 0.45) continue;
        if (![at(x - 3, y), at(x + 3, y), at(x, y - 3), at(x, y + 3)].some(c => c[3] === 0)) continue;
        let solid = true;
        for (let dy = -1; dy <= 1 && solid; dy++) for (let dx = -1; dx <= 1; dx++) {
          const neighbour = at(x + dx, y + dy);
          if (neighbour[3] < 230 || !isMagenta(neighbour)) { solid = false; break; }
        }
        if (solid) interiorKeys.push(c);
      }
    }
    if (interiorKeys.length >= 6) { magentaSamples = interiorKeys; magenta = true; }
  }
  if (alreadyCut && !magenta) return blob;
  if (magentaOnly && !magenta) return blob;
  // Màu nền tham chiếu lấy từ chính các mẫu là nền (không lẫn màu áo ở góc).
  const mean = [0, 1, 2].map((k) => {
    const set = magenta ? magentaSamples : samples;
    return set.reduce((sum, c) => sum + c[k], 0) / set.length;
  });
  const dist = (a: number[], b: number[]) =>
    Math.sqrt(a.slice(0, 3).reduce((sum, c, k) => sum + (c - b[k]) ** 2, 0));
  const uniform = samples.every((c) => dist(c, mean) < 24);
  if (!magenta && !uniform) return blob;
  // Several measured screen colours cover dark/bright gradients. A single mean
  // can reject the entire screen or leave a dark rectangle behind the person.
  const keys: number[][] = [];
  for (const sample of magentaSamples) {
    if (!keys.some(key => (key[0] - sample[0]) ** 2 + (key[1] - sample[1]) ** 2 + (key[2] - sample[2]) ** 2 < 16 ** 2)) keys.push(sample);
  }
  // AI screens can be muted rose rather than saturated magenta. Measure their
  // green/chroma ratio at the border instead of applying the same narrow gate
  // to every portrait. Saturated screens retain the stricter hair protection.
  const greenLimit = (key: number[]) => Math.min(0.78, Math.max(0.45, key[1] / Math.min(key[0], key[2]) + 0.2));
  const keyMatch = (i: number) => {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (r < 40 || b < 25 || Math.min(r, b) - g < 16) return false;
    return keys.some(key => g < Math.min(r, b) * greenLimit(key) &&
      g <= key[1] + Math.max(20, Math.min(key[0], key[2]) * 0.18) &&
      (r - key[0]) ** 2 + (g - key[1]) ** 2 + (b - key[2]) ** 2 < 90 ** 2);
  };
  const seen = new Uint8Array(w * h),
    queue = new Int32Array(w * h);
  let head = 0,
    tail = 0,
    removed = 0;
  const eligible = (p: number) => {
    const i = p * 4;
    return magenta ? keyMatch(i) : dist([d[i], d[i + 1], d[i + 2]], mean) < 30;
  };
  const add = (p: number) => {
    if (p < 0 || p >= w * h || seen[p]) return;
    seen[p] = 1;
    if (eligible(p)) queue[tail++] = p;
  };
  for (let x = 0; x < w; x++) {
    add(x);
    add((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    add(y * w);
    add(y * w + w - 1);
  }
  while (head < tail) {
    const p = queue[head++];
    d[p * 4 + 3] = 0;
    removed++;
    const x = p % w;
    if (x > 0) add(p - 1);
    if (x < w - 1) add(p + 1);
    add(p - w);
    add(p + w);
  }
  if ((removed < w * h * 0.03 && !(repair && alreadyCut && magenta)) || removed > w * h * 0.97) return blob;
  if (magenta) cleanMagenta(d, w, h, mean, keyMatch);
  ctx.putImageData(image, 0, 0);
  return canvasBlob(canvas);
}
// Remove large screen-colored regions before unmixing the narrow edge fringe.
// Thin mixed hair edges must be softened rather than treated as solid screen.
function cleanMagenta(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  bg: number[],
  isKey: (i: number) => boolean,
) {
  const n = w * h;
  const solidScreen = (i: number) => {
    const minimum = Math.min(d[i], d[i + 2]);
    return d[i] >= 65 && d[i + 2] >= 40 && minimum - d[i + 1] > 30 &&
      d[i + 1] < minimum * 0.45 && d[i] < d[i + 2] * 3 && d[i + 2] < d[i] * 1.8;
  };
  const candidates = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (d[i + 3] >= 230 && (isKey(i) || solidScreen(i))) candidates[p] = 1;
  }
  // Protect small central facial features, not the gaps beside the ears/hair.
  const visited = new Uint8Array(n),
    queue = new Int32Array(n);
  const inFace = (x: number, y: number) =>
    ((x / w - 0.5) / 0.12) ** 2 + ((y / h - 0.32) / 0.32) ** 2 <= 1;
  for (let p = 0; p < n; p++) {
    if (visited[p] || !candidates[p]) continue;
    let head = 0,
      tail = 0,
      sumX = 0,
      sumY = 0,
      strictPixels = 0,
      solidPixels = 0,
      hasInterior = false,
      exposed = false;
    const add = (q: number) => {
      if (q < 0 || q >= n) return;
      if (d[q * 4 + 3] === 0) exposed = true;
      if (visited[q]) return;
      visited[q] = 1;
      if (candidates[q]) queue[tail++] = q;
    };
    add(p);
    while (head < tail) {
      const q = queue[head++],
        x = q % w,
        y = Math.floor(q / w);
      sumX += x;
      sumY += y;
      if (isKey(q * 4)) strictPixels++;
      if (solidScreen(q * 4)) solidPixels++;
      if (!hasInterior && x >= 2 && x < w - 2 && y >= 2 && y < h - 2) {
        let solid = true;
        for (let dy = -2; dy <= 2 && solid; dy++)
          for (let dx = -2; dx <= 2; dx++)
            if (!candidates[(y + dy) * w + x + dx]) { solid = false; break; }
        hasInterior = solid;
      }
      if (x > 0) add(q - 1);
      if (x < w - 1) add(q + 1);
      add(q - w);
      add(q + w);
    }
    const isolatedFleck = exposed && tail <= 8 && solidPixels === tail;
    if (
      (tail >= Math.max(16, n * 0.0001) || isolatedFleck) &&
      // A narrow gap between arm and torso may have no 5x5 interior. A measured
      // screen-colour seed still identifies it; mixed hair fringes have no seed.
      (strictPixels > 0 || hasInterior || isolatedFleck) &&
      (!inFace(sumX / tail, sumY / tail) || exposed || tail > n * 0.01)
    ) {
      for (let i = 0; i < tail; i++) d[queue[i] * 4 + 3] = 0;
    }
  }
  // JPEG texture can leave tiny, less saturated pink islands that neither the
  // border flood nor the minimum-size screen components can reach. Remove them
  // only away from opaque subject colours; retain lips and mixed hair edges.
  const mutedScreen = (i: number) => {
    const r = d[i], g = d[i + 1], b = d[i + 2], minimum = Math.min(r, b);
    return r >= 65 && b >= 40 && minimum - g > 22 && g < minimum * 0.78 && r < b * 3 && b < r * 1.8;
  };
  const subjectDistance = new Uint8Array(n).fill(255);
  let subjectHead = 0, subjectTail = 0;
  for (let p = 0; p < n; p++) {
    if (d[p * 4 + 3] && !mutedScreen(p * 4)) {
      subjectDistance[p] = 0;
      queue[subjectTail++] = p;
    }
  }
  const fringeWidth = Math.max(8, Math.round(w * 0.008));
  while (subjectHead < subjectTail) {
    const p = queue[subjectHead++], level = subjectDistance[p];
    if (level >= fringeWidth) continue;
    const x = p % w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
      if (q >= 0 && q < n && subjectDistance[q] === 255) {
        subjectDistance[q] = level + 1;
        queue[subjectTail++] = q;
      }
    }
  }
  for (let p = 0; p < n; p++) {
    if (d[p * 4 + 3] && subjectDistance[p] === 255 && mutedScreen(p * 4) && !inFace(p % w, Math.floor(p / w))) d[p * 4 + 3] = 0;
  }
  const distance = new Uint8Array(n).fill(255);
  let frontier: number[] = [];
  for (let p = 0; p < n; p++)
    if (!d[p * 4 + 3]) {
      distance[p] = 0;
      frontier.push(p);
    }
  for (let level = 1; level <= fringeWidth + 5; level++) {
    const next: number[] = [];
    for (const p of frontier) {
      const x = p % w;
      for (const q of [
        x > 0 ? p - 1 : -1,
        x < w - 1 ? p + 1 : -1,
        p - w,
        p + w,
      ]) {
        if (q >= 0 && q < n && distance[q] === 255) {
          distance[q] = level;
          next.push(q);
        }
      }
    }
    frontier = next;
  }
  const keyChroma = Math.min(bg[0], bg[2]) - bg[1];
  const original = d.slice();
  const directions = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  for (let p = 0; p < n; p++) {
    const level = distance[p],
      i = p * 4;
    if (!level || level > fringeWidth || !original[i + 3]) continue;
    const c = [original[i], original[i + 1], original[i + 2]];
    if (Math.min(c[0], c[2]) - c[1] < Math.max(30, keyChroma * 0.25)) continue;
    const x = p % w,
      y = Math.floor(p / w);
    let best: { score: number; alpha: number; rgb: number[] } | undefined;
    let nearest: { distance: number; rgb: number[] } | undefined;
    // Estimate the opaque foreground color just inside the silhouette. A fringe
    // pixel C is a mixture alpha*foreground + (1-alpha)*measured studio color.
    // Reject poor fits instead of eroding brown hair or natural skin by hue.
    for (let radius = 1; radius <= fringeWidth + 3; radius++) {
      for (const [dx, dy] of directions) {
        const nx = x + dx * radius,
          ny = y + dy * radius;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const q = ny * w + nx,
          j = q * 4;
        if (distance[q] < 5 || original[j + 3] < 250 || isKey(j)) continue;
        const f = [original[j], original[j + 1], original[j + 2]];
        if (Math.min(f[0], f[2]) - f[1] > Math.max(30, keyChroma * 0.25))
          continue;
        const spatialDistance = Math.hypot(dx * radius, dy * radius);
        if (!nearest || spatialDistance < nearest.distance)
          nearest = { distance: spatialDistance, rgb: f };
        const v = f.map((value, k) => value - bg[k]);
        const norm = v.reduce((total, value) => total + value * value, 0);
        if (norm < 1600) continue;
        const alpha =
          v.reduce((total, value, k) => total + (c[k] - bg[k]) * value, 0) /
          norm;
        if (alpha < 0.03 || alpha >= 0.98) continue;
        const error = Math.sqrt(
          c.reduce(
            (total, value, k) => total + (value - (bg[k] + alpha * v[k])) ** 2,
            0,
          ) / 3,
        );
        if (error > 14) continue;
        const score = error + radius * 0.2;
        if (!best || score < best.score) best = { score, alpha, rgb: f };
      }
    }
    if (best) {
      d[i] = best.rgb[0];
      d[i + 1] = best.rgb[1];
      d[i + 2] = best.rgb[2];
      d[i + 3] = Math.round(original[i + 3] * best.alpha);
    } else if (
      nearest &&
      Math.min(c[0], c[2]) - c[1] >
        Math.min(nearest.rgb[0], nearest.rgb[2]) - nearest.rgb[1] + 18
    ) {
      // Reflected pink light is not always a linear background mixture. Borrow
      // local hair/fabric chroma while retaining luminance and the original alpha.
      const luminance = (rgb: number[]) =>
        rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      const shift = luminance(c) - luminance(nearest.rgb);
      d[i] = nearest.rgb[0] + shift;
      d[i + 1] = nearest.rgb[1] + shift;
      d[i + 2] = nearest.rgb[2] + shift;
    }
  }
}
// Logo chữ tự vẽ từ tên công ty: ô monogram gradient + tên. Đây không phải logo chính thức của công ty.
export async function wordmarkLogo(name: string): Promise<Blob> {
  const text = name.trim().replace(/\s+/g, " ").slice(0, 80);
  const font = '"Be Vietnam Pro", Arial, sans-serif';
  try {
    await document.fonts.load('800 60px "Be Vietnam Pro"', text);
  } catch {
    // dùng Arial nếu không tải được font
  }
  const words = text.split(" ");
  const initials =
    words.length === 1
      ? text.slice(0, text.length <= 3 ? text.length : 1)
      : words
          .slice(0, 2)
          .map((w) => w[0])
          .join("");
  const mono = initials.toLocaleUpperCase("vi");
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d")!;
  const H = 120,
    box = 100,
    gap = 22,
    maxText = 640;
  // Chọn cỡ chữ, nếu quá dài thì xuống 2 dòng.
  let size = 66,
    lines = [text];
  const measure = (t: string) => {
    ctx.font = `800 ${size}px ${font}`;
    return ctx.measureText(t).width;
  };
  while (size > 38 && measure(text) > maxText) size -= 2;
  if (measure(text) > maxText) {
    size = 40;
    const half = Math.ceil(words.length / 2);
    lines = [words.slice(0, half).join(" "), words.slice(half).join(" ")];
    while (size > 24 && Math.max(...lines.map(measure)) > maxText) size -= 2;
  }
  const textW = Math.min(maxText, Math.max(...lines.map(measure)));
  canvas.width = Math.ceil(box + gap + textW + 8);
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  const grad = g.createLinearGradient(0, 10, box, 10 + box);
  grad.addColorStop(0, "#5b6cff");
  grad.addColorStop(1, "#8b5cf6");
  g.fillStyle = grad;
  g.beginPath();
  g.roundRect(0, 10, box, box, 24);
  g.fill();
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  let ms = mono.length > 2 ? 40 : mono.length === 2 ? 50 : 62;
  g.font = `800 ${ms}px ${font}`;
  while (g.measureText(mono).width > box - 16 && ms > 20) {
    ms -= 2;
    g.font = `800 ${ms}px ${font}`;
  }
  g.fillText(mono, box / 2, 10 + box / 2 + 3);
  g.fillStyle = "#1a2152";
  g.textAlign = "left";
  g.font = `800 ${size}px ${font}`;
  const lineH = size * 1.12,
    top = H / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, i) =>
    g.fillText(line, box + gap, top + i * lineH + 2, textW),
  );
  return canvasBlob(canvas);
}
// Logo thật của các thương hiệu quen thuộc (file nằm trong public/logos). Khớp theo tên viết tắt hoặc tên đầy đủ,
// đã bỏ dấu tiếng Việt. Muốn thêm công ty: thêm một dòng và đặt file logo vào public/logos.
const KNOWN_LOGOS: { match: RegExp; url: string }[] = [
  { match: /\bfpt\b/, url: "/logos/fpt.svg" },
  { match: /\bnab\b|national australia bank/, url: "/logos/nab.svg" },
  {
    match: /vp\s?bank|\bvpb\b|viet(nam)? prosperity|ngan hang.*thinh vuong/,
    url: "/logos/vpbank.svg",
  },
  { match: /vietcombank|\bvcb\b|ngoai thuong/, url: "/logos/vietcombank.svg" },
  { match: /\bbidv\b|dau tu va phat trien/, url: "/logos/bidv.svg" },
  { match: /techcombank|\btcb\b/, url: "/logos/techcombank.png" },
  { match: /\bmb\s?bank\b|\bmbb\b|^mb$|quan doi/, url: "/logos/mbbank.png" },
  { match: /\bacb\b|a chau/, url: "/logos/acb.svg" },
  { match: /sacombank|\bstb\b/, url: "/logos/sacombank.png" },
  { match: /\bvib\b|ngan hang quoc te/, url: "/logos/vib.png" },
  { match: /tp\s?bank|ngan hang.*tien phong/, url: "/logos/tpbank.svg" },
  { match: /\baia\b/, url: "/logos/aia.png" },
  { match: /manulife/, url: "/logos/manulife.svg" },
  { match: /viettel/, url: "/logos/viettel.svg" },
  { match: /vinamilk/, url: "/logos/vinamilk.svg" },
  { match: /shopee/, url: "/logos/shopee.svg" },
];
const plain = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .trim();
// Một số SVG không khai báo width/height (hoặc dùng đơn vị pt); đặt lại theo viewBox để canvas đọc đúng tỉ lệ.
async function normalizeSvg(text: string): Promise<Blob> {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const root = doc.documentElement;
  const box = (root.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (box.length === 4 && box[2] > 0 && box[3] > 0) {
    const k = Math.max(1, 600 / box[2]);
    root.setAttribute("width", String(Math.round(box[2] * k)));
    root.setAttribute("height", String(Math.round(box[3] * k)));
  }
  return new Blob([new XMLSerializer().serializeToString(doc)], {
    type: "image/svg+xml",
  });
}
async function loadKnownLogo(url: string): Promise<Blob | undefined> {
  const response = await fetch(url);
  if (!response.ok) return;
  if (!url.endsWith(".svg")) return response.blob();
  return normalizeSvg(await response.text());
}
// Nhờ server tìm logo chính thức theo tên công ty (AI đoán website, kiểm tra tên, lấy logo từ trang).
const searched = new Map<string, Promise<Blob | undefined>>();
function searchLogo(name: string): Promise<Blob | undefined> {
  const key = plain(name);
  let job = searched.get(key);
  if (!job) {
    job = (async () => {
      try {
        const response = await fetch(
          `/api/logo?name=${encodeURIComponent(name.trim())}`,
          { signal: AbortSignal.timeout(40000) },
        );
        if (!response.ok) return;
        const blob = response.headers.get("content-type")?.includes("svg")
          ? await normalizeSvg(await response.text())
          : await response.blob();
        await loadImage(blob); // phải giải mã được
        return blob;
      } catch {
        return;
      }
    })();
    searched.set(key, job);
    void job.then((r) => {
      if (!r) searched.delete(key); // lỗi mạng/không thấy: cho phép thử lại lần sau
    });
  }
  return job;
}
// Logo thật cho thương hiệu quen thuộc (FPT); công ty khác nhận logo chữ tự vẽ từ tên đã nhập.
export async function withKnownLogo(
  brand: Branding | undefined,
  agency: string,
): Promise<Branding> {
  const base = brandForCompany(brand, agency);
  if (base.logo || !agency.trim()) return base;
  const hit = KNOWN_LOGOS.find((k) => k.match.test(plain(agency)));
  if (hit) {
    try {
      const logo = await loadKnownLogo(hit.url);
      if (logo)
        return {
          ...base,
          logo,
          logoSource: "catalog",
          logoCompany: agency.trim(),
        };
    } catch {
      // chuyển sang logo chữ
    }
  }
  const found = await searchLogo(agency);
  if (found)
    return {
      ...base,
      logo: found,
      logoSource: "lookup",
      logoCompany: agency.trim(),
    };
  return {
    ...base,
    logo: await wordmarkLogo(agency),
    logoSource: "wordmark",
    logoCompany: agency.trim(),
  };
}
