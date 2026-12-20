import { test, expect } from "./fixtures";

for (const keepSource of [true, false]) {
  test(`Ảnh nhân viên cũ tự tách lại cả bản đã chọn, giữ pose/lượt/RSVP (${keepSource ? "còn ảnh AI gốc" : "chỉ còn ảnh lỗi"})`, async ({ page }) => {
    let aiCalls = 0;
    await page.route("**/api/portrait/generate", route => { aiCalls++; return route.abort(); });
    await page.goto("/join");
    const before = await page.evaluate(async keepSource => {
      const store = await import("/src/activate/employees/storage.ts");
      const { withPortrait, renderCard } = await import("/src/activate/render.ts");
      const { campaignBackground, canvasBlob } = await import("/src/activate/images.ts");
      const { CAMPAIGN, MODELS } = await import("/src/activate/types.ts");
      const { openDB } = await import("/tests/helpers/server-db.ts");
      const { loginEmployee } = await import("/src/activate/employees/session.ts");
      const c = document.createElement("canvas"); c.width = 240; c.height = 320;
      const g = c.getContext("2d")!;
      const gradient = g.createLinearGradient(0, 0, 240, 320);
      gradient.addColorStop(0, "rgb(159,50,100)"); gradient.addColorStop(1, "rgb(142,48,89)");
      g.fillStyle = gradient; g.fillRect(0, 0, 240, 320);
      g.fillStyle = "#50321e"; g.fillRect(45, 50, 150, 185);
      g.fillStyle = "#edb68e"; g.fillRect(80, 65, 80, 120);
      g.fillStyle = "#263d59"; g.fillRect(30, 230, 180, 90);
      const raw = await canvasBlob(c), now = Date.now();
      await store.importEmployees([{ row: 2, code: "MAT001", name: "Khách sửa nền" }], "matte.xlsx");
      const employee = (await store.findEmployee("MAT001"))!;
      const { attempt } = await store.reserveGeneration(employee.id, crypto.randomUUID(), { concept: "royal", portraitStyle: "photo", pose: "faster", conceptDescription: "" });
      const image = await withPortrait({ id: attempt.invitationId, employeeId: employee.id, code: crypto.randomUUID(), eventId: CAMPAIGN.id, name: employee.name, agency: "", original: raw, background: await campaignBackground(), sourceVersion: 1, revision: 0, rsvp: "pending", createdAt: now, updatedAt: now }, { blob: raw, demo: false, selection: { style: "photo", concept: "royal", outfit: "royal", pose: "faster", seed: 7, palette: ["#123456"], model: MODELS.klein4b } });
      await store.completeGeneration(attempt.id, image);
      await store.selectEmployeeInvitation(employee.id, image.id);
      await store.respondEmployee(employee.id, "yes");
      const db = await openDB("activate-employees-v1");
      const current = await db.get("invitations", image.id);
      const broken = { ...current, portrait: raw, portraitSource: keepSource ? raw : undefined, portraitMatteVersion: 8 };
      broken.preview = await renderCard(broken);
      broken.issued = { ...current.issued, portrait: raw, portraitSource: keepSource ? raw : undefined, portraitMatteVersion: 8, card: broken.preview };
      await db.put("invitations", broken);
      const participant = await db.get("employees", employee.id);
      const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).join(",");
      loginEmployee(employee.id);
      const result = { id: image.id, employeeId: employee.id, generated: participant.generated, pending: participant.pending, selectedId: participant.selectedId, rsvp: participant.rsvp, respondedAt: participant.respondedAt, preferences: participant.preferences, selection: broken.selection, original: await hash(broken.original), raw: keepSource ? await hash(raw) : undefined, issuedAt: broken.issued.issuedAt, revision: broken.revision, oldCard: await hash(broken.issued.card) };
      db.close();
      return result;
    }, keepSource);
    await page.goto("/employee/result");
    await expect(page.locator(".employee-result-card.is-selected")).toContainText("Faster");
    await expect(page.locator(".employee-quota strong")).toHaveText("1/5");
    await expect(page.getByRole("button", { name: "Đã xác nhận tham dự", exact: true })).toBeDisabled();
    const after = await page.evaluate(async ({ id, employeeId }) => {
      const { openDB } = await import("/tests/helpers/server-db.ts");
      const { loadImage } = await import("/src/activate/images.ts");
      const { getEmployeeInvitation } = await import("/src/activate/employees/storage.ts");
      const db = await openDB("activate-employees-v1");
      const image = await db.get("invitations", id), employee = await db.get("employees", employeeId);
      const sample = async (blob: Blob) => {
        const img = await loadImage(blob), c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext("2d")!; g.drawImage(img, 0, 0);
        return { edge: g.getImageData(10, 10, 1, 1).data[3], dark: g.getImageData(10, 300, 1, 1).data[3], face: Array.from(g.getImageData(120, 100, 1, 1).data) };
      };
      const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).join(",");
      const card = await hash(image.issued.card);
      const second = await getEmployeeInvitation(id);
      const result = { generated: employee.generated, pending: employee.pending, selectedId: employee.selectedId, rsvp: employee.rsvp, respondedAt: employee.respondedAt, preferences: employee.preferences, selection: image.selection, original: await hash(image.original), raw: image.portraitSource ? await hash(image.portraitSource) : undefined, issuedAt: image.issued.issuedAt, revision: image.revision,
        matte: image.portraitMatteVersion, issuedMatte: image.issued.portraitMatteVersion, portrait: await sample(image.portrait), issuedPortrait: await sample(image.issued.portrait), card, stable: card === await hash(second!.issued!.card) };
      db.close();
      return result;
    }, before);
    const { id, employeeId, oldCard, ...metadata } = before;
    expect(after).toMatchObject({ ...metadata, matte: 10, issuedMatte: 10, portrait: { edge: 0, dark: 0, face: [237, 182, 142, 255] }, issuedPortrait: { edge: 0, dark: 0, face: [237, 182, 142, 255] }, stable: true });
    expect(after.card).not.toBe(oldCard);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Tải thiệp PNG", exact: true }).click();
    expect((await download).suggestedFilename()).toBe("thiep-MAT001.png");
    expect(aiCalls).toBe(0);
  });
}

test("Sửa bản phát hành khác bản nháp không lấy nhầm ảnh AI hoặc đổi pose đã phát hành", async ({ page }) => {
  await page.goto("/join");
  const result = await page.evaluate(async () => {
    const { repairCardImages, withPortrait, publishReady } = await import("/src/activate/render.ts");
    const { campaignBackground, canvasBlob, loadImage } = await import("/src/activate/images.ts");
    const { CAMPAIGN, MODELS } = await import("/src/activate/types.ts");
    const template = await loadImage(await (await fetch("/studio/sample-portrait.png")).blob());
    const raw = async (body: string) => {
      const c = document.createElement("canvas"); c.width = 240; c.height = 320;
      const g = c.getContext("2d")!;
      g.fillStyle = "rgb(130,24,75)"; g.fillRect(0, 0, 240, 320);
      // A real portrait silhouette is required by semantic segmentation. Colour only
      // the existing garment so the two saved revisions can still be distinguished.
      const layer = document.createElement("canvas"); layer.width = 240; layer.height = 320;
      const garment = layer.getContext("2d")!; garment.drawImage(template,0,0,240,320);
      garment.globalCompositeOperation = "source-atop"; garment.fillStyle = body; garment.fillRect(0,230,240,90);
      g.drawImage(layer,0,0);
      return canvasBlob(c);
    };
    const first = await raw("#b43520"), second = await raw("#264a87"), now = Date.now();
    const selection = { style: "photo", concept: "business", outfit: "suit", pose: "stronger", seed: 1, palette: ["#123456"], model: MODELS.klein4b };
    const current = publishReady(await withPortrait({ id: crypto.randomUUID(), code: crypto.randomUUID(), eventId: CAMPAIGN.id, name: "Khách giữ lựa chọn", agency: "", original: first, background: await campaignBackground(), sourceVersion: 1, revision: 0, rsvp: "yes", createdAt: now, updatedAt: now }, { blob: first, selection, demo: false }));
    const draft = { ...current, revision: current.revision + 1, portrait: second, portraitSource: second, portraitMatteVersion: 6, selection: { ...selection, pose: "better" }, issued: { ...current.issued!, portrait: first, portraitSource: undefined, portraitMatteVersion: 6 } };
    const fixed = await repairCardImages(draft);
    const body = async (blob: Blob) => {
      const c = document.createElement("canvas"); c.width = 240; c.height = 320;
      const g = c.getContext("2d")!; g.drawImage(await loadImage(blob), 0, 0);
      return Array.from(g.getImageData(120, 270, 1, 1).data);
    };
    return { draft: await body(fixed.portrait!), issued: await body(fixed.issued!.portrait), draftPose: fixed.selection!.pose, issuedPose: fixed.issued!.selection.pose, issuedAt: fixed.issued!.issuedAt === current.issued!.issuedAt };
  });
  expect(result).toEqual({ draft: [38, 74, 135, 255], issued: [180, 53, 32, 255], draftPose: "better", issuedPose: "stronger", issuedAt: true });
});
