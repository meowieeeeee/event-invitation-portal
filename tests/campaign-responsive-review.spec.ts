import { test, expect } from '@playwright/test';

test('Mobile form scroll and viewport fit', async ({ page }) => {
  for (const width of [320, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');
    const scroll = page.locator('.campaign-scroll');
    await expect(scroll).toBeVisible();
    await scroll.click();
    await expect(page.locator('.campaign-form')).toBeInViewport({ ratio: 0.99 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeInViewport();
  }
});
