import { test, expect } from '@playwright/test';

const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'ClaraAdmin2026!';

test('theme persistence, keyboard tooltip and account pages', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASS);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(page.getByRole('region', { name: 'Live monitoring summary' })).toBeVisible();
  await expect(page.getByRole('link', { name: /System alerts/ })).toBeVisible();
  const card = page.getByRole('link', { name: 'Robot operations', exact: true });
  await card.focus();
  await expect(page.locator('#description-operations')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#description-operations')).toBeHidden();
  await expect(card.locator('p')).toHaveCount(0);

  await page.getByRole('button', { name: 'Use light theme' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({ path: 'test-results/clara-workspace-light.png', fullPage: true });

  await page.goto('/account');
  await expect(page.getByLabel('Display name')).not.toHaveValue('');
  await page.goto('/notifications');
  await expect(page.getByRole('heading', { name: 'System alerts' })).toBeVisible();
  await page.goto('/cycles');
  await expect(page.getByRole('heading', { name: 'Sorting results' })).toBeVisible();
  await expect(page.getByText('Loading sorting results…')).toHaveCount(0);
});

test('touch tooltip does not navigate or overflow', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto(process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3001');
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASS);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  const info = page.getByRole('button', { name: 'Info Robot operations', exact: true });
  await info.tap();
  await expect(page.locator('#description-operations')).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await info.tap();
  await expect(page.locator('#description-operations')).toBeHidden();
  await page.getByRole('link', { name: 'Robot operations', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await context.close();
});

test('all workspaces fit both themes on desktop and mobile', async ({ page }) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASS);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Workspace', exact: true })).toBeVisible();

  const routes = [
    'dashboard',
    'operations',
    'control?mode=manual',
    'control?mode=gamepad',
    'control?mode=auto',
    'monitoring',
    'monitoring/color',
    'monitoring/ir',
    'monitoring/gripper',
    'monitoring/power',
    'diagnostics',
    'history',
    'data',
    'reports',
    'settings',
    'rfid',
    'account',
    'notifications',
    'cycles',
  ];

  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => localStorage.setItem('clara-theme', t), theme);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const route of routes) {
        await page.goto('/' + route);
        await expect(page.locator('h1')).toHaveCount(1);
        await expect(page.locator('.loading')).toHaveCount(0);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `${theme} ${width} ${route}`,
        ).toBe(true);
        if (
          width === 1440 &&
          theme === 'light' &&
          ['operations', 'control?mode=manual', 'control?mode=auto', 'monitoring'].includes(route)
        ) {
          await page.screenshot({
            path: `test-results/clara-${route.replace('?mode=', '-')}-light.png`,
            fullPage: true,
          });
        }
      }
    }
  }
  expect(errors).toEqual([]);
});
