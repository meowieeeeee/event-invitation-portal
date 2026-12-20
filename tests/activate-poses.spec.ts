import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures";

test("Pose được chọn trực tiếp cho mọi concept/phong cách, gửi đúng cử chỉ và ưu tiên nét mặt gốc", async ({ page }) => {
  const calls: FormData[] = [];
  const assetCalls: string[] = [];
  page.on("request", request => {
    if (/\/pose-references\/.+\.png$/.test(request.url())) assetCalls.push(request.url());
  });
  const body = await readFile("public/studio/sample-portrait.png");
  await page.route("**/api/portrait/generate", async (route) => {
    const request = route.request();
    calls.push(await new Request("http://test.local", {
      method: "POST", headers: { "Content-Type": request.headers()["content-type"] }, body: request.postDataBuffer()!,
    }).formData());
    await route.fulfill({ contentType: "image/png", body });
  });
  await page.goto("/join");
  const selections = await page.evaluate(async () => {
    const { generatePortrait } = await import("/src/activate/ai.ts");
    const { CONCEPTS } = await import("/src/activate/concepts.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const original = await (await fetch("/demo/portrait-1.png")).blob();
    const background = await campaignBackground();
    const results = [];
    for (const concept of Object.keys(CONCEPTS)) {
      for (const portraitStyle of ["photo", "3d"]) {
        for (const pose of ["stronger", "faster", "better"]) {
          const result = await generatePortrait(original, background, {
            concept, portraitStyle, pose, conceptDescription: '\"'.repeat(400),
          });
          results.push(result.selection);
        }
      }
    }
    return results;
  });
  expect(calls).toHaveLength(30);
  expect(new Set(selections.map(selection => selection.pose))).toEqual(new Set(["stronger", "faster", "better"]));
  for (const [index, selection] of selections.entries()) {
    expect(selection.pose).toBe(["stronger", "faster", "better"][index % 3]);
    const prompt = calls[index].get("prompt") as string;
    expect(prompt.length).toBeLessThanOrEqual(4000);
    expect(prompt).toContain("Identity fidelity is the highest priority");
    expect(prompt).toContain("preserve the reference expression");
    expect(prompt).toContain("subordinate to the reference identity and selected pose");
    expect(prompt).toContain("face fully visible");
    expect(prompt).toContain("SOLID NEUTRAL GRAY #B8B8B8");
    expect(prompt).toContain("active hand fully inside the frame");
    expect(prompt).toContain("neutral light on hair and clothes");
    expect(prompt.indexOf("Identity fidelity")).toBeLessThan(prompt.indexOf("The person's right"));
    {
      expect(prompt).toContain("Input image 1 is ONLY a close-up hand-anatomy reference");
      const detail = calls[index].get("input_image_1") as Blob;
      expect(detail.type).toBe("image/png");
      expect(detail.size).toBeGreaterThan(500);
      expect(prompt).toContain("Input image 2 is ONLY a photographic pose and hand-anatomy reference");
      const gesture = calls[index].get("input_image_2") as Blob;
      expect(gesture.type).toBe("image/png");
      expect(gesture.size).toBeGreaterThan(500);
      expect(Buffer.from(await detail.arrayBuffer())).not.toEqual(Buffer.from(await gesture.arrayBuffer()));
    }
    expect(prompt).toContain("five anatomical digits each: four fingers and one opposable thumb");
    expect(prompt).toContain("continuous wrist-to-forearm connection");
    expect(prompt).toContain("without forcing all fingertips into view");
    expect(prompt).toContain("restrained foreshortening");
    expect(prompt).toContain("Adapt hand skin tone and age to image 0");
    expect(prompt).not.toContain("IGNORE the expression");
    if (selection.pose === "stronger") {
      expect(prompt).toContain("tightly clenched fist");
      expect(prompt).toContain("cheering, chayo pose");
      expect(prompt).toContain("visible gap between hand and chest");
    }
    if (selection.pose === "faster") {
      expect(prompt).toContain("knuckles facing the camera");
      expect(prompt).toContain("palm facing down");
      expect(prompt).toContain("horizontal row of four knuckles");
    }
    if (selection.pose === "better" || selection.pose === "faster") expect(prompt).toContain("fully extended straight forward toward the camera, with the elbow straight");
    if (selection.pose === "better") {
      expect(prompt).toContain("Raise only the index finger vertically");
      expect(prompt).toContain("exactly ONE extended finger");
      expect(prompt).toContain("finger immediately beside the folded thumb");
      expect(prompt).toContain("The middle, ring and little fingers curl into the palm");
      expect(prompt).toContain("the index points UPWARD");
      expect(prompt).toContain("tuck the thumb across them");
      expect(prompt).not.toContain("sideways thumb");
    }
    if (selection.style === "3d") expect(prompt).toContain("reference eye size");
    expect(prompt).toContain("welcoming corporate-event portrait");
    expect(prompt).not.toMatch(/forward punch|power fist/i);
    expect(prompt).toContain("Replace any hand gesture in image 0");
    expect(selection.conceptVersion).toBe(10);
  }
  expect(Buffer.from(await (calls[1].get("input_image_2") as Blob).arrayBuffer())).not.toEqual(Buffer.from(await (calls[2].get("input_image_2") as Blob).arrayBuffer()));
  // Inspect the actual multipart bytes, using the same module/cache as generation.
  // A separate dynamic import may create a second module during Vite HMR.
  expect(assetCalls).toHaveLength(3);
  for (const form of calls.slice(0, 3)) {
    const reference = form.get("input_image_2") as Blob;
    const dimensions = await page.evaluate(async ({ data, type }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type }));
      const dimensions = [bitmap.width, bitmap.height];
      bitmap.close();
      return dimensions;
    }, { data: Buffer.from(await reference.arrayBuffer()).toString("base64"), type: reference.type });
    expect(Math.max(...dimensions)).toBe(511);
    expect(Math.min(...dimensions)).toBeGreaterThan(0);
    expect(reference.size).toBeLessThan(5 * 1024 * 1024);
    expect(reference.type).toBe("image/png");
  }
});

test("Ảnh tham chiếu không tải được thì chưa gọi AI; có thể tải lại ảnh mẫu sau khi phục hồi", async ({ page }) => {
  let assetCalls = 0, aiCalls = 0;
  const body = await readFile("public/studio/sample-portrait.png");
  await page.route("**/pose-references/better-v1.png", route => {
    assetCalls++;
    return assetCalls === 1 ? route.fulfill({ status: 503, contentType: "text/plain", body: "Unavailable" }) : route.continue();
  });
  await page.route("**/api/portrait/generate", route => {
    aiCalls++;
    return route.fulfill({ contentType: "image/png", body });
  });
  await page.goto("/join");
  const result = await page.evaluate(async () => {
    const { generatePortrait } = await import("/src/activate/ai.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const original = await (await fetch("/demo/portrait-1.png")).blob();
    const background = await campaignBackground();
    const settings = { concept: "business", portraitStyle: "photo", pose: "better" };
    let error = "";
    try { await generatePortrait(original, background, settings); } catch (e) { error = (e as Error).message; }
    const generated = await generatePortrait(original, background, settings);
    return { error, pose: generated.selection.pose };
  });
  expect(result.error).toContain("Không tải được ảnh tham chiếu pose");
  expect(result.pose).toBe("better");
  expect(assetCalls).toBe(2);
  expect(aiCalls).toBe(1);
});

test("Ảnh danh tính giữ nguyên tỉ lệ và hai mép ảnh ngang/dọc, không cắt mặt lệch tâm", async ({ page }) => {
  await page.goto("/join");
  const results = await page.evaluate(async () => {
    const { identityImage, canvasBlob, loadImage } = await import("/src/activate/images.ts");
    const results = [];
    for (const [width, height] of [[1600, 900], [900, 1600], [40, 60]]) {
      const source = document.createElement("canvas");
      source.width = width; source.height = height;
      const context = source.getContext("2d")!;
      context.fillStyle = "#888888"; context.fillRect(0, 0, width, height);
      context.fillStyle = "#ff0000"; context.fillRect(0, 0, width * 0.2, height);
      context.fillStyle = "#0000ff"; context.fillRect(width * 0.8, 0, width * 0.2, height);
      const reference = await identityImage(await canvasBlob(source));
      const image = await loadImage(reference);
      const output = document.createElement("canvas");
      output.width = image.naturalWidth; output.height = image.naturalHeight;
      const ctx = output.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const sample = (x: number) => Array.from(ctx.getImageData(Math.floor(output.width * x), Math.floor(output.height / 2), 1, 1).data);
      results.push({ original: [width, height], resized: [output.width, output.height], left: sample(0.05), right: sample(0.95), type: reference.type });
    }
    return results;
  });
  for (const result of results) {
    const [w, h] = result.original;
    const [rw, rh] = result.resized;
    const scale = Math.min(1, 511 / Math.max(w, h));
    expect(rw).toBe(Math.max(1, Math.round(w * scale)));
    expect(rh).toBe(Math.max(1, Math.round(h * scale)));
    expect(result.left[0]).toBeGreaterThan(240);
    expect(result.left[2]).toBeLessThan(15);
    expect(result.right[2]).toBeGreaterThan(240);
    expect(result.right[0]).toBeLessThan(15);
    expect(result.type).toBe("image/jpeg");
  }
});
