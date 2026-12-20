import { test, expect, type Page } from "./fixtures";

async function png(page: Page, kind: "logo" | "portrait") {
  return Buffer.from(
    await page.evaluate((kind) => {
      const c = document.createElement("canvas");
      c.width = kind === "logo" ? 240 : 480;
      c.height = kind === "logo" ? 100 : 640;
      const g = c.getContext("2d")!;
      if (kind === "logo") {
        g.fillStyle = "#214ccf";
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = "white";
        g.font = "bold 64px Arial";
        g.fillText("TEST", 24, 74);
      } else {
        g.fillStyle = "#f1cda5";
        g.beginPath();
        g.ellipse(240, 160, 90, 120, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#666c84";
        g.beginPath();
        g.roundRect(70, 265, 340, 375, 80);
        g.fill();
      }
      return c.toDataURL("image/png").split(",")[1];
    }, kind),
    "base64",
  );
}
async function mockAI(page: Page) {
  const portrait = await png(page, "portrait");
  const calls: FormData[] = [];
  await page.route("**/api/portrait/generate", async (route) => {
    const r = route.request();
    calls.push(
      await new Request("http://test.local", {
        method: "POST",
        headers: { "Content-Type": r.headers()["content-type"] },
        body: r.postDataBuffer()!,
      }).formData(),
    );
    await route.fulfill({ contentType: "image/png", body: portrait });
  });
  return calls;
}
async function fill(page: Page) {
  await page
    .getByLabel("Họ và tên", { exact: true })
    .fill("Nguyễn Thị Hoàng Anh Ánh Dương");
  await page
    .getByLabel("Ảnh chân dung", { exact: true })
    .setInputFiles("public/demo/portrait-2.png");
}
async function create(page: Page) {
  await page
    .getByRole("button", { name: "Tạo thiệp mời", exact: true })
    .click();
  await expect(page).toHaveURL(/\/invitations\/[\w-]+$/);
  await expect(
    page.getByRole("button", { name: "Duyệt và phát hành", exact: true }),
  ).toBeEnabled();
}
async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { listInvites } = await import("/src/activate/db.ts");
    const v = (await listInvites())[0];
    const hash = async (b?: Blob) =>
      b
        ? Array.from(
            new Uint8Array(
              await crypto.subtle.digest("SHA-256", await b.arrayBuffer()),
            ),
          ).join(",")
        : "";
    const { decodeQR } = await import("/src/activate/qr.ts");
    return {
      id: v.id,
      code: v.code,
      company: v.branding?.company,
      source: v.branding?.logoSource,
      logo: await hash(v.branding?.logo),
      issuedLogo: await hash(v.issued?.branding?.logo),
      revision: v.revision,
      issuedRevision: v.issued?.revision,
      qr: await decodeQR(new File([v.preview!], "card.png", { type: "image/png" })).then(() => true, () => false),
    };
  });
}

test.beforeEach(async ({ page }) => {
  // These journeys never invoke paid services or search third-party company sites.
  await page.route("**/api/logo?**", (route) =>
    route.fulfill({ status: 404, json: { error: "not found" } }),
  );
  await page.goto("/create");
});

test("Tạo thiệp chỉ cần tên và ảnh, không có công ty/logo hoặc thao tác đổi ảnh; tạo lại và phát hành vẫn hoạt động", async ({ page }, info) => {
  const runtime: string[] = [];
  page.on("pageerror", (error) => runtime.push(error.message));
  let logoRequests = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/logo")) logoRequests++;
  });
  const calls = await mockAI(page);
  await expect(page.getByLabel("Tên công ty / đại lý", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Logo công ty · Tự động hoặc tải lên", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Ảnh nền thiệp", { exact: true })).toBeVisible();
  await expect(page.getByText("Tùy chọn thêm", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: "/tmp/event-portal-create-simple-desktop.png", fullPage: true });
  await fill(page);
  await create(page);
  for (const label of ["Đổi ảnh", "Đổi công ty / logo"])
    await expect(page.getByRole("button", { name: label, exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Ảnh chân dung thay thế")).toHaveCount(0);
  const before = await snapshot(page);
  expect(before.company).toBe("");
  expect(before.logo).toBe("");
  expect(before.qr).toBe(false);
  await page.getByRole("button", { name: "Tạo lại", exact: true }).click();
  await expect.poll(() => calls.length).toBe(2);
  await expect(page.getByRole("button", { name: "Tạo lại", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Duyệt và phát hành", exact: true }).click();
  await expect(page.getByRole("button", { name: "Tải thiệp", exact: true })).toBeVisible();
  expect((await snapshot(page)).qr).toBe(false);
  expect(logoRequests).toBe(0);
  await page.screenshot({ path: "/tmp/event-portal-invitation-simple-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "/tmp/event-portal-invitation-simple-mobile.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("link", { name: "Tạo thiệp", exact: true }).click();
  await expect(page.getByLabel("Tên công ty / đại lý", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Ảnh nền thiệp", { exact: true })).toBeVisible();
  await page.screenshot({ path: "/tmp/event-portal-create-simple-mobile.png", fullPage: true });
  expect(runtime).toEqual([]);
});

test("AI nhận riêng ảnh cận tay và pose, ảnh gốc vẫn là identity; nền thiệp ghép sau", async ({
  page,
}) => {
  const calls = await mockAI(page);
  await fill(page);
  await create(page);
  const form = calls[0];
  expect(form.get("model")).toContain("klein-4b");
  expect(form.get("prompt")).toContain(
    "Input image 1 is ONLY a close-up hand-anatomy reference",
  );
  expect(form.get("prompt")).toContain("Image 0 is the identity reference");
  for (const name of ["input_image_0", "input_image_1"]) {
    const b = form.get(name) as Blob;
    expect(b.size).toBeGreaterThan(100);
    const dims = await page.evaluate(
      async ({ data, type }) => {
        const bitmap = await createImageBitmap(
          new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
            type,
          }),
        );
        const result = [bitmap.width, bitmap.height];
        bitmap.close();
        return result;
      },
      {
        data: Buffer.from(await b.arrayBuffer()).toString("base64"),
        type: b.type,
      },
    );
    expect(Math.max(...dims)).toBeLessThanOrEqual(511);
  }
});

for (const [width, height] of [
  [900, 1200],
  [1600, 900],
  [1000, 1000],
  [2400, 1000],
  [720, 1600],
]) {
  test(`PNG ${width}×${height}: công ty góc phải, tên dài vừa khung và không có QR`, async ({
    page,
  }, info) => {
    const result = await page.evaluate(
      async ({ width, height }) => {
        const { renderCard } = await import("/src/activate/render.ts");
        const { campaignBackground, canvasBlob, loadImage } =
          await import("/src/activate/images.ts");
        const { decodeQR } = await import("/src/activate/qr.ts");
        const bg = document.createElement("canvas");
        bg.width = width;
        bg.height = height;
        const g = bg.getContext("2d")!;
        g.drawImage(
          await loadImage(await campaignBackground()),
          0,
          0,
          width,
          height,
        );
        const p = document.createElement("canvas");
        p.width = 480;
        p.height = 640;
        const pc = p.getContext("2d")!;
        pc.fillStyle = "#b8b6cf";
        pc.fillRect(70, 80, 340, 560);
        const draws: {
          text: string;
          x: number;
          y: number;
          W: number;
          H: number;
        }[] = [];
        const original = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (
          text,
          x,
          y,
          maxWidth,
        ) {
          draws.push({
            text,
            x,
            y,
            W: this.canvas.width,
            H: this.canvas.height,
          });
          if (maxWidth === undefined) original.call(this, text, x, y);
          else original.call(this, text, x, y, maxWidth);
        };
        let blob: Blob;
        try {
          blob = await renderCard({
            name: "Nguyễn Thị Hoàng Anh Ánh Dương",
            agency: "Công ty Công nghệ Việt Nam FPT",
            portrait: await canvasBlob(p),
            background: await canvasBlob(bg),
            code: "ratio-qr",
          });
        } finally {
          CanvasRenderingContext2D.prototype.fillText = original;
        }
        const bitmap = await createImageBitmap(blob);
        const size = [bitmap.width, bitmap.height];
        bitmap.close();
        return {
          draws,
          size,
          qr: await decodeQR(new File([blob], "card.png", { type: "image/png" })).then(() => true, () => false),
        };
      },
      { width, height },
    );
    const company = result.draws.filter((d) =>
      /Công ty|Công nghệ|Việt Nam FPT/.test(d.text),
    );
    expect(company.length).toBeGreaterThan(0);
    expect(company.every((d) => d.x > d.W * 0.55 && d.y < d.H * 0.2)).toBe(
      true,
    );
    expect(result.qr).toBe(false);
    expect(result.size[0] / result.size[1]).toBeCloseTo(width / height, 2);
  });
}

test("Cập nhật bố cục thiệp cũ giữ logo riêng và bản đã phát hành", async ({
  page,
}) => {
  const calls = await mockAI(page);
  await fill(page);
  await create(page);
  // A legacy record keeps its uploaded logo even though the editor is removed.
  const logo = await png(page, "logo");
  await page.evaluate(async (base64) => {
    const { listInvites, saveInvite } = await import("/src/activate/db.ts");
    const { renderCard } = await import("/src/activate/render.ts");
    const record = (await listInvites())[0];
    const next = {
      ...record,
      agency: "FPT",
      branding: {
        company: "FPT", title: "", subtitle: "",
        logo: await (await fetch(`data:image/png;base64,${base64}`)).blob(),
        logoSource: "upload",
      },
      revision: record.revision + 1,
    };
    next.preview = await renderCard(next);
    await saveInvite(next);
  }, logo.toString("base64"));
  await page
    .getByRole("button", { name: "Duyệt và phát hành", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Tải thiệp", exact: true }),
  ).toBeVisible();
  const before = await snapshot(page);
  await page.evaluate(async () => {
    const { listInvites, patchInvite } = await import("/src/activate/db.ts");
    await patchInvite((await listInvites())[0].id, { layoutVersion: 7 });
  });
  await page.reload();
  // Pixel-only repairs update the saved card without changing approval/revision.
  await expect(
    page.getByRole("button", { name: "Tải thiệp", exact: true }),
  ).toBeVisible();
  const after = await snapshot(page);
  expect(after.revision).toBe(before.revision);
  expect(after.logo).toBe(before.logo);
  expect(after.issuedLogo).toBe(before.issuedLogo);
  expect(after.issuedRevision).toBe(before.issuedRevision);
  expect(after.qr).toBe(before.qr);
  expect(calls).toHaveLength(1);
});

test("Ghép cảnh giữ mặt rõ, ánh sáng và chi tiết nền đi qua phần thân dưới", async ({
  page,
}) => {
  const pixels = await page.evaluate(async () => {
    const { drawPortraitInScene } =
      await import("/src/activate/portrait-scene.ts");
    const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
    const bg = document.createElement("canvas");
    bg.width = bg.height = 400;
    const g = bg.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "#501010";
    g.fillRect(0, 0, 400, 400);
    g.fillStyle = "#ffee99";
    g.fillRect(0, 318, 400, 8);
    const p = document.createElement("canvas");
    p.width = p.height = 400;
    const pc = p.getContext("2d")!;
    pc.fillStyle = "#2040e0";
    pc.fillRect(80, 0, 240, 400);
    await drawPortraitInScene(g, await loadImage(await canvasBlob(p)), {
      x: 0,
      y: 0,
      w: 400,
      h: 400,
    });
    const pixel = (x: number, y: number) =>
      Array.from(g.getImageData(x, y, 1, 1).data);
    return {
      face: pixel(200, 100),
      line: pixel(200, 322),
      body: pixel(200, 310),
      foot: pixel(200, 398),
      outside: pixel(10, 100),
    };
  });
  expect(pixels.face[2]).toBeGreaterThan(pixels.face[0] * 3);
  expect(pixels.line[0]).toBeGreaterThan(pixels.body[0] + 40);
  expect(pixels.foot[0]).toBeGreaterThan(pixels.foot[2] * 3);
  expect(pixels.outside.slice(0, 3)).toEqual([80, 16, 16]);
});

test("Tách nền không khoét môi, bóng tóc và không xử lý lại PNG đã trong suốt", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { cutoutPortrait } = await import("/src/activate/design.ts");
    const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 320;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#ff00ff";
    ctx.fillRect(0, 0, 240, 320);
    ctx.fillStyle = "#edb68e";
    ctx.fillRect(65, 40, 110, 180);
    // Brown hair/shadow touches the key background; lip color resembles the old fallback key.
    ctx.fillStyle = "rgb(186,68,138)";
    ctx.fillRect(175, 65, 12, 100);
    ctx.fillStyle = "rgb(210,40,140)";
    ctx.fillRect(100, 165, 40, 12);
    ctx.fillStyle = "#ff00ff";
    ctx.fillRect(115, 120, 5, 5); // A facial detail may exactly match the key color.
    ctx.fillStyle = "#46506a";
    ctx.fillRect(60, 225, 125, 95);
    ctx.fillStyle = "#ff00ff";
    ctx.fillRect(100, 250, 40, 24); // Enclosed space between arms and clothing.
    const raw = await canvasBlob(canvas);
    const first = await cutoutPortrait(raw),
      second = await cutoutPortrait(first),
      third = await cutoutPortrait(second);
    const sample = async (blob: Blob) => {
      ctx.clearRect(0, 0, 240, 320);
      ctx.drawImage(await loadImage(blob), 0, 0);
      return {
        lip: ctx.getImageData(120, 170, 1, 1).data[3],
        hair: ctx.getImageData(180, 100, 1, 1).data[3],
        nose: ctx.getImageData(117, 122, 1, 1).data[3],
        gap: ctx.getImageData(120, 260, 1, 1).data[3],
        bg: ctx.getImageData(10, 10, 1, 1).data[3],
      };
    };
    return {
      first: await sample(first),
      second: await sample(second),
      third: await sample(third),
      reused: first === second && second === third,
    };
  });
  expect(result.first).toEqual({
    lip: 255,
    hair: 255,
    nose: 255,
    gap: 0,
    bg: 0,
  });
  expect(result.second).toEqual(result.first);
  expect(result.third).toEqual(result.first);
  expect(result.reused).toBe(true);
});

test("Ảnh AI nguyên bản được giữ để phục hồi matte; đổi bố cục giữ nguyên portrait và bản phát hành", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { withPortrait, publishReady, upgradeInviteDesign } =
      await import("/src/activate/render.ts");
    const { DESIGN_VERSION, PORTRAIT_MATTE_VERSION } =
      await import("/src/activate/design.ts");
    const { canvasBlob, loadImage, campaignBackground } =
      await import("/src/activate/images.ts");
    const { saveInvite, patchInvite, getInvite } =
      await import("/src/activate/db.ts");
    const { CAMPAIGN, MODELS } = await import("/src/activate/types.ts");
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = 320;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "rgb(222,2,140)";
    g.fillRect(0, 0, 240, 320);
    g.fillStyle = "#edb68e";
    g.fillRect(65, 40, 110, 180);
    g.fillStyle = "rgb(210,40,140)";
    g.fillRect(100, 165, 40, 12);
    const raw = await canvasBlob(c),
      now = Date.now();
    const selection = {
      style: "3d" as const,
      outfit: "suit" as const,
      pose: "crossed" as const,
      seed: 17,
      palette: ["#123456"],
      model: MODELS.klein4b,
    };
    const base = {
      id: crypto.randomUUID(),
      code: crypto.randomUUID(),
      eventId: CAMPAIGN.id,
      name: "Kiệt Trần Thế",
      agency: "FPT",
      original: raw,
      background: await campaignBackground(),
      command: "",
      sourceVersion: 1,
      revision: 0,
      rsvp: "pending" as const,
      createdAt: now,
      updatedAt: now,
    };
    const next = await withPortrait(base, {
      blob: raw,
      selection,
      demo: false,
    });
    const hash = async (b: Blob) =>
      Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await b.arrayBuffer()),
        ),
      ).join(",");
    const published = publishReady(next);
    await saveInvite(published);
    const oldCard = await hash(published.issued!.card);
    // Simulate pixels erased by the old matte, retaining the original AI response.
    g.clearRect(0, 0, 240, 320);
    g.drawImage(await loadImage(next.portrait!), 0, 0);
    g.clearRect(100, 165, 40, 12);
    const damaged = await canvasBlob(c);
    const old = await patchInvite(next.id, {
      portrait: damaged,
      portraitMatteVersion: PORTRAIT_MATTE_VERSION - 1,
    });
    const restored = await upgradeInviteDesign(old);
    g.clearRect(0, 0, 240, 320);
    g.drawImage(await loadImage(restored.portrait!), 0, 0);
    const lip = g.getImageData(120, 170, 1, 1).data[3],
      bg = g.getImageData(10, 10, 1, 1).data[3];
    // A later layout-only migration must never re-key this processed PNG.
    const before = await hash(restored.portrait!);
    const moved = await patchInvite(next.id, {
      layoutVersion: DESIGN_VERSION - 1,
    });
    const updated = await upgradeInviteDesign(moved);
    const saved = (await getInvite(next.id))!;
    return {
      rawPreserved: (await hash(saved.portraitSource!)) === (await hash(raw)),
      lip,
      bg,
      matte: saved.portraitMatteVersion,
      expectedMatte: PORTRAIT_MATTE_VERSION,
      layout: saved.layoutVersion,
      expectedLayout: DESIGN_VERSION,
      unchangedPortrait: (await hash(updated.portrait!)) === before,
      issuedUnchanged: (await hash(saved.issued!.card)) === oldCard,
      code: saved.code === base.code,
    };
  });
  expect(result).toMatchObject({
    rawPreserved: true,
    lip: 255,
    bg: 0,
    unchangedPortrait: true,
    issuedUnchanged: true,
    code: true,
  });
  expect(result.matte).toBe(result.expectedMatte);
  expect(result.layout).toBe(result.expectedLayout);
});

test("Dọn mảng hồng kín giữa tóc và vai nhưng giữ màu môi/mũi bên trong mặt", async ({
  page,
}) => {
  const pixels = await page.evaluate(async () => {
    const { cutoutPortrait } = await import("/src/activate/design.ts");
    const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = 320;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "rgb(222,2,140)";
    g.fillRect(0, 0, 240, 320);
    g.fillStyle = "#50321e";
    g.fillRect(40, 45, 160, 180);
    g.fillStyle = "#edb68e";
    g.fillRect(80, 65, 80, 120);
    g.fillStyle = "rgb(222,2,140)";
    g.fillRect(47, 130, 24, 70); // Upper-body pocket, enclosed by long hair and shoulder.
    g.fillRect(169, 110, 24, 70);
    g.fillRect(116, 112, 6, 5); // Same color as studio background, inside the face.
    g.fillRect(100, 150, 40, 12);
    const matte = await cutoutPortrait(await canvasBlob(c));
    g.clearRect(0, 0, 240, 320);
    g.drawImage(await loadImage(matte), 0, 0);
    const alpha = (x: number, y: number) => g.getImageData(x, y, 1, 1).data[3];
    return {
      left: alpha(55, 150),
      right: alpha(180, 130),
      nose: alpha(118, 114),
      lip: alpha(120, 155),
      face: alpha(125, 100),
      hair: alpha(42, 100),
    };
  });
  expect(pixels).toEqual({
    left: 0,
    right: 0,
    nose: 255,
    lip: 255,
    face: 255,
    hair: 255,
  });
});

test("Khử viền hồng pha màu ở cạnh tóc bằng alpha mềm, không bào vùng tóc đặc", async ({
  page,
}) => {
  const pixels = await page.evaluate(async () => {
    const { cutoutPortrait } = await import("/src/activate/design.ts");
    const { canvasBlob, loadImage } = await import("/src/activate/images.ts");
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = 320;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "rgb(222,2,140)";
    g.fillRect(0, 0, 240, 320);
    g.fillStyle = "rgb(151,26,85)";
    g.fillRect(36, 41, 168, 188); // 50% brown hair, 50% key pink.
    g.fillStyle = "rgb(80,50,30)";
    g.fillRect(40, 45, 160, 180);
    g.fillStyle = "rgb(160,40,120)";
    g.fillRect(36, 130, 4, 30); // Reflected pink, not a linear key mixture.
    const matte = await cutoutPortrait(await canvasBlob(c));
    g.clearRect(0, 0, 240, 320);
    g.drawImage(await loadImage(matte), 0, 0);
    return {
      edge: Array.from(g.getImageData(38, 100, 1, 1).data),
      reflectedEdge: Array.from(g.getImageData(38, 145, 1, 1).data),
      hair: Array.from(g.getImageData(60, 100, 1, 1).data),
      outside: g.getImageData(10, 10, 1, 1).data[3],
    };
  });
  expect(pixels.hair).toEqual([80, 50, 30, 255]);
  expect(pixels.outside).toBe(0);
  expect(pixels.edge[3]).toBeGreaterThan(90);
  expect(pixels.edge[3]).toBeLessThan(170);
  expect(pixels.edge[0]).toBeLessThan(90);
  expect(pixels.edge[2]).toBeLessThan(40);
  expect(pixels.reflectedEdge[3]).toBe(255);
  expect(pixels.reflectedEdge[2]).toBeLessThan(60);
});
