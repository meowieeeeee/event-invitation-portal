import { test as base, expect } from "@playwright/test";
export { chromium } from "@playwright/test";
export type { Page, BrowserContext } from "@playwright/test";

export const test = base.extend<{ isolatedDatabase: void }>({
  isolatedDatabase: [async ({ request }, use) => {
    const response = await request.post("/api/data/test/reset", { data: {} });
    expect(response.ok()).toBe(true);
    await use();
  }, { auto: true }],
});
export { expect };
