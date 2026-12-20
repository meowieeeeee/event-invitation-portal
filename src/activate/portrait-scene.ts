/** Match the cutout to the light at its destination and bring scene detail in front
 * of the lower torso. Text is drawn afterwards, outside this operation. */
export function drawPortraitInScene(
  ctx: CanvasRenderingContext2D,
  portrait: HTMLImageElement,
  box: { x: number; y: number; w: number; h: number },
) {
  const scale = Math.min(
    box.w / portrait.naturalWidth,
    box.h / portrait.naturalHeight,
  );
  const w = portrait.naturalWidth * scale,
    h = portrait.naturalHeight * scale;
  const x = box.x + (box.w - w) / 2,
    y = box.y + (box.h - h) / 2;
  const sample = document.createElement("canvas");
  sample.width = 128;
  sample.height = Math.max(1, Math.round((128 * h) / w));
  const sc = sample.getContext("2d", { willReadFrequently: true })!;
  sc.drawImage(ctx.canvas, x, y, w, h, 0, 0, sample.width, sample.height);
  const pixels = sc.getImageData(0, 0, sample.width, sample.height);
  const average = (left: boolean) => {
    const total = [0, 0, 0];
    let count = 0;
    for (let py = 0; py < sample.height; py += 3) {
      for (let px = left ? 0 : 96; px < (left ? 32 : 128); px += 3) {
        const i = (py * sample.width + px) * 4;
        total.forEach((_, c) => {
          total[c] += pixels.data[i + c];
        });
        count++;
      }
    }
    return total.map((v) => Math.round(v / count));
  };
  const a = average(true),
    b = average(false);
  const color = (rgb: number[], opacity: number) =>
    `rgba(${rgb.join(",")},${opacity})`;
  const layer = document.createElement("canvas");
  layer.width = Math.ceil(w);
  layer.height = Math.ceil(h);
  const lc = layer.getContext("2d")!;
  lc.drawImage(portrait, 0, 0, w, h);
  lc.globalCompositeOperation = "source-atop";
  // The actual left/right scene colors illuminate the corresponding fabric.
  const ambient = lc.createLinearGradient(0, 0, w, 0);
  ambient.addColorStop(0, color(a, 0.22));
  ambient.addColorStop(0.45, color(a, 0.035));
  ambient.addColorStop(0.55, color(b, 0.035));
  ambient.addColorStop(1, color(b, 0.22));
  lc.fillStyle = ambient;
  lc.fillRect(0, 0, w, h);

  // Use the original scenery's luminance and edges as the foreground mask.
  // Hair, face and hands in the upper 64% remain completely intact. Bright
  // neon rays, foliage and ornament edges appear ahead of the lower clothing.
  const mask = sc.createImageData(sample.width, sample.height);
  const light = (i: number) =>
    (pixels.data[i] * 0.2126 +
      pixels.data[i + 1] * 0.7152 +
      pixels.data[i + 2] * 0.0722) /
    255;
  for (let py = 0; py < sample.height; py++) {
    const t = Math.max(
      0,
      Math.min(1, (py / (sample.height - 1) - 0.64) / 0.36),
    );
    const smooth = t * t * (3 - 2 * t);
    for (let px = 0; px < sample.width; px++) {
      const i = (py * sample.width + px) * 4;
      const edge = Math.abs(
        light(i) - light((py * sample.width + Math.max(0, px - 2)) * 4),
      );
      const detail = Math.min(1, light(i) * 0.65 + edge * 2);
      mask.data[i + 3] = Math.round(
        255 * Math.min(1, smooth + detail * Math.sin(t * Math.PI) * 0.48),
      );
    }
  }
  sc.putImageData(mask, 0, 0);
  lc.globalCompositeOperation = "destination-out";
  lc.drawImage(sample, 0, 0, w, h);
  // A restrained light wrap follows the silhouette, with no panel or frame.
  ctx.save();
  ctx.shadowColor = color(
    a.reduce((s, n) => s + n, 0) > b.reduce((s, n) => s + n, 0) ? a : b,
    0.4,
  );
  ctx.shadowBlur = Math.max(2, w * 0.009);
  ctx.drawImage(layer, x, y, w, h);
  ctx.restore();
}
