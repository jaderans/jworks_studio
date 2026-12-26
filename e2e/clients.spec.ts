import { expect, test } from '@playwright/test';
import { SHOTS, freshSetup, horizontalOverflow } from './helpers';

test.use({ timezoneId: 'Asia/Manila', viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

test('Clients: a summary row, cards with who to call, one stage at a time on phones, and call or email in one tap', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-26T10:00:00+08:00') });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshSetup(page);

  // Two clients: a café (an inquiry) and a student council (made active).
  for (const [name, kind] of [['Sample Bean Cafe', 'business'], ['Demo University Student Council', 'student-org']] as const) {
    await page.goto('/#/clients');
    await page.getByRole('button', { name: 'Add a client' }).first().click();
    await page.getByLabel('Name (business, org or person)').fill(name);
    await page.getByRole('dialog').getByLabel('Kind', { exact: true }).selectOption(kind);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    const d = page.getByRole('dialog', { name: new RegExp(name) });
    // The dialog puts the cursor in its first field as it opens; type after that.
    await expect(d.getByLabel('Name', { exact: true })).toBeFocused();
    await d.getByLabel('Contact person').fill(name === 'Sample Bean Cafe' ? 'Ana Reyes' : 'Paolo Cruz');
    await d.getByLabel('Phone').fill(name === 'Sample Bean Cafe' ? '0917 555 0101' : '0918 555 0202');
    await d.getByLabel('Email').fill(name === 'Sample Bean Cafe' ? 'hello@samplebean.example' : 'council@demo-uni.example');
    if (name !== 'Sample Bean Cafe') await d.getByLabel('Stage').selectOption('active');
    await d.getByRole('button', { name: 'Save' }).click();
    // The summary: call and email in one tap.
    await expect(d.getByRole('link', { name: /^Call / })).toHaveAttribute('href', /^tel:09/);
    await expect(d.getByRole('link', { name: /^Email / })).toHaveAttribute('href', /^mailto:/);
    if (name === 'Sample Bean Cafe') await page.screenshot({ path: `${SHOTS}/client-summary.png` });
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
  }

  await page.goto('/#/clients');
  const stats = page.locator('.client-stats');
  await expect(stats.locator('.stat', { hasText: 'Clients' }).first()).toContainText('2');
  await expect(stats.locator('.stat', { hasText: 'In the pipeline' })).toContainText('1');
  await expect(stats.locator('.stat', { hasText: 'Active now' })).toContainText('1');
  // The card says who to talk to.
  await expect(page.getByRole('region', { name: 'Inquiry' }).locator('.client-card')).toContainText('Ana Reyes · 0917 555 0101');
  await page.screenshot({ path: `${SHOTS}/clients-pipeline.png`, fullPage: true });

  // Phones: the stages as chips, one at a time.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/clients');
  const stage = page.getByRole('group', { name: 'Stage' });
  await expect(stage.getByRole('button', { name: /Inquiry/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Inquiry' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Active' })).toBeHidden();
  await stage.getByRole('button', { name: /Active/ }).click();
  await expect(page.getByRole('region', { name: 'Active' }).getByText('Demo University Student Council')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Inquiry' })).toBeHidden();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${SHOTS}/clients-phone.png`, fullPage: true });
  await page.getByRole('region', { name: 'Active' }).getByText('Demo University Student Council').click();
  const d = page.getByRole('dialog', { name: /Demo University Student Council/ });
  await expect(d.locator('.client-summary')).toContainText('Paolo Cruz');
  await expect(d.getByLabel('Name', { exact: true })).toHaveValue('Demo University Student Council');
  await page.waitForTimeout(400);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: `${SHOTS}/client-phone.png`, fullPage: true });
  expect(errors).toEqual([]);
});
