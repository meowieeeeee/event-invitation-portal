import { test, expect, type Page } from "./fixtures";
import {
  seedLedInvites,
  displayLedInvite,
  waitForLedAck,
} from "./helpers/led-fixtures";

async function observeMotion(page: Page) {
  await page.addInitScript(() => {
    const log = {
      samples: [] as { id: string; opacity: number; y: number }[],
      confirmations: [] as number[][],
    };
    (window as any).__ledMotion = log;
    new MutationObserver((records) => {
      for (const record of records) {
        const element = record.target;
        if (
          !(element instanceof HTMLElement) ||
          !element.matches(".led-portrait-motion")
        )
          continue;
        const css = getComputedStyle(element);
        log.samples.push({
          id: element.closest<HTMLElement>(".led-portrait")!.dataset
            .invitationId!,
          opacity: Number(css.opacity),
          y:
            css.transform === "none"
              ? 0
              : new DOMMatrixReadOnly(css.transform).m42,
        });
      }
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    });
    window.addEventListener("activate-led", () => {
      log.confirmations.push(
        [...document.querySelectorAll(".led-portrait-motion")].map((node) =>
          Number(getComputedStyle(node).opacity),
        ),
      );
    });
  });
}

test("Avatar xuất hiện bằng fade/translate, chỉ xác nhận khi xong; người đang có không chạy lại", async ({
  page,
  context,
}) => {
  const ids = await seedLedInvites(page, 3);
  const led = await context.newPage();
  await led.emulateMedia({ reducedMotion: "no-preference" });
  await observeMotion(led);
  const errors: string[] = [];
  led.on("pageerror", (error) => errors.push(error.message));
  await led.goto("/led");
  const firstRequest = await displayLedInvite(page, ids[0]);
  await waitForLedAck(page, firstRequest);
  const first = led.locator(`[data-invitation-id="${ids[0]}"]`);
  const bounds = await first.boundingBox();
  const samples = await led.evaluate(() => (window as any).__ledMotion.samples);
  expect(
    samples.some((s: any) => s.id === ids[0] && s.opacity > 0 && s.opacity < 1),
  ).toBe(true);
  expect(samples.some((s: any) => s.id === ids[0] && s.y > 1)).toBe(true);
  await expect(first.locator(".led-portrait-motion")).toHaveCSS(
    "transform",
    "none",
  );
  await expect(first.locator(".led-portrait-motion")).toHaveCSS("opacity", "1");
  await led.evaluate(() => {
    (window as any).__ledMotion.samples = [];
    (window as any).__firstAvatar = document.querySelector(
      ".led-portrait-motion",
    );
  });
  const secondRequest = await displayLedInvite(page, ids[1]);
  await waitForLedAck(page, secondRequest);
  expect(await first.boundingBox()).toEqual(bounds);
  expect(
    await first
      .locator(".led-portrait-motion")
      .evaluate((node) => node === (window as any).__firstAvatar),
  ).toBe(true);
  const next = await led.evaluate(() => (window as any).__ledMotion);
  expect(
    next.samples.some(
      (s: any) => s.id === ids[1] && s.opacity > 0 && s.opacity < 1,
    ),
  ).toBe(true);
  expect(
    next.samples.filter((s: any) => s.id === ids[0] && s.opacity < 1),
  ).toEqual([]);
  expect(next.confirmations.length).toBeGreaterThan(0);
  expect(
    next.confirmations.every((opacities: number[]) =>
      opacities.every((opacity) => opacity === 1),
    ),
  ).toBe(true);
  await displayLedInvite(page, ids[2]);
  await expect(
    led.locator(`[data-invitation-id="${ids[2]}"] img`),
  ).toBeAttached();
  const clearedId = await page.evaluate(async () => {
    const { clearLed } = await import("/src/activate/led-bus.ts");
    const { DEFAULT_SETTINGS } = await import("/src/activate/types.ts");
    return (await clearLed(DEFAULT_SETTINGS)).id;
  });
  await waitForLedAck(page, clearedId);
  await led.waitForTimeout(1200);
  await expect(led.locator(".led-portrait")).toHaveCount(0);
  await waitForLedAck(page, clearedId);
  expect(errors).toEqual([]);
});

test("Giảm chuyển động: avatar hiển thị ngay, không trượt/phóng và không chạy lại khi đổi tùy chọn", async ({
  page,
  context,
}) => {
  const [id] = await seedLedInvites(page, 1);
  const led = await context.newPage();
  await led.emulateMedia({ reducedMotion: "reduce" });
  await observeMotion(led);
  await led.goto("/led");
  await waitForLedAck(page, await displayLedInvite(page, id));
  const avatar = led.locator(".led-portrait-motion");
  await expect(avatar).toHaveCSS("opacity", "1");
  await expect(avatar).toHaveCSS("transform", "none");
  await led.emulateMedia({ reducedMotion: "no-preference" });
  await led.waitForTimeout(250);
  await expect(avatar).toHaveCSS("opacity", "1");
  const samples = await led.evaluate(() => (window as any).__ledMotion.samples);
  expect(samples.some((s: any) => s.opacity > 0 && s.opacity < 1)).toBe(false);
  expect(samples.some((s: any) => s.y !== 0)).toBe(false);
});
