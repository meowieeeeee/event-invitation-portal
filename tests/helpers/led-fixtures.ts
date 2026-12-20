import { expect, type Page } from "@playwright/test";

export async function seedLedInvites(page: Page, count: number) {
  await page.goto("/kiosk");
  return page.evaluate(async (count) => {
    const { saveInvite } = await import("/src/activate/db.ts");
    const { withPortrait, publishReady } =
      await import("/src/activate/render.ts");
    const { campaignBackground } = await import("/src/activate/images.ts");
    const { CAMPAIGN, MODELS } = await import("/src/activate/types.ts");
    const portrait = await (await fetch("/studio/sample-portrait.png")).blob();
    const background = await campaignBackground();
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const now = Date.now(),
        id = crypto.randomUUID();
      const invite = await withPortrait(
        {
          id,
          code: crypto.randomUUID(),
          eventId: CAMPAIGN.id,
          name: `Khách chuyển động ${i + 1}`,
          agency: "FPT",
          original: portrait,
          background,
          sourceVersion: 1,
          revision: 0,
          rsvp: "pending",
          createdAt: now,
          updatedAt: now,
        },
        {
          blob: portrait,
          demo: false,
          selection: {
            style: "3d",
            model: MODELS.klein4b,
            outfit: "blazer",
            pose: "crossed",
            seed: i,
            palette: ["#123456"],
          },
        },
      );
      await saveInvite(publishReady(invite));
      ids.push(id);
    }
    return ids;
  }, count);
}

export async function displayLedInvite(page: Page, id: string) {
  return page.evaluate(async (id) => {
    const { displayAgent } = await import("/src/activate/led-bus.ts");
    const { DEFAULT_SETTINGS } = await import("/src/activate/types.ts");
    return (await displayAgent(id, DEFAULT_SETTINGS)).id;
  }, id);
}

export async function waitForLedAck(page: Page, id: string) {
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await (await import("/src/activate/db.ts")).getLedSnapshot()).ack
            ?.id,
      ),
    )
    .toBe(id);
}
