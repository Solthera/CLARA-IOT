import { test, expect } from '@playwright/test';

const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'ClaraAdmin2026!';
const VIEWER_PASS = process.env.VIEWER_PASSWORD || 'ClaraView2026!';

test('admin: manual control, autonomous sorting, reports and mobile navigation', async ({ page }) => {
  test.setTimeout(75000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASS);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await page.getByRole('link', { name: 'Robot operations', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByText('No physical robot connected')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Operation details' })).toBeVisible();
  await expect(page.getByLabel('Two ESP32 system architecture')).toBeHidden();
  await page.locator('summary').filter({ hasText: 'Device connections' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Two ESP32 system architecture')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.screenshot({ path: 'test-results/clara-overview-dark.png', fullPage: true });

  await page.goto('/control?mode=manual');
  await expect(page.getByRole('heading', { name: 'Robot controls', exact: true })).toBeVisible();
  if (await page.getByRole('button', { name: 'Activate Manual' }).count()) {
    await page.getByRole('button', { name: 'Activate Manual' }).click();
  }
  await expect(page.getByLabel('Base angle', { exact: true })).toBeEnabled({ timeout: 10000 });
  await page.getByLabel('Base angle', { exact: true }).fill('65');
  await page.getByRole('button', { name: 'Send Base angle', exact: true }).click();
  await expect(page.locator('.joint-control').first().locator('.joint-send strong')).toHaveText('65°', { timeout: 10000 });
  await page.screenshot({ path: 'test-results/clara-manual-dark.png', fullPage: true });

  await page.getByRole('tab', { name: 'PS4 controller' }).click();
  await page.getByRole('button', { name: 'Activate PS4 controller' }).click();
  await expect.poll(async () => (await page.request.get('/api/dashboard').then((r) => r.json())).state.mode).toBe('gamepad');
  await page.getByRole('button', { name: 'Test controller' }).click();
  await expect(page.getByText('Connect a controller, then press a button.')).toBeVisible();
  await expect(page.getByText('Firmware mapping pending')).toBeHidden();
  await page.screenshot({ path: 'test-results/clara-controller-dark.png', fullPage: true });
  await page.locator('summary').filter({ hasText: 'Connection & mapping' }).click();
  await expect(page.getByText('Firmware mapping pending')).toBeVisible();

  await page.getByRole('tab', { name: 'Autonomous' }).click();
  await expect(page.getByRole('button', { name: 'Save plan' })).toBeHidden();
  await page.getByRole('button', { name: 'Activate Autonomous' }).click();
  await expect(page.getByRole('button', { name: 'Start sorting' })).toBeEnabled({ timeout: 10000 });
  await page.getByRole('button', { name: 'Start sorting' }).click();
  const total = (await page.request.get('/api/dashboard').then((r) => r.json())).totals.total;
  await expect.poll(async () => (await page.request.get('/api/dashboard').then((r) => r.json())).totals.total, { timeout: 22000 }).toBeGreaterThan(total);
  await page.getByRole('button', { name: 'Stop robot' }).click();
  await expect(page.getByRole('button', { name: 'Start sorting' })).toBeEnabled({ timeout: 10000 });
  await page.screenshot({ path: 'test-results/clara-autonomous-dark.png', fullPage: true });

  for (const [url, title] of [
    ['/monitoring', 'Sensors'],
    ['/monitoring/ir', 'IR lanes'],
    ['/diagnostics', 'Servo diagnostics'],
    ['/history', 'History'],
    ['/data', 'Import & export'],
    ['/reports', 'Reports'],
    ['/settings', 'System settings'],
    ['/rfid', 'RFID cards'],
  ]) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page.locator('.loading')).toHaveCount(0);
  }

  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Measurement summary' })).toBeVisible();
  await page.pdf({ path: 'test-results/clara-report.pdf', format: 'A4', printBackground: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/operations');
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/clara-overview-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('navigation', { name: 'Application navigation' }).getByRole('link', { name: 'All sensors', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sensors', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('workspace: search, unified sidebar, shared session and sign out', async ({ page, context }) => {
  await page.goto('/dashboard');
  await page.getByLabel('Password', { exact: true }).fill(ADMIN_PASS);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(page.locator('.portal-app-card')).toHaveCount(4);
  await page.getByRole('textbox', { name: 'Search applications' }).fill('sensor');
  await expect(page.locator('.portal-app-card')).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Search applications' }).fill('does-not-exist');
  await expect(page.getByText('No matching applications')).toBeVisible();
  await page.getByRole('button', { name: 'Show all applications' }).click();

  await page.getByRole('link', { name: 'Sensor monitoring', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Application navigation' }).getByRole('link')).toHaveCount(17);
  await page.getByRole('navigation', { name: 'Application navigation' }).getByRole('link', { name: 'Power & energy' }).click();
  await expect(page.locator('h1')).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Power & energy', exact: true })).toBeVisible();

  const other = await context.newPage();
  await other.goto('/reports');
  await expect(other.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  await page.goto('/dashboard');
  await other.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.bringToFront();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible({ timeout: 10000 });
});

test('viewer: controls and import are read-only', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Username', { exact: true }).fill('pengamat');
  await page.getByLabel('Password', { exact: true }).fill(VIEWER_PASS);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Workspace', exact: true })).toBeVisible();
  await page.goto('/control?mode=manual');
  await expect(page.getByRole('button', { name: 'Send Base angle', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Stop robot' })).toBeDisabled();
  await page.getByRole('tab', { name: 'Autonomous' }).click();
  await expect(page.getByRole('button', { name: 'Start sorting' })).toBeDisabled();
  await page.locator('summary').filter({ hasText: 'Destination plan' }).click();
  await expect(page.getByRole('button', { name: 'Save plan' })).toBeDisabled();
  await page.locator('summary').filter({ hasText: 'Test a simulated box' }).click();
  await expect(page.getByRole('button', { name: 'Queue box' })).toBeDisabled();
  await page.goto('/data');
  await expect(page.getByRole('button', { name: 'Validate & preview' })).toBeDisabled();
});
