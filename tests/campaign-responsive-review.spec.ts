import { test, expect } from '@playwright/test';

test('Mobile form scroll and viewport fit', async ({ page }) => {
  for (const width of [320, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');
    // Login screen: no scroll button over the hero.
    await expect(page.locator('.campaign-scroll')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeInViewport();
  }
});
