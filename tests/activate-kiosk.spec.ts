import { test, expect } from "./fixtures";
import QRCode from "qrcode";
import { readFile } from "node:fs/promises";
import { CAMPAIGN } from "../src/activate/types";

test("Kiosk chỉ đọc ảnh QR, không gọi camera; kiểm tra lỗi, đọc tiếp và hiển thị LED", async ({
  page,
  context,
}, info) => {
  await page.route("**/api/logo?**", (route) =>
    route.fulfill({ status: 404, json: { error: "not found" } }),
  );
  await page.addInitScript(() => {
    (window as any).__cameraRequests = 0;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          (window as any).__cameraRequests++;
          throw new DOMException(
            "camera must not be requested",
            "NotAllowedError",
          );
        },
      },
    });
  });
  await page.goto("/create");
  // Exercise the real Cloudflare UI path without spending AI credits.
  await page.route("**/api/portrait/generate", async (route) => {
    await route.fulfill({
      contentType: "image/png",
      body: await readFile("public/studio/sample-portrait.png"),
    });
  });
  await page.getByLabel("Họ và tên", { exact: true }).fill("Lê Thảo Vy");
  await page
    .getByLabel("Ảnh chân dung", { exact: true })
    .setInputFiles("public/demo/portrait-3.png");
  await expect(
    page.getByAltText("Ảnh chân dung", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Tạo thiệp mời", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Duyệt và phát hành", exact: true })
    .click();
  const data = await page.evaluate(async () => {
    const { listInvites } = await import("/src/activate/db.ts");
    const v = (await listInvites())[0];
    return {
      id: v.id,
      code: v.code,
      png: [] as number[],
    };
  });
  data.png = Array.from(await QRCode.toBuffer(JSON.stringify({ v: 2, event: CAMPAIGN.id, invitation: data.code }), { width: 400 }));
  const led = await context.newPage();
  await led.setViewportSize({ width: 1920, height: 1080 });
  await led.goto("/led");
  await page.goto("/kiosk");
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(
    page.getByRole("status").filter({ hasText: "LED đang chờ Agent" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Bật camera|Tắt camera/ }),
  ).toHaveCount(0);
  await expect(page.locator("video")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Đọc mã QR trên thiệp", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Đọc QR từ PNG", { exact: true })).toBeVisible();
  const file = page.getByLabel("Đọc QR từ PNG", { exact: true });
  await file.setInputFiles({
    name: "bad.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("bad"),
  });
  await expect(
    page.getByRole("alert").filter({ hasText: "Hãy chọn ảnh" }),
  ).toBeVisible();
  await file.setInputFiles({
    name: "no-qr.png",
    mimeType: "image/png",
    buffer: await readFile("public/demo/portrait-1.png"),
  });
  await expect(
    page.getByRole("alert").filter({ hasText: "Không đọc được QR" }),
  ).toBeVisible();
  const qr = async (payload: unknown) => ({
    name: "qr.png",
    mimeType: "image/png",
    buffer: await QRCode.toBuffer(JSON.stringify(payload), {
      width: 600,
      margin: 4,
    }),
  });
  await file.setInputFiles(
    await qr({ v: 2, event: "another-event", invitation: data.code }),
  );
  await expect(
    page.getByRole("alert").filter({ hasText: "QR thuộc sự kiện khác" }),
  ).toBeVisible();
  await file.setInputFiles(
    await qr({ v: 2, event: CAMPAIGN.id, invitation: "unknown" }),
  );
  await expect(
    page.getByRole("alert").filter({ hasText: "Thiệp chưa phát hành" }),
  ).toBeVisible();
  await page.evaluate(async (id) => {
    const db = await import("/src/activate/db.ts");
    const v = (await db.getInvite(id))!;
    await db.patchInvite(id, {
      issued: { ...v.issued!, portrait: new Blob([], { type: "image/png" }) },
    });
  }, data.id);
  await file.setInputFiles(
    await qr({ v: 2, event: CAMPAIGN.id, invitation: data.code }),
  );
  await expect(
    page.getByRole("alert").filter({ hasText: "thiếu chân dung được duyệt" }),
  ).toBeVisible();
  await page.evaluate(async (id) => {
    const db = await import("/src/activate/db.ts");
    const v = (await db.getInvite(id))!;
    await db.patchInvite(id, {
      issued: { ...v.issued!, portrait: v.portrait! },
    });
  }, data.id);
  await file.setInputFiles({
    name: "thiep-da-phat-hanh.png",
    mimeType: "image/png",
    buffer: Buffer.from(data.png),
  });
  await expect(
    led.getByAltText("Chân dung đã duyệt Lê Thảo Vy", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "LED đã nhận lượt hiển thị" }),
  ).toBeVisible();
  await led.screenshot({ path: info.outputPath("led-1920.png") });
  await page.screenshot({
    path: info.outputPath("kiosk-tablet.png"),
    fullPage: true,
  });
  await expect(
    page.getByAltText("Thiệp đang đọc QR", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Đã chọn: thiep-da-phat-hanh.png", { exact: true }),
  ).toBeVisible();
  const beforeDuplicate = await page.evaluate(
    async () => (await (await import("/src/activate/db.ts")).getLed())!.id,
  );
  await file.setInputFiles({
    name: "thiep-da-phat-hanh.png",
    mimeType: "image/png",
    buffer: Buffer.from(data.png),
  });
  await expect(
    page.getByRole("alert").filter({ hasText: "Mã này đã được đọc" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      async () => (await (await import("/src/activate/db.ts")).getLed())!.id,
    ),
  ).toBe(beforeDuplicate);
  await page
    .getByRole("button", { name: "Đọc mã tiếp theo", exact: true })
    .click();
  await expect(
    page.getByAltText("Thiệp đang đọc QR", { exact: true }),
  ).toHaveCount(0);
  await file.setInputFiles({
    name: "doc-lai.png",
    mimeType: "image/png",
    buffer: Buffer.from(data.png),
  });
  await expect(
    page.getByRole("status").filter({ hasText: "LED đã nhận lượt hiển thị" }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).__cameraRequests)).toBe(0);
  await led.reload();
  await expect(
    led.getByAltText("Chân dung đã duyệt Lê Thảo Vy", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Đưa LED về cảnh chờ", exact: true })
    .click();
  await expect(led.locator(".led-screen.waiting")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

async function prepareLedInvite(page: import("@playwright/test").Page) {
  await page.goto("/kiosk");
  const data = await page.evaluate(async () => {
    const { withPortrait, publishReady } =
      await import("/src/activate/render.ts");
    const { saveInvite } = await import("/src/activate/db.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const { CAMPAIGN } = await import("/src/activate/types.ts");
    const original = await (await fetch("/demo/portrait-3.png")).blob(),
      now = Date.now();
    const record = await withPortrait(
      {
        id: crypto.randomUUID(),
        code: crypto.randomUUID(),
        eventId: CAMPAIGN.id,
        name: "Lê Thảo Vy",
        agency: "FPT",
        original,
        background: await campaignBackground(),
        command: "",
        sourceVersion: 1,
        revision: 0,
        rsvp: "pending",
        createdAt: now,
        updatedAt: now,
      },
      {
        blob: original,
        demo: true,
        selection: {
          model: "demo",
          style: "original",
          outfit: "suit",
          pose: "crossed",
          seed: 17,
          palette: ["#123456"],
        },
      },
    );
    const invite = publishReady(record);
    await saveInvite(invite);
    return {
      id: invite.id,
      code: invite.code,
      png: [] as number[],
    };
  });
  data.png = Array.from(await QRCode.toBuffer(JSON.stringify({ v: 2, event: CAMPAIGN.id, invitation: data.code }), { width: 400 }));
  return data;
}
async function scanLedInvite(
  page: import("@playwright/test").Page,
  png: number[],
) {
  await page.getByLabel("Đọc QR từ PNG", { exact: true }).setInputFiles({
    name: "issued.png",
    mimeType: "image/png",
    buffer: Buffer.from(png),
  });
}

test("LED mở sau khi quét vẫn nhận avatar; gửi lại không tạo trùng người", async ({
  page,
  context,
}) => {
  const data = await prepareLedInvite(page);
  await scanLedInvite(page, data.png);
  await expect(
    page.getByRole("status").filter({ hasText: "đang chờ LED xác nhận" }),
  ).toBeVisible();
  // Reproduce opening the LED tab after the old 3-second delivery window.
  await page.waitForTimeout(3500);
  const led = await context.newPage();
  await led.goto("/led");
  await expect(
    led.getByAltText("Chân dung đã duyệt Lê Thảo Vy", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "LED đã nhận lượt hiển thị" }),
  ).toBeVisible();
  const started = await page.evaluate(
    async () => (await (await import("/src/activate/db.ts")).getLed())!,
  );
  expect(started.scene!.visible).toHaveLength(1);
  expect(started.scene!.queue).toHaveLength(0);
  await page
    .getByRole("button", { name: "Hiển thị lại trên LED", exact: true })
    .click();
  await expect(
    led.getByAltText("Chân dung đã duyệt Lê Thảo Vy", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "LED đã nhận lượt hiển thị" }),
  ).toBeVisible();
});

test("LED và xác nhận kiosk tự đồng bộ khi BroadcastChannel bỏ lỡ thông báo", async ({
  page,
  context,
}, info) => {
  await context.addInitScript(() => {
    BroadcastChannel.prototype.postMessage = () => {};
  });
  const data = await prepareLedInvite(page);
  const led = await context.newPage();
  await led.goto("/led");
  await expect(led.locator(".led-screen.waiting")).toBeVisible();
  await scanLedInvite(page, data.png);
  await expect(
    led.getByAltText("Chân dung đã duyệt Lê Thảo Vy", { exact: true }),
  ).toBeVisible();
  await expect(
    led.getByAltText("Chân dung đã duyệt Lê Thảo Vy", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "LED đã nhận lượt hiển thị" }),
  ).toBeVisible();
  await led.screenshot({ path: info.outputPath("led-resynchronized.png") });
  await page
    .getByRole("button", { name: "Đưa LED về cảnh chờ", exact: true })
    .click();
  await expect(led.locator(".led-screen.waiting")).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "LED đã về cảnh chờ" }),
  ).toBeVisible();
});

test("LED tải ảnh lỗi báo về kiosk và chưa bắt đầu đếm giờ", async ({
  page,
  context,
}) => {
  const data = await prepareLedInvite(page);
  await page.evaluate(async (id) => {
    const { getInvite, patchInvite } = await import("/src/activate/db.ts");
    const v = (await getInvite(id))!;
    await patchInvite(id, {
      issued: {
        ...v.issued!,
        portrait: new Blob(["invalid image"], { type: "image/png" }),
      },
    });
  }, data.id);
  const led = await context.newPage();
  await led.goto("/led");
  await scanLedInvite(page, data.png);
  await expect(led.getByRole("alert")).toContainText(
    "LED không tải được ảnh chân dung",
  );
  await expect(page.getByRole("alert")).toContainText(
    "LED không tải được ảnh chân dung",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "LED đã nhận lượt hiển thị" }),
  ).toHaveCount(0);
  const state = await page.evaluate(
    async () => (await (await import("/src/activate/db.ts")).getLed())!,
  );
  expect(state.startedAt).toBeUndefined();
  expect(state.expiresAt).toBe(0);
});

test("Xác nhận cũ không đổi nhóm mới; gửi lại không nhân đôi avatar và xóa sẽ dọn cả nhóm", async ({
  page,
}) => {
  const data = await prepareLedInvite(page);
  const result = await page.evaluate(async (id) => {
    const { displayAgent, acknowledge, clearLed } =
      await import("/src/activate/led-bus.ts");
    const { getLed } = await import("/src/activate/db.ts");
    const { DEFAULT_SETTINGS } = await import("/src/activate/types.ts");
    const first = await displayAgent(id, DEFAULT_SETTINGS),
      second = await displayAgent(id, DEFAULT_SETTINGS);
    const ignored = await acknowledge(first);
    await acknowledge(second);
    const ready = (await getLed())!;
    await acknowledge(second);
    const repeated = (await getLed())!;
    const cleared = await clearLed(DEFAULT_SETTINGS);
    await acknowledge(second);
    const final = (await getLed())!;
    return {
      ignored: ignored === undefined,
      count: ready.scene!.visible.length,
      queue: ready.scene!.queue.length,
      sameStart: ready.startedAt === repeated.startedAt,
      clearId: cleared.id,
      finalId: final.id,
      finalCount: final.scene!.visible.length,
      finalQueue: final.scene!.queue.length,
    };
  }, data.id);
  expect(result).toMatchObject({
    ignored: true,
    count: 1,
    queue: 0,
    sameStart: true,
    finalCount: 0,
    finalQueue: 0,
  });
  expect(result.finalId).toBe(result.clearId);
});

// Legacy QR fixtures are generated in Node; new invitation PNGs have no QR.
async function prepareGroup(page: import("@playwright/test").Page) {
  await page.goto("/kiosk");
  const people = await page.evaluate(async () => {
    const { withPortrait, publishReady } =
      await import("/src/activate/render.ts");
    const { saveInvite } = await import("/src/activate/db.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const { CAMPAIGN } = await import("/src/activate/types.ts");
    const original = await (await fetch("/demo/portrait-3.png")).blob(),
      background = await campaignBackground();
    return Promise.all(
      Array.from({ length: 7 }, async (_, i) => {
        const now = Date.now();
        const invite = publishReady(
          await withPortrait(
            {
              id: crypto.randomUUID(),
              code: crypto.randomUUID(),
              eventId: CAMPAIGN.id,
              name: `Khách mời ${i + 1}`,
              agency: "FPT",
              original,
              background,
              command: "",
              sourceVersion: 1,
              revision: 0,
              rsvp: "pending",
              createdAt: now,
              updatedAt: now,
            },
            {
              blob: original,
              demo: true,
              selection: {
                model: "demo",
                style: "original",
                outfit: "suit",
                pose: "crossed",
                seed: i,
                palette: ["#123456"],
              },
            },
          ),
        );
        await saveInvite(invite);
        return {
          id: invite.id,
          code: invite.code,
          png: [] as number[],
        };
      }),
    );
  });
  return Promise.all(people.map(async person => ({ ...person, png: Array.from(await QRCode.toBuffer(JSON.stringify({ v: 2, event: CAMPAIGN.id, invitation: person.code }), { width: 400 })) })));
}

test("5 avatar lên ngay; người thứ 6 và 7 lần lượt chờ 10 giây rồi thay người lâu nhất", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000);
  const people = await prepareGroup(page);
  const led = await context.newPage();
  await led.setViewportSize({ width: 1920, height: 1080 });
  await led.goto("/led");
  const position = (id: string) =>
    led.locator(`[data-invitation-id="${id}"]`).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    });
  let centerPosition: number[] = [];
  for (let i = 0; i < 5; i++) {
    await scanLedInvite(page, people[i].png);
    await expect(
      led.getByAltText(`Chân dung đã duyệt Khách mời ${i + 1}`, {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: "LED đã nhận lượt hiển thị" }),
    ).toBeVisible();
    if (i === 0) centerPosition = await position(people[0].id);
    else expect(await position(people[0].id)).toEqual(centerPosition);
  }
  const stablePositions = await Promise.all(
    people.slice(0, 5).map((p) => position(p.id)),
  );
  const anchors = await led.locator(".led-portrait").evaluateAll((nodes) =>
    nodes
      .map((node) => {
        const img = node.querySelector("img")!,
          r = img.getBoundingClientRect();
        const scale = Math.min(
          r.width / img.naturalWidth,
          r.height / img.naturalHeight,
        );
        return {
          slot: Number(node.getAttribute("data-slot")),
          top: r.bottom - img.naturalHeight * scale,
        };
      })
      .sort((a, b) => a.slot - b.slot),
  );
  expect(anchors.map((p) => p.slot)).toEqual([0, 1, 2, 3, 4]);
  expect(anchors[2].top).toBeLessThan(anchors[1].top);
  expect(anchors[1].top).toBeLessThan(anchors[0].top);
  expect(anchors[2].top).toBeLessThan(anchors[3].top);
  expect(anchors[3].top).toBeLessThan(anchors[4].top);
  await expect(led.locator(".led-portrait img")).toHaveCount(5);
  await expect(
    led.locator(".led-agent-copy, .led-company, .led-lockup"),
  ).toHaveCount(0);
  const geometry = await led.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".led-screen")!,
      r = el.getBoundingClientRect(),
      css = getComputedStyle(el);
    return {
      w: r.width,
      h: r.height,
      vw: innerWidth,
      vh: innerHeight,
      bg: css.backgroundImage,
      repeat: css.backgroundRepeat,
      size: css.backgroundSize,
    };
  });
  expect(geometry.w).toBe(geometry.vw);
  expect(geometry.h).toBe(geometry.vh);
  expect(geometry.bg).toContain("Gemini_Generated_Image_t6y331t6y331t6y3.png");
  expect(geometry.repeat).toBe("no-repeat");
  expect(geometry.size).toBe("cover");
  await led.screenshot({ path: info.outputPath("led-five-avatars.png") });
  await scanLedInvite(page, people[5].png);
  await expect(
    page.getByRole("status").filter({ hasText: "Avatar đang chờ lượt 1" }),
  ).toBeVisible();
  const deadline = await page.evaluate(async () => {
    const db = await import("/src/activate/db.ts");
    for (let i = 0; i < 30; i++) {
      const v = await db.getLed();
      if (v?.scene?.nextAt) return v.scene.nextAt;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("LED did not start queue clock");
  });
  await scanLedInvite(page, people[6].png);
  await expect(
    page.getByRole("status").filter({ hasText: "Avatar đang chờ lượt 2" }),
  ).toBeVisible();
  await led.reload();
  await expect(led.locator(".led-portrait img")).toHaveCount(5);
  const sameDeadline = await page.evaluate(
    async () =>
      (await (await import("/src/activate/db.ts")).getLed())!.scene!.nextAt,
  );
  expect(sameDeadline).toBe(deadline);
  await page.waitForTimeout(Math.max(0, deadline - Date.now() - 1500));
  await expect(
    led.getByAltText("Chân dung đã duyệt Khách mời 6", { exact: true }),
  ).toHaveCount(0);
  await expect(
    led.getByAltText("Chân dung đã duyệt Khách mời 6", { exact: true }),
  ).toBeVisible({ timeout: 5000 });
  await expect(
    led.getByAltText("Chân dung đã duyệt Khách mời 1", { exact: true }),
  ).toHaveCount(0);
  expect(await position(people[5].id)).toEqual(centerPosition);
  for (let i = 1; i < 5; i++)
    expect(await position(people[i].id)).toEqual(stablePositions[i]);
  await expect(
    led.getByAltText("Chân dung đã duyệt Khách mời 7", { exact: true }),
  ).toHaveCount(0);
  await expect(
    led.getByAltText("Chân dung đã duyệt Khách mời 7", { exact: true }),
  ).toBeVisible({ timeout: 14000 });
  await expect(
    led.getByAltText("Chân dung đã duyệt Khách mời 2", { exact: true }),
  ).toHaveCount(0);
  expect(await position(people[6].id)).toEqual(stablePositions[1]);
  expect(
    await led
      .locator(".led-portrait")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute("data-invitation-id")),
      ),
  ).toEqual(people.slice(2).map((p) => p.id));
  await expect(led.locator(".led-portrait img")).toHaveCount(5);
  await page
    .getByRole("button", { name: "Đưa LED về cảnh chờ", exact: true })
    .click();
  await expect(led.locator(".led-screen.waiting")).toBeVisible();
  await expect(led.locator(".led-portrait")).toHaveCount(0);
  const cleared = await page.evaluate(
    async () => (await (await import("/src/activate/db.ts")).getLed())!,
  );
  expect(cleared.scene!.queue).toEqual([]);
  expect(cleared.scene!.nextAt).toBeUndefined();
});

test("Hàng đợi giữ mốc 10 giây khi quét thêm hoặc gửi trùng, và chỉ nhích một lượt sau khi nhóm mới sẵn sàng", async ({
  page,
}) => {
  const people = await prepareGroup(page);
  const result = await page.evaluate(
    async (ids) => {
      const { displayAgent, acknowledge, clearLed } =
        await import("/src/activate/led-bus.ts");
      const { getLed } = await import("/src/activate/db.ts");
      const { advanceLedState } = await import("/src/activate/led-state.ts");
      const { DEFAULT_SETTINGS } = await import("/src/activate/types.ts");
      for (const id of ids.slice(0, 5))
        await displayAgent(id, DEFAULT_SETTINGS);
      const sixth = await displayAgent(ids[5], DEFAULT_SETTINGS);
      await acknowledge(sixth);
      const first = (await getLed())!,
        deadline = first.scene!.nextAt!;
      const seventh = await displayAgent(ids[6], DEFAULT_SETTINGS);
      await acknowledge(seventh);
      const repeat = await displayAgent(ids[5], DEFAULT_SETTINGS);
      await acknowledge(repeat);
      const current = (await getLed())!;
      const early = advanceLedState(current, deadline - 1),
        next = advanceLedState(current, deadline);
      const paused = advanceLedState(next, deadline + 100_000);
      const cleared = await clearLed(DEFAULT_SETTINGS);
      await acknowledge(repeat);
      const final = (await getLed())!;
      return {
        deadline,
        unchanged: current.scene!.nextAt,
        visible: current.scene!.visible.map((p) => p.invitationId),
        queue: current.scene!.queue.map((p) => p.invitationId),
        noEarly: early === current,
        promoted: next.scene!.visible.map((p) => p.invitationId),
        remaining: next.scene!.queue.map((p) => p.invitationId),
        paused: paused === next,
        cleared:
          final.id === cleared.id &&
          final.scene!.queue.length === 0 &&
          final.scene!.visible.length === 0,
      };
    },
    people.map((p) => p.id),
  );
  expect(result.unchanged).toBe(result.deadline);
  expect(result.visible).toEqual(people.slice(0, 5).map((p) => p.id));
  expect(result.queue).toEqual(people.slice(5).map((p) => p.id));
  expect(result.noEarly).toBe(true);
  expect(result.promoted).toEqual(people.slice(1, 6).map((p) => p.id));
  expect(result.remaining).toEqual([people[6].id]);
  expect(result.paused).toBe(true);
  expect(result.cleared).toBe(true);
});

test("5 vị trí cố định được lấp từ giữa ra hai bên; người mới nhận đúng vị trí của người lâu nhất", async ({
  page,
}) => {
  await page.goto("/led");
  const result = await page.evaluate(async () => {
    const { enqueueLedState, advanceLedState, ledScene } =
      await import("/src/activate/led-state.ts");
    const { DEFAULT_SETTINGS } = await import("/src/activate/types.ts");
    let state: import("/src/activate/types.ts").LedState | undefined;
    for (let i = 0; i < 5; i++)
      state = enqueueLedState(
        state,
        `person-${i + 1}`,
        DEFAULT_SETTINGS,
        1000 + i,
      );
    const first = state!.scene!.visible.map((p) => ({
      id: p.invitationId,
      slot: p.slot,
    }));
    state = enqueueLedState(state, "person-6", DEFAULT_SETTINGS, 2000);
    state = enqueueLedState(state, "person-7", DEFAULT_SETTINGS, 2001);
    state.scene!.nextAt = 12000;
    const sixth = advanceLedState(state, 12000);
    sixth.scene!.nextAt = 22000;
    const seventh = advanceLedState(sixth, 22000);
    const legacy = ledScene({
      ...state,
      scene: {
        visible: first.map((p, i) => ({
          invitationId: p.id,
          requestId: `old-${i}`,
          queuedAt: i,
        })),
        queue: [],
      },
    });
    return {
      first,
      sixth: sixth.scene!.visible.map((p) => ({
        id: p.invitationId,
        slot: p.slot,
      })),
      seventh: seventh.scene!.visible.map((p) => ({
        id: p.invitationId,
        slot: p.slot,
      })),
      legacy: legacy.visible.map((p) => p.slot),
    };
  });
  expect(result.first.map((p) => p.slot)).toEqual([2, 1, 3, 0, 4]);
  expect(result.sixth).toEqual([
    { id: "person-2", slot: 1 },
    { id: "person-3", slot: 3 },
    { id: "person-4", slot: 0 },
    { id: "person-5", slot: 4 },
    { id: "person-6", slot: 2 },
  ]);
  expect(result.seventh).toEqual([
    { id: "person-3", slot: 3 },
    { id: "person-4", slot: 0 },
    { id: "person-5", slot: 4 },
    { id: "person-6", slot: 2 },
    { id: "person-7", slot: 1 },
  ]);
  expect(result.legacy).toEqual([2, 1, 3, 0, 4]);
});
