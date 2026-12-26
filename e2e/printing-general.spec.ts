import { expect, test } from '@playwright/test';
import { SHOTS, freshSetup, horizontalOverflow, overlappingFields } from './helpers';

test.use({ timezoneId: 'Asia/Manila', viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

test('Production: general printing, its own prices, the price list, printing on a quote, and an email campaign', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-22T10:00:00+08:00') });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshSetup(page);

  // A menu board on sintra board with a stand (+₱100), and laminated business cards.
  await page.getByRole('link', { name: 'Production', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Production', level: 1 })).toBeVisible();
  for (const t of ['Orders', 'Products & rates', 'Price list']) await expect(page.getByRole('navigation', { name: 'Production pages' }).getByRole('link', { name: t })).toBeVisible();
  await page.getByRole('button', { name: 'New order' }).click();
  const d = page.getByRole('dialog', { name: 'New order' });
  for (const t of ['Stickers', 'Button pins', 'Art prints', 'General printing', 'Other']) await expect(d.getByRole('group', { name: 'Order type' }).getByRole('button', { name: t, exact: true })).toBeVisible();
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
  await d.getByRole('button', { name: 'Save the order' }).click();
  await expect(d).toBeHidden();
  const card = page.getByRole('article', { name: /^Printing COM-/ });
  await expect(card).toContainText('Printing');
  await expect(page.locator('.production-stats')).toContainText('Open orders');
  await expect(card).toContainText('₱1,500 · no payment yet');
  const slip = page.waitForEvent('download');
  await card.getByRole('button', { name: /Quote slip for COM-/ }).click();
  expect((await slip).suggestedFilename()).toMatch(/COM-\d+ - Hilway Cafe - printing\.pdf/);

  // The owner's own printing prices: a dearer A4 menu board, and a new product with an add-on.
  await page.getByRole('navigation', { name: 'Production pages' }).getByRole('link', { name: 'Products & rates' }).click();
  await expect(page.getByRole('heading', { name: 'Products & rates', level: 1 })).toBeVisible();
  for (const t of ['Sticker printing', 'Button pins', 'Art prints', 'General printing']) await expect(page.getByRole('region', { name: t })).toBeVisible();
  await page.getByRole('button', { name: 'Edit printing prices' }).click();
  const ps = page.getByRole('dialog', { name: 'General printing prices' });
  await ps.getByLabel('Price of Menu boards A4 (8.3 × 11.7 in)').fill('160');
  await ps.getByRole('button', { name: 'Add a product' }).click();
  const cal = ps.locator('.shop-product').last();
  await cal.getByLabel('Product', { exact: true }).fill('Desk calendar');
  await cal.getByLabel('Size of Desk calendar').fill('A5');
  await cal.getByLabel('Price of Desk calendar A5').fill('180');
  await cal.getByRole('button', { name: 'Add an add-on' }).click();
  await cal.getByLabel('Add-on 1 of Desk calendar').fill('With stand');
  await cal.getByLabel('With stand on Desk calendar A5').fill('20');
  await page.screenshot({ path: `${SHOTS}/printing-prices.png` });
  await ps.getByRole('button', { name: 'Save prices' }).click();
  await expect(ps).toBeHidden();
  await expect(page.getByRole('region', { name: 'General printing' })).toContainText('Desk calendar');
  await page.getByRole('navigation', { name: 'Production pages' }).getByRole('link', { name: 'Orders' }).click();
  await page.getByRole('button', { name: 'New order' }).click();
  await d.getByRole('button', { name: 'General printing', exact: true }).click();
  await d.getByLabel('What to print').selectOption('menu-boards');
  await expect(d.getByLabel('Size', { exact: true }).locator('option', { hasText: 'A4 (8.3 × 11.7 in) · ₱160 each' })).toHaveCount(1);
  await d.getByLabel('What to print').selectOption({ label: 'Desk calendar · from ₱180' });
  await d.getByLabel('With stand').check();
  await expect(d.getByText('Desk calendar, A5 · with stand: 1 × ₱200.00 = ₱200')).toBeVisible();
  await d.getByRole('button', { name: 'Cancel' }).click();

  // The price list to send.
  await page.getByRole('navigation', { name: 'Production pages' }).getByRole('link', { name: 'Price list' }).click();
  const pl = page.getByRole('region', { name: 'Make the price list' });
  for (const t of ['Sticker printing', 'Button pins', 'Art prints', 'General printing']) await expect(pl.getByLabel(t)).toBeChecked();
  await pl.getByLabel('Prepared for').fill('Hilway Cafe');
  const list = page.waitForEvent('download');
  await pl.getByRole('button', { name: 'PDF' }).click();
  expect((await list).suggestedFilename()).toMatch(/production price list - Hilway Cafe\.pdf$/);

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
  await ap.getByRole('button', { name: 'Stickers', exact: true }).click();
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
  for (const path of ['/#/production', '/#/production/products', '/#/production/prices', '/#/campaigns']) {
    await page.goto(path);
    await page.waitForTimeout(300);
    expect(await horizontalOverflow(page), path).toBeLessThanOrEqual(1);
  }
  await page.goto('/#/production/products');
  await page.screenshot({ path: `${SHOTS}/production-products-phone.png`, fullPage: true });
  await page.goto('/#/production');
  await page.screenshot({ path: `${SHOTS}/printing-phone.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('the Sticker & Pins rate card: sheet discount from 15 sheets, pin bands across designs, and art prints', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-26T10:00:00+08:00') });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await freshSetup(page);
  await page.goto('/#/production');
  await page.getByRole('button', { name: 'New order' }).click();
  const d = page.getByRole('dialog', { name: 'New order' });
  await d.getByLabel('Name', { exact: true }).fill('UPV Art Society');
  await expect(d.getByText(/Sheet discount: 5% off the sheet price from 15 A4 sheets in one order, up to 25% from 50/)).toBeVisible();
  // 10 die-cut sheets at ₱80 + ₱10: no discount yet.
  await d.getByLabel('Cut').selectOption('die');
  await d.getByLabel('A4 sheets').fill('10');
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await expect(d.locator('.print-discount')).toHaveCount(0);
  // 10 more (another design): 20 sheets, 10% off the ₱80 sheet price (₱72), die cut stays ₱10.
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await expect(d.locator('.print-discount')).toContainText('Volume discount: 20 A4 sheets, 10% off the sheet price (cuts stay full price)');
  await expect(d.locator('.print-discount')).toContainText('−₱160');
  await expect(d.getByRole('button', { name: /Remove Volume discount/ })).toHaveCount(0);

  // Button pins, 58 mm: 60 of one design is the 51–100 band.
  await d.getByRole('group', { name: 'Order type' }).getByRole('button', { name: 'Button pins', exact: true }).click();
  await expect(d.getByLabel('Pin size').locator('option', { hasText: '58 mm (2¼ in) · ₱35 down to ₱25 each' })).toHaveCount(1);
  await d.getByLabel('Pins of this design').fill('60');
  await expect(d.getByRole('listitem').filter({ hasText: '51–100 pcs' })).toHaveAttribute('aria-current', 'true');
  await expect(d.getByText('Button pins, 58 mm (2¼ in) · 51–100 rate: 60 × ₱29.00 = ₱1,740')).toBeVisible();
  await d.getByRole('button', { name: 'Add to the order' }).click();
  // A second design of 45: 105 pins of 58 mm, so both designs pay the 101–250 rate.
  await d.getByLabel('Pins of this design').fill('45');
  await expect(d.getByText('Button pins, 58 mm (2¼ in) · 101–250 rate: 45 × ₱27.00 = ₱1,215')).toBeVisible();
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await expect(d.locator('.list-item', { hasText: '101–250 rate' })).toHaveCount(2);
  await expect(d.locator('.list-item', { hasText: '101–250 rate' }).first()).toContainText('₱1,620');
  // ₱1,800 − ₱160 + 105 × ₱27
  await expect(d.locator('.wf-row.total')).toContainText('₱4,475');

  // Art prints: 10 of a 4R design on premium stock is under the size's 15; a second design makes it.
  await d.getByRole('group', { name: 'Order type' }).getByRole('button', { name: 'Art prints', exact: true }).click();
  await d.getByLabel('Print size').selectOption('4r');
  await d.getByRole('group', { name: 'Paper' }).getByRole('button', { name: 'Premium ₱22' }).click();
  await d.getByLabel('Copies of this design').fill('10');
  await expect(d.getByText('Art prints, 4R · 4 × 6 in · premium stock, laminated: 10 × ₱22.00 = ₱220')).toBeVisible();
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await expect(d.getByText('Art prints, 4R · 4 × 6 in: at least 15 in one order, designs mixed (10 here).')).toBeVisible();
  await d.getByLabel('Copies of this design').fill('5');
  await d.getByLabel('Printed back to back (2× the rate)').check();
  await expect(d.getByText('Art prints, 4R · 4 × 6 in · premium stock, laminated, printed back to back (2× the rate): 5 × ₱44.00 = ₱220')).toBeVisible();
  await d.getByRole('button', { name: 'Add to the order' }).click();
  await expect(d.getByText(/at least 15 in one order/)).toHaveCount(0);
  await expect(d.getByText('Ready in 4–7 working days after the proof is approved.')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/printing-volume-discount.png`, fullPage: true });
  // Removing a sticker design drops the order under 15 sheets, and the discount with it.
  await d.locator('.list-item').first().getByRole('button', { name: /^Remove / }).click();
  await expect(d.locator('.print-discount')).toHaveCount(0);
  await d.getByRole('button', { name: 'Save the order' }).click();
  await expect(d).toBeHidden();
  const card = page.getByRole('article', { name: /^Sticker printing COM-/ });
  for (const t of ['Stickers', 'Button pins', 'Art prints']) await expect(card.getByText(t, { exact: true })).toBeVisible();
  // ₱900 + ₱2,835 + ₱440
  await expect(card).toContainText('₱4,175 · no payment yet');
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Button pins' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);

  // The rate card's tiers and the pin bands on Products & rates, and the price list with them.
  await page.goto('/#/production/products');
  await expect(page.getByRole('table', { name: 'Button pin prices by pieces of one size' })).toContainText('101–250');
  await expect(page.getByRole('table', { name: 'Sticker sheet prices by sheets in one order' })).toContainText('₱75');
  await expect(page.getByRole('table', { name: 'Art print prices by size and paper' })).toContainText('₱75');
  await page.screenshot({ path: `${SHOTS}/production-products.png`, fullPage: true });
  await page.getByRole('button', { name: 'Edit the sticker rate card' }).click();
  const rc = page.getByRole('dialog', { name: 'Sticker printing rate card' });
  await expect(rc.getByLabel('Tier 1: from how many sheets')).toHaveValue('15');
  await expect(rc.getByLabel('Tier 5: percent off')).toHaveValue('25');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Edit pin prices' }).click();
  const pp = page.getByRole('dialog', { name: 'Button pin prices' });
  await expect(pp.getByLabel('Price of Button pins 58 mm (2¼ in) from 251')).toHaveValue('25');
  await expect(pp.locator('.shop-product')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.goto('/#/production/prices');
  const list = page.waitForEvent('download');
  await page.getByRole('region', { name: 'Make the price list' }).getByRole('button', { name: 'PDF' }).click();
  await (await list).saveAs(`${SHOTS}/printing-price-list-volume.pdf`);
  expect(errors).toEqual([]);
});
