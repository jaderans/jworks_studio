import { expect, test, type Page } from '@playwright/test';
import { SHOTS, freshSetup } from './helpers';

/** November 30, 2026: merch packages in the Merch Design Agreement, and the new Print Media Design Agreement. */

test.use({ timezoneId: 'Asia/Manila', viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

/** A new contract from a template with one package and one single item picked, saved as a PDF. */
async function contractPdf(page: Page, template: RegExp, picks: { section: RegExp; name: RegExp }[], file: string) {
  await page.goto('/#/docs/contracts');
  await page.getByRole('button', { name: 'New contract' }).first().click();
  await page.getByRole('radio', { name: template }).click();
  await page.getByRole('button', { name: 'Make the contract' }).click();
  const ct = page.getByRole('dialog').first();
  await expect(ct).toBeVisible();
  await ct.getByRole('group', { name: 'Part' }).getByRole('button', { name: 'Package & price' }).click();
  await ct.getByRole('button', { name: 'Add from the price list' }).click();
  const picker = page.getByRole('dialog', { name: 'Add from the price list' });
  const sections = picker.getByRole('navigation', { name: 'Price list sections' });
  for (const p of picks) {
    await sections.getByRole('button', { name: p.section }).click();
    await picker.getByRole('button', { name: p.name }).first().click();
  }
  await page.screenshot({ path: `${SHOTS}/${file}-picker.png` });
  // The package tiers come first, each with its turnaround, revisions and contents.
  await sections.getByRole('button', { name: picks[0].section }).click();
  await page.screenshot({ path: `${SHOTS}/${file}-tiers.png` });
  await picker.getByRole('button', { name: /Done/ }).click();
  // What the client receives, and the milestones dated from the package turnaround.
  await ct.getByRole('group', { name: 'Part' }).getByRole('button', { name: 'Client & dates' }).click();
  await ct.getByLabel('Project start date').fill('2026-12-01');
  await ct.getByRole('group', { name: 'Part' }).getByRole('button', { name: 'Schedule' }).click();
  await ct.getByRole('button', { name: 'Fill from the package and dates' }).click();
  await page.screenshot({ path: `${SHOTS}/${file}-schedule.png` });
  const download = page.waitForEvent('download');
  await ct.locator('.dialog-foot').getByRole('button', { name: 'PDF' }).click();
  const pdf = await download;
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  await pdf.saveAs(`${SHOTS}/${file}.pdf`);
  await page.keyboard.press('Escape');
  await expect(page.locator('.overlay')).toHaveCount(0);
}

test('merch packages and the print media contract', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-30T10:00:00+08:00') });
  await freshSetup(page);

  // 22 templates, the print media one among them.
  await page.goto('/#/docs/templates');
  await expect(page.locator('.template-card')).toHaveCount(22);
  await expect(page.locator('.template-card', { hasText: 'Print Media Design Agreement' })).toBeVisible();

  await contractPdf(
    page,
    /Merch Design Agreement/,
    [
      { section: /^Merch packages/, name: /Merch Essentials.*₱9,800/ },
      { section: /^Merch\b(?! packages| production)/, name: /Hand fan \(pamaypay\).*₱350/ },
    ],
    'merch-packages-contract',
  );

  await contractPdf(
    page,
    /Print Media Design Agreement/,
    [
      { section: /^Print media packages/, name: /Business Print Kit/ },
      { section: /^Print & stationery design/, name: /Billboard.*₱6,000/ },
    ],
    'print-media-contract',
  );
});
