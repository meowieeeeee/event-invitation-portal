import { test, expect } from "./fixtures";

for (const partial of [false, true]) {
  test(`Dọn đốm nền sát tai nhưng giữ nguyên môi (${partial ? "PNG đã xóa dở" : "ảnh gốc"})`, async ({ page }) => {
    await page.goto("/join");
    const result = await page.evaluate(async partial => {
      const { cutoutPortrait } = await import("/src/activate/design.ts");
      const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
      const c = document.createElement("canvas"); c.width = 360; c.height = 480;
      const g = c.getContext("2d")!;
      if (!partial) { g.fillStyle = "rgb(159,50,100)"; g.fillRect(0, 0, 360, 480); }
      g.fillStyle = "#201e25"; g.fillRect(125, 55, 85, 185);
      g.fillStyle = "#edb68e"; g.fillRect(140, 85, 60, 140);
      g.fillStyle = "#263d59"; g.fillRect(70, 240, 220, 240);
      g.fillStyle = "rgb(245,35,190)"; g.fillRect(155, 180, 30, 14);
      // Same colour as a lip, but exposed to the studio screen beside the ear.
      g.fillStyle = "rgb(245,35,190)"; g.fillRect(210, 140, 9, 10);
      // Tiny detached screen flecks that used to be protected by the face ellipse.
      g.fillRect(215, 155, 2, 2); g.fillRect(214, 165, 2, 2);
      const clean = await cutoutPortrait(await canvasBlob(c), { repair: partial });
      g.clearRect(0, 0, 360, 480); g.drawImage(await loadImage(clean), 0, 0);
      const a = (x: number, y: number) => g.getImageData(x, y, 1, 1).data[3];
      return { earPatch: a(214, 145), fleck: a(215, 155), lip: a(170, 185), face: a(170, 120), hair: a(130, 100) };
    }, partial);
    expect(result).toEqual({ earPatch: 0, fleck: 0, lip: 255, face: 255, hair: 255 });
  });
}

for (const partial of [false, true]) {
  test(`Xóa nền hồng trầm có nhiễu và chuyển sắc như ảnh báo lỗi (${partial ? "đã xóa dở" : "ảnh JPEG"})`, async ({ page }, info) => {
    await page.goto("/join");
    const result = await page.evaluate(async partial => {
      const { cutoutPortrait } = await import("/src/activate/design.ts");
      const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
      const c = document.createElement("canvas"); c.width = 360; c.height = 480;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      const gradient = g.createLinearGradient(0, 0, 360, 480);
      gradient.addColorStop(0, "rgb(159,50,100)");
      gradient.addColorStop(0.5, "rgb(177,42,114)");
      gradient.addColorStop(1, "rgb(142,48,89)");
      g.fillStyle = gradient; g.fillRect(0, 0, 360, 480);
      const noise = g.getImageData(0, 0, 360, 480);
      for (let p = 0; p < noise.data.length; p += 4) {
        const jitter = ((Math.imul(p / 4 + 1, 1103515245) >>> 16) % 11) - 5;
        for (let channel = 0; channel < 3; channel++) noise.data[p + channel] += jitter;
      }
      g.putImageData(noise, 0, 0);
      // Small JPEG-like islands are more muted than the border samples.
      g.fillStyle = "rgb(194,69,109)";
      for (let y = 30; y < 460; y += 30) {
        g.fillRect(15, y, 3, 3); g.fillRect(325, y, 3, 3);
      }
      g.fillStyle = "#142c48"; g.fillRect(55, 250, 250, 230);
      g.fillStyle = "#201e25"; g.fillRect(105, 65, 150, 190);
      g.fillStyle = "#edb68e"; g.fillRect(125, 95, 110, 135);
      g.fillStyle = "rgb(180,55,105)"; g.fillRect(160, 190, 35, 8);
      if (partial) { g.clearRect(0, 0, 9, 9); g.clearRect(345, 50, 15, 60); }
      const raw = partial ? await canvasBlob(c) : await new Promise<Blob>(resolve => c.toBlob(b => resolve(b!), "image/jpeg", 0.92));
      const clean = await cutoutPortrait(raw);
      g.clearRect(0, 0, 360, 480); g.drawImage(await loadImage(clean), 0, 0);
      const pixel = (x: number, y: number) => Array.from(g.getImageData(x, y, 1, 1).data);
      const background = [];
      for (const x of [15, 35, 325, 340]) for (let y = 15; y < 470; y += 15) background.push(pixel(x, y)[3]);
      return { maxBackgroundAlpha: Math.max(...background), face: pixel(180, 140)[3], lip: pixel(175, 194)[3], hair: pixel(115, 100)[3], suit: pixel(100, 350)[3], stable: clean === await cutoutPortrait(clean), png: c.toDataURL("image/png").split(",")[1] };
    }, partial);
    await info.attach("portrait-cutout.png", { body: Buffer.from(result.png, "base64"), contentType: "image/png" });
    expect(result.maxBackgroundAlpha).toBe(0);
    expect([result.face, result.lip, result.hair, result.suit]).toEqual([255, 255, 255, 255]);
    expect(result.stable).toBe(true);
  });
}

test("Xóa khe nền hồng hẹp có bóng sẫm giữa tay và thân, không cần vùng đặc 5px", async ({ page }) => {
  await page.goto("/join");
  const pixels = await page.evaluate(async () => {
    const { cutoutPortrait } = await import("/src/activate/design.ts");
    const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
    const c = document.createElement("canvas"); c.width = 720; c.height = 960;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgb(222,2,140)"; g.fillRect(0, 0, 720, 960);
    g.fillStyle = "#edb68e"; g.fillRect(210, 120, 300, 480);
    g.fillStyle = "#263d59"; g.fillRect(90, 630, 540, 330);
    g.fillStyle = "rgb(160,40,120)"; g.fillRect(525, 690, 3, 60);
    g.fillStyle = "rgb(204,23,126)"; g.fillRect(525, 690, 3, 8);
    const matte = await cutoutPortrait(await canvasBlob(c));
    g.clearRect(0, 0, 720, 960); g.drawImage(await loadImage(matte), 0, 0);
    return { gap: g.getImageData(526, 710, 1, 1).data[3], core: g.getImageData(526, 694, 1, 1).data[3], face: g.getImageData(360, 300, 1, 1).data[3], clothing: g.getImageData(450, 810, 1, 1).data[3] };
  });
  expect(pixels).toEqual({ gap: 0, core: 0, face: 255, clothing: 255 });
});

for (const transparentCorner of [false, true]) {
  test(`Tách nền hồng sẫm chuyển sắc như lỗi thực tế (${transparentCorner ? "có alpha sẵn" : "ảnh kín"})`, async ({ page }) => {
    await page.goto("/join");
    const pixels = await page.evaluate(async transparentCorner => {
      const { cutoutPortrait } = await import("/src/activate/design.ts");
      const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
      const canvas = document.createElement("canvas");
      canvas.width = 240; canvas.height = 320;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      const background = ctx.createLinearGradient(0, 0, 240, 320);
      background.addColorStop(0, "rgb(160,30,85)");
      background.addColorStop(0.45, "rgb(130,24,75)");
      background.addColorStop(1, "rgb(80,12,55)");
      ctx.fillStyle = background; ctx.fillRect(0, 0, 240, 320);
      ctx.fillStyle = "#50321e"; ctx.fillRect(45, 50, 150, 185);
      ctx.fillStyle = "#edb68e"; ctx.fillRect(80, 65, 80, 120);
      ctx.fillStyle = "#263d59"; ctx.fillRect(30, 230, 180, 90);
      ctx.fillStyle = "rgb(210,40,140)"; ctx.fillRect(100, 165, 40, 12);
      ctx.fillStyle = "rgb(186,68,138)"; ctx.fillRect(189, 65, 6, 80);
      if (transparentCorner) ctx.clearRect(0, 0, 8, 8);
      const raw = await canvasBlob(canvas);
      const result = await cutoutPortrait(raw);
      ctx.clearRect(0, 0, 240, 320);
      ctx.drawImage(await loadImage(result), 0, 0);
      const pixel = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data);
      return { top: pixel(120, 10)[3], left: pixel(10, 140)[3], bottom: pixel(10, 300)[3], right: pixel(230, 170)[3], face: pixel(120, 100), lip: pixel(120, 170), hair: pixel(192, 100)[3], clothing: pixel(120, 270), reused: result === await cutoutPortrait(result) };
    }, transparentCorner);
    expect(pixels).toEqual({ top: 0, left: 0, bottom: 0, right: 0, face: [237, 182, 142, 255], lip: [210, 40, 140, 255], hair: 255, clothing: [38, 61, 89, 255], reused: true });
  });
}

for (const transparentCorner of [false, true]) {
  test(`Dọn nền hồng lệch màu và túi hồng quanh tóc, giữ môi và bóng tóc (${transparentCorner ? "góc trong suốt" : "ảnh kín"})`, async ({ page }) => {
    await page.goto("/create");
    const pixels = await page.evaluate(async (transparentCorner) => {
      const { cutoutPortrait } = await import("/src/activate/design.ts");
      const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
      const canvas = document.createElement("canvas");
      canvas.width = 240;
      canvas.height = 320;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.fillStyle = "rgb(222,2,140)";
      ctx.fillRect(0, 0, 240, 320);
      ctx.fillStyle = "#50321e";
      ctx.fillRect(40, 45, 160, 185);
      ctx.fillStyle = "#edb68e";
      ctx.fillRect(80, 65, 80, 120);
      ctx.fillStyle = "#263d59";
      ctx.fillRect(30, 230, 180, 90);
      // Shadows and gradients generated by AI differ from the sampled key.
      const pink = ctx.createLinearGradient(0, 100, 0, 210);
      pink.addColorStop(0, "rgb(235,60,175)");
      pink.addColorStop(1, "rgb(170,35,145)");
      ctx.fillStyle = pink;
      ctx.fillRect(46, 110, 26, 95);
      ctx.fillRect(168, 110, 26, 95);
      ctx.fillRect(5, 70, 35, 70); // A larger patch touching the outer screen.
      ctx.fillStyle = "rgb(210,40,140)";
      ctx.fillRect(100, 165, 40, 12);
      ctx.fillStyle = "rgb(186,68,138)";
      ctx.fillRect(194, 65, 6, 80);
      if (transparentCorner) ctx.clearRect(0, 0, 8, 8);
      const result = await cutoutPortrait(await canvasBlob(canvas));
      ctx.clearRect(0, 0, 240, 320);
      ctx.drawImage(await loadImage(result), 0, 0);
      const alpha = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3];
      return {
        left: alpha(55, 150), right: alpha(180, 150), edge: alpha(20, 100),
        lip: alpha(120, 170), hair: alpha(196, 100), face: alpha(125, 100),
        clothing: alpha(100, 270), background: alpha(10, 10),
        unchanged: result === await cutoutPortrait(result),
      };
    }, transparentCorner);
    expect(pixels).toEqual({ left: 0, right: 0, edge: 0, lip: 255, hair: 255, face: 255, clothing: 255, background: 0, unchanged: true });
  });
}
