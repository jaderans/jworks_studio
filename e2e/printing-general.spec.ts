import { expect, test } from '@playwright/test';
import { SHOTS, freshSetup, horizontalOverflow, overlappingFields } from './helpers';

test.use({ timezoneId: 'Asia/Manila', viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

test('general printing, its own prices, the price list, printing on a quote, and an email campaign', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-22T10:00:00+08:00') });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshSetup(page);

  // A menu board on sintra board with a stand (+₱100), and laminated business cards.
  await page.getByRole('link', { name: 'Printing', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Printing', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'New service order' }).click();
  const d = page.getByRole('dialog', { name: 'New service order' });
  await d.getByLabel('Name', { exact: true }).fill('Hilway Cafe');
  await d.getByRole('button', { name: 'General printing', exact: true }).click();
  await d.getByLabel('What to print').selectOption('menu-boards');
  await d.getByLabel('Size', { exact: true }).selectOption('a4');
  await d.getByLabel('On sintra board, with a stand').check();
  await d.getByLabel('How many').fill('2');
  await expect(d.getByText('Menu boards, A4 (8.3 × 11.7 in) · on sintra board, with a stand: 2 × ₱250.00 = ₱500')).toBeVisible();
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await d.getByLabel('What to print').selectOption('business-cards');
  await d.getByLabel('Laminated, matte or glossy').check();
  await d.getByLabel('How many').fill('100');
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await expect(d.locator('.list-item', { hasText: 'Business cards' })).toContainText('₱1,000');
  await expect(d.locator('.wf-row.total')).toContainText('₱1,500');
  await expect(d.getByText('Ready in 1–3 working days after the proof is approved.')).toBeVisible();
  expect(await overlappingFields(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/printing-general-order.png`, fullPage: true });
  await d.getByRole('button', { name: 'Save service order' }).click();
  await expect(d).toBeHidden();
  const card = page.getByRole('article', { name: /^Printing COM-/ });
  await expect(card).toContainText('₱1,500 · no payment yet');
  const slip = page.waitForEvent('download');
  await card.getByRole('button', { name: /Quote slip for COM-/ }).click();
  expect((await slip).suggestedFilename()).toMatch(/COM-\d+ - Hilway Cafe - printing\.pdf/);

  // The owner's own printing prices: a dearer A4 menu board, and a new product with an add-on.
  await page.getByRole('button', { name: 'Printing prices' }).click();
  const ps = page.getByRole('dialog', { name: 'General printing prices' });
  await ps.getByLabel('Price of Menu boards A4 (8.3 × 11.7 in)').fill('160');
  await ps.getByRole('button', { name: 'Add a product' }).click();
  const tarp = ps.locator('.shop-product').last();
  await tarp.getByLabel('Product', { exact: true }).fill('Tarpaulin');
  await tarp.getByLabel('Size of Tarpaulin').fill('2 × 3 ft');
  await tarp.getByLabel('Price of Tarpaulin 2 × 3 ft').fill('180');
  await tarp.getByRole('button', { name: 'Add an add-on' }).click();
  await tarp.getByLabel('Add-on 1 of Tarpaulin').fill('With eyelets');
  await tarp.getByLabel('With eyelets on Tarpaulin 2 × 3 ft').fill('20');
  await page.screenshot({ path: `${SHOTS}/printing-prices.png` });
  await ps.getByRole('button', { name: 'Save prices' }).click();
  await expect(ps).toBeHidden();
  await page.getByRole('button', { name: 'New service order' }).click();
  await d.getByRole('button', { name: 'General printing', exact: true }).click();
  await d.getByLabel('What to print').selectOption('menu-boards');
  await expect(d.getByLabel('Size', { exact: true }).locator('option', { hasText: 'A4 (8.3 × 11.7 in) · ₱160 each' })).toHaveCount(1);
  await d.getByLabel('What to print').selectOption({ label: 'Tarpaulin · from ₱180' });
  await d.getByLabel('With eyelets').check();
  await expect(d.getByText('Tarpaulin, 2 × 3 ft · with eyelets: 1 × ₱200.00 = ₱200')).toBeVisible();
  await d.getByRole('button', { name: 'Cancel' }).click();

  // The price list to send.
  await page.getByRole('button', { name: 'Price list' }).click();
  const pl = page.getByRole('dialog', { name: 'Printing price list' });
  await pl.getByLabel('Prepared for').fill('Hilway Cafe');
  const list = page.waitForEvent('download');
  await pl.getByRole('button', { name: 'PDF' }).click();
  expect((await list).suggestedFilename()).toMatch(/printing price list - Hilway Cafe\.pdf$/);
  await page.keyboard.press('Escape');
  await expect(pl).toBeHidden();

  // Printing on a quote: QR standees on sintra with a stand, and sticker sheets.
  await page.goto('/#/docs/quotes');
  await page.getByRole('button', { name: 'New quote' }).click();
  const quote = page.getByRole('dialog', { name: /^Quote / });
  await quote.getByRole('button', { name: 'Add printing' }).click();
  const ap = page.getByRole('dialog', { name: 'Add printing to the quote' });
  await ap.getByLabel('What to print').selectOption('qr-standees');
  await ap.getByLabel('On sintra board, with a stand').check();
  await ap.getByLabel('How many').fill('3');
  await ap.getByRole('button', { name: 'Add to the quote' }).click();
  await ap.getByRole('button', { name: 'Sticker sheets', exact: true }).click();
  await ap.getByRole('button', { name: 'Add to the quote' }).click();
  await expect(ap.locator('.print-lines li')).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/quote-add-printing.png` });
  await ap.getByRole('button', { name: 'Done' }).click();
  await expect(quote.getByLabel('Line').first()).toHaveValue('Business QR standees, 4 × 6 in · on sintra board, with a stand');
  // 3 × ₱160 + 3 sheets × ₱80.
  await expect(quote.getByText('₱720').first()).toBeVisible();
  const pdf = page.waitForEvent('download');
  await quote.getByRole('button', { name: 'PDF' }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);
  await page.keyboard.press('Escape');

  // An email campaign from a ready-made email, with the Mailmeteor results.
  await page.goto('/#/campaigns');
  await page.getByRole('button', { name: 'Email campaign' }).click();
  const ec = page.getByRole('dialog', { name: 'New email campaign' });
  await ec.getByLabel('Ready-made email').selectOption('stickers-orgs');
  await ec.getByRole('button', { name: 'Use this email' }).click();
  await expect(ec.getByLabel('Subject')).toHaveValue('Stickers for {{ Organizations }}?');
  await expect(ec.getByLabel('Email', { exact: true })).toHaveValue(/Sticker sheets from ₱50 per A4 sheet/);
  await ec.getByLabel('Campaign name').fill('Stickers for orgs, December');
  await ec.getByLabel('Preview it for').fill('UPV Art Society');
  await expect(ec.getByLabel('Email preview')).toContainText('Stickers for UPV Art Society?');
  await page.screenshot({ path: `${SHOTS}/email-campaign-email.png` });
  await ec.getByRole('button', { name: 'List & sending' }).click();
  await ec.getByLabel('Started').fill('2026-12-09');
  await ec.getByLabel('Ended').fill('2026-12-15');
  await ec.getByLabel('Recipient list').fill('Student orgs, Iloilo');
  await ec.getByLabel('Recipients').fill('498');
  await ec.getByRole('button', { name: 'Results' }).click();
  await ec.getByLabel('Sent').fill('467');
  await ec.getByLabel('Opens').fill('2');
  await ec.getByLabel('Replies').fill('2');
  await ec.getByLabel('Failures').fill('31');
  await expect(ec.getByText('6.2% · Bounced or couldn’t send.')).toBeVisible();
  await ec.getByRole('button', { name: 'Save email campaign' }).click();
  await expect(ec).toBeHidden();
  const camp = page.getByRole('button', { name: /Stickers for orgs, December/ });
  await expect(camp).toContainText('467/498 sent · 2 replies (0.4%) · 31 failed');
  await expect(camp).toContainText('done');
  await camp.click();
  const detail = page.getByRole('dialog', { name: 'Stickers for orgs, December' });
  await expect(detail.getByLabel('Email results')).toContainText('6.2%');
  await expect(detail.getByText(/Tracking was off/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/email-campaign-results.png`, fullPage: true });
  await detail.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit Stickers for orgs, December' }).getByLabel('Subject')).toHaveValue('Stickers for {{ Organizations }}?');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByLabel('Kind').selectOption('social');
  await expect(page.getByRole('button', { name: /Stickers for orgs, December/ })).toHaveCount(0);

  // Phones: nothing wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/#/printing', '/#/campaigns']) {
    await page.goto(path);
    await page.waitForTimeout(300);
    expect(await horizontalOverflow(page), path).toBeLessThanOrEqual(1);
  }
  await page.goto('/#/printing');
  await page.screenshot({ path: `${SHOTS}/printing-phone.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('sticker sheet volume discount from 15 sheets, and button pins at the bulk price from 100', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-22T10:00:00+08:00') });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshSetup(page);
  await page.goto('/#/printing');
  await page.getByRole('button', { name: 'New service order' }).click();
  const d = page.getByRole('dialog', { name: 'New service order' });
  await d.getByLabel('Name', { exact: true }).fill('UPV Art Society');
  await expect(d.getByText(/Sheet discount: 5% off the sheets from 15 A4 sheets in one order, up to 15% from 50/)).toBeVisible();
  // 10 die-cut premium sheets: no discount yet.
  await d.getByLabel('Cut').selectOption('die');
  await d.getByLabel('A4 sheets').fill('10');
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await expect(d.locator('.print-discount')).toHaveCount(0);
  // 10 more (another design): 20 sheets, 6% off ₱1,800.
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await expect(d.locator('.print-discount')).toContainText('Volume discount: 20 A4 sheets, 6% off the sticker sheets');
  await expect(d.locator('.print-discount')).toContainText('−₱108');
  await expect(d.getByRole('button', { name: /Remove Volume discount/ })).toHaveCount(0);
  // 100 button pins, 58 mm: the bulk price.
  await d.getByRole('button', { name: 'General printing', exact: true }).click();
  await d.getByLabel('What to print').selectOption('button-pins');
  await expect(d.getByLabel('Size', { exact: true }).locator('option', { hasText: '58 mm (2.25 in) · ₱35 each, ₱25 from 100' })).toHaveCount(1);
  await d.getByLabel('How many').fill('100');
  await expect(d.getByText('Button pins, 58 mm (2.25 in) · bulk price (100+): 100 × ₱25.00 = ₱2,500')).toBeVisible();
  await d.getByRole('button', { name: 'Add to the order' }).click();
  // ₱1,800 − ₱108 + ₱2,500
  await expect(d.locator('.wf-row.total')).toContainText('₱4,192');
  await page.screenshot({ path: `${SHOTS}/printing-volume-discount.png`, fullPage: true });
  // Removing a design drops the order under 15 sheets, and the discount with it.
  await d.locator('.list-item').first().getByRole('button', { name: /^Remove / }).click();
  await expect(d.locator('.print-discount')).toHaveCount(0);
  await d.getByRole('button', { name: 'Save service order' }).click();
  await expect(d).toBeHidden();

  // The rate card's tiers, and the price list with them.
  await page.getByRole('button', { name: 'Sticker rates' }).click();
  const rc = page.getByRole('dialog', { name: 'Sticker printing rate card' });
  await expect(rc.getByLabel('Tier 1: from how many sheets')).toHaveValue('15');
  await expect(rc.getByLabel('Tier 8: percent off')).toHaveValue('15');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Price list' }).click();
  const pl = page.getByRole('dialog', { name: 'Printing price list' });
  const list = page.waitForEvent('download');
  await pl.getByRole('button', { name: 'PDF' }).click();
  await (await list).saveAs(`${SHOTS}/printing-price-list-volume.pdf`);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
