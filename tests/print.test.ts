import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { alive, db } from '../src/db/db';
import { ensureDevice } from '../src/db/local';
import { setActor, setWriterDevice } from '../src/db/write';
import { getSetting, setSetting } from '../src/db/settings';
import { runSetup } from '../src/services/setup';
import { saveMember } from '../src/services/team';
import { savePayment } from '../src/services/money';
import { approvePrint, markProofSent, printBalance, savePrintOrder, savePrintRates, savePrintShop, setPrintStage, type PrintOrderInput } from '../src/services/print';
import {
  DEFAULT_PRINT_RATES as R, DEFAULT_PRINT_SHOP as S, addWorkingDays, blankDelivery, bulkPrice, fromPrice, generalLine, illustrationLine, illustrationPrice, leadDaysFor, lineTotal, packLine, peelLine, perSheet, printKind,
  printStage, printTitle, printTotals, printWarnings, ratesFrom, sheetsLine, shopFrom, stickerFit, volumeLine, volumeTier, volumeTiers, withVolume,
} from '../src/domain/print';
import { payoutSummary } from '../src/domain/money';
import { toCents } from '../src/lib/money';
import { todayISO } from '../src/lib/time';

const P = toCents;

beforeEach(async () => {
  await db.delete();
  await db.open();
  setWriterDevice((await ensureDevice()).deviceId);
});

describe('the sticker printing rate card in Studio', () => {
  it('is the POS rate card: Cricut’s A4 cut area, the corrected size guide, ₱130 and ₱250 illustration', () => {
    expect(R.cutArea).toEqual({ w: 7.2, h: 10.62, gapMm: 3 });
    expect(Object.fromEntries(R.stickerSizes.map((s) => [s.name, perSheet(R, s.w, s.h)]))).toEqual({
      '1 × 1 in': 54, '1.5 × 1.5 in': 24, '2 × 2 in': 15, '2.5 × 2.5 in': 8, '3 × 3 in': 6, '3.5 × 3.5 in': 4, '4 × 4 in': 2,
      '2 × 2.5 in': 12, '2 × 3 in': 10, '3 × 4 in': 4, '1 × 3 in strip': 18,
    });
    const [simple, detailed] = R.illustration.tiers;
    expect([1, 2, 5, 10].map((n) => illustrationPrice(simple, n).total)).toEqual([P(130), P(240), P(600), P(1150)]);
    expect([1, 2, 5, 10].map((n) => illustrationPrice(detailed, n).total)).toEqual([P(250), P(450), P(1100), P(2000)]);
  });

  it('counts a customer’s own size both ways round, and works out sheets from a sticker count', () => {
    expect(stickerFit(R.cutArea, 2.3, 1.7)).toEqual({ perA4: 16, across: 4, down: 4, rotated: true });
    expect(sheetsLine(R, 'prem-matte-glossy', 'die', 1, { w: 2.3, h: 1.7 }, 50)).toMatchObject({ qty: 4, unitPrice: P(90), stickers: 50, label: 'Premium Matte or Glossy, die cut · 2.3 × 1.7 in: 50 stickers, 64 fit on 4 sheets' });
  });

  it('takes a POS rate card saved before 1.15.0 and brings it up to date', () => {
    const r = ratesFrom({ ...R, ratesVersion: undefined, cutArea: undefined, stickerSizes: [{ name: '2 × 1.5 in', perA4: 12 }], illustration: { artistPct: 25, tiers: [{ ...R.illustration.tiers[0], price: P(100), sets: [] }] } });
    expect(r.cutArea).toEqual(R.cutArea);
    expect(r.stickerSizes).toEqual([{ name: '2 × 1.5 in', w: 2, h: 1.5 }]);
    expect(r.illustration).toMatchObject({ artistPct: 25, tiers: [{ price: P(130) }] });
  });

  it('works out the shares like the POS: the printer’s of the print work, the illustrator’s of the art, both after the coupon', () => {
    const t = printTotals(
      { lines: [sheetsLine(R, 'prem-matte-glossy', 'die', 5), illustrationLine(R, 'detailed', 2)], delivery: { ...blankDelivery(), method: 'courier', fee: P(120), address: 'Jaro' }, printerPct: 20, illustratorPct: 50, downPct: 50 },
      P(90),
    );
    // ₱450 print + ₱450 art = ₱900; the ₱90 coupon is ₱45 off each.
    expect(t).toMatchObject({ subtotal: P(900), discount: P(90), delivery: P(120), total: P(930), down: P(465), printerShare: P(81), illustratorShare: P(202.5), a4: 5 });
  });

  it('puts an order in its column from the job status and the hand-over', () => {
    expect(printStage('not-started', { doneAt: null })).toBe('quote');
    expect(printStage('in-progress', { doneAt: null })).toBe('making');
    expect(printStage('completed', { doneAt: null })).toBe('ready');
    expect(printStage('completed', { doneAt: 1 })).toBe('done');
    expect(printStage('cancelled', { doneAt: null })).toBe('cancelled');
  });
});

describe('sticker printing orders in Studio', () => {
  async function setup() {
    const ownerId = await runSetup({ businessName: 'JoshWorks', ownerName: 'Joshua', ownerRole: 'Brand, Logo & Shirt Design', pin: '', deviceName: 'Laptop', seedPackages: false });
    setActor(ownerId);
    const printer = await saveMember({ name: 'Ian Yap', email: 'ian@example.com', appRole: 'manager', roleLabel: 'Production' });
    const artist = await saveMember({ name: 'Kaye Dela Cruz', email: 'kaye@example.com', appRole: 'manager', roleLabel: 'Illustrator' });
    return { ownerId, printer, artist };
  }
  const order = (fields: Partial<PrintOrderInput> = {}): PrintOrderInput => ({
    clientId: null,
    clientName: 'Mira Bakeshop',
    contact: '0917 555 0101',
    lines: [sheetsLine(R, 'prem-matte-glossy', 'die', 5), illustrationLine(R, 'detailed', 2)],
    delivery: { ...blankDelivery(), method: 'courier', courier: 'J&T', fee: P(120), address: '12 Rizal St, Jaro' },
    printerId: null,
    printerPct: 20,
    illustratorId: null,
    illustratorPct: 50,
    designNo: 'cs07',
    files: 'https://drive.google.com/x',
    notes: '',
    ...fields,
  });

  it('books an order as a Sticker Printing job: the client, the price, exact shares, the courier as an expense', async () => {
    const { printer, artist } = await setup();
    const res = await savePrintOrder(null, order({ printerId: printer.id, illustratorId: artist.id }));
    expect(res.created).toBe(true);
    const job = (await db.jobs.get(res.jobId))!;
    expect(job).toMatchObject({ type: 'Sticker Printing', clientName: 'Mira Bakeshop', designers: [printer.id, artist.id], lead: printer.id, source: 'Sticker printing' });
    expect(job.title).toContain('Sticker printing: Premium Matte or Glossy, die cut');
    expect(job.brief).toContain('Design no. CS07');
    const client = (await db.clients.get(job.clientId!))!;
    expect(client).toMatchObject({ name: 'Mira Bakeshop', phone: '0917 555 0101', source: 'Sticker printing' });
    expect((await db.jobProgress.get(res.jobId))).toMatchObject({ status: 'not-started', links: [{ label: 'Design files', url: 'https://drive.google.com/x' }] });
    const money = (await db.jobMoney.get(res.jobId))!;
    // ₱450 print + ₱450 art + ₱120 courier
    expect(money).toMatchObject({ total: P(1020), deductionPct: 0, discountAmount: 0 });
    expect(money.items.map((i) => i.label)).toContain('Delivery (J&T)');
    expect(money.print).toMatchObject({ designNo: 'CS07', downPct: 50, printerPct: 20, illustratorPct: 50 });
    const expenses = alive(await db.expenses.toArray()).filter((x) => x.jobId === res.jobId);
    expect(expenses.map((x) => [x.category, x.amount])).toEqual([['Transport', P(120)]]);

    // Paid in two: the down payment, then the balance. Each earns exactly their share by the end.
    const b = await printBalance(res.jobId);
    expect(b).toMatchObject({ total: P(1020), paid: 0, down: P(510), downPaid: false });
    await savePayment({ jobId: res.jobId, amount: P(510), date: todayISO(), method: 'GCash', kind: 'down' });
    await savePayment({ jobId: res.jobId, amount: P(510), date: todayISO(), method: 'GCash', kind: 'final' });
    const owed = payoutSummary(alive(await db.earnings.toArray()), []);
    // Printer: 20% of ₱450 = ₱90. Illustrator: 50% of ₱450 = ₱225.
    expect(owed.get(printer.id)?.earned).toBe(P(90));
    expect(owed.get(artist.id)?.earned).toBe(P(225));
  });

  it('matches a saved client, follows the order through its columns, and won’t hand over with a balance', async () => {
    const { printer } = await setup();
    const first = await savePrintOrder(null, order({ printerId: printer.id }));
    const again = await savePrintOrder(null, order({ clientName: 'mira  bakeshop', contact: '' }));
    expect((await db.jobs.get(again.jobId))?.clientId).toBe((await db.jobs.get(first.jobId))?.clientId);
    expect(alive(await db.clients.toArray())).toHaveLength(1);

    await markProofSent(first.jobId);
    const due = await approvePrint(first.jobId);
    expect(due).toBe(addWorkingDays(todayISO(), R.leadDays.max));
    expect((await db.jobs.get(first.jobId))?.dueDate).toBe(due);
    expect((await db.jobMoney.get(first.jobId))?.print).toMatchObject({ proofAt: expect.any(Number), approvedAt: expect.any(Number) });
    await setPrintStage(first.jobId, 'making');
    expect((await db.jobProgress.get(first.jobId))?.status).toBe('in-progress');
    await setPrintStage(first.jobId, 'ready');
    expect((await db.jobProgress.get(first.jobId))).toMatchObject({ status: 'completed', completedOn: todayISO() });
    await expect(setPrintStage(first.jobId, 'done')).rejects.toThrow(/to pay/);
    await savePayment({ jobId: first.jobId, amount: P(1020), date: todayISO(), method: 'GCash', kind: 'full' });
    await setPrintStage(first.jobId, 'done');
    const money = (await db.jobMoney.get(first.jobId))!;
    expect(printStage((await db.jobProgress.get(first.jobId))!.status, money.print!)).toBe('done');
    // Reopening takes it back to Ready.
    await setPrintStage(first.jobId, 'ready');
    expect((await db.jobMoney.get(first.jobId))?.print?.doneAt).toBeNull();
  });

  it('updates the same job when the order changes; materials go on the job when the rate card has costs', async () => {
    await setup();
    const rates = await getSetting('printRates');
    await setSetting('printRates', { ...rates, materials: rates.materials.map((m) => (m.key === 'std-matte-glossy' ? { ...m, cost: P(30) } : m)) });
    const r2 = await getSetting('printRates');
    const res = await savePrintOrder(null, order({ lines: [sheetsLine(r2, 'std-matte-glossy', 'kiss', 3)] }));
    const id = res.jobId;
    expect(alive(await db.expenses.toArray()).filter((x) => x.jobId === id).map((x) => [x.category, x.amount]).sort()).toEqual([['Printing', P(90)], ['Transport', P(120)]]);
    // Pickup instead, and a sticker count: the courier expense goes, the materials follow the sheets.
    const again = await savePrintOrder(id, order({ lines: [sheetsLine(r2, 'std-matte-glossy', 'kiss', 1, '2 × 2 in', 50)], delivery: blankDelivery() }));
    expect(again).toMatchObject({ jobId: id, created: false });
    expect(alive(await db.jobs.toArray())).toHaveLength(1);
    // 50 stickers of 2 × 2 in: 15 a sheet, 4 sheets.
    expect((await db.jobMoney.get(id))).toMatchObject({ total: P(240) });
    expect(alive(await db.expenses.toArray()).filter((x) => x.jobId === id).map((x) => [x.category, x.amount])).toEqual([['Printing', P(120)]]);
  });

  it('needs who it’s for, what to make, and an address for the courier', async () => {
    await setup();
    await expect(savePrintOrder(null, order({ clientName: '' }))).rejects.toThrow(/who the order is for/);
    await expect(savePrintOrder(null, order({ lines: [] }))).rejects.toThrow(/what to make/);
    await expect(savePrintOrder(null, order({ delivery: { ...blankDelivery(), method: 'courier', address: '' } }))).rejects.toThrow(/delivery address/);
  });
});

describe('general printing: business cards, menu boards, QR standees…', () => {
  it('prices a size plus each add-on per piece, and keeps the studio’s own December prices', () => {
    // The studio's real orders: business card ₱7.50, laminated A4 print ₱70, name tag ₱3, menu board ₱150.
    expect(generalLine(S, 'business-cards', 'std', [], 30)).toMatchObject({ kind: 'print', qty: 30, unitPrice: P(7.5), label: 'Business cards, 3.5 × 2 in (standard)' });
    expect(generalLine(S, 'prints', 'a4', ['photo', 'laminated'], 4)).toMatchObject({ unitPrice: P(70), options: ['photo', 'laminated'] });
    expect(generalLine(S, 'name-tags', '2x3', [], 100)?.unitPrice).toBe(P(3));
    expect(generalLine(S, 'menu-boards', 'a4', [], 3)?.unitPrice).toBe(P(150));
    // Sintra board and a stand: +₱100 on an A4 menu board.
    expect(generalLine(S, 'menu-boards', 'a4', ['sintra-stand'], 2)).toMatchObject({ unitPrice: P(250), label: 'Menu boards, A4 (8.3 × 11.7 in) · on sintra board, with a stand' });
    // Laminated business cards on both sides: ₱7.50 + ₱2.50 + ₱2.50.
    expect(lineTotal(generalLine(S, 'business-cards', 'std', ['both-sides', 'laminated'], 100)!)).toBe(P(1250));
    // An add-on a size doesn't offer is left out; an unknown product gives nothing.
    const one = { ...S, products: [{ ...S.products[0], options: [{ key: 'x', name: 'Foil', prices: { other: P(5) } }] }] };
    expect(generalLine(one, 'business-cards', 'std', ['x'], 1)?.unitPrice).toBe(P(7.5));
    expect(generalLine(S, 'nope', 'a4', [], 1)).toBeNull();
    expect(fromPrice(S.products.find((p) => p.key === 'qr-standees')!)).toBe(P(60));
  });

  it('calls an order without stickers “Printing”, with its own lead time and minimums', () => {
    const cards = generalLine(S, 'business-cards', 'std', [], 50)!;
    const sheet = sheetsLine(R, 'prem-matte-glossy', 'die', 3);
    expect(printKind([cards])).toBe('Printing');
    expect(printKind([cards, sheet])).toBe('Sticker printing');
    expect(printTitle([cards])).toMatch(/^Printing: Business cards/);
    expect(leadDaysFor([cards], R, S)).toEqual(S.leadDays);
    expect(leadDaysFor([cards, sheet], R, S)).toEqual(R.leadDays);
    const min = { ...S, products: S.products.map((p) => (p.key === 'business-cards' ? { ...p, minQty: 100 } : p)) };
    expect(printWarnings({ lines: [cards] }, R, min)).toEqual(['Business cards: at least 100 per order (50 here).']);
    // Printing is print work: the printer earns their share of it.
    expect(printTotals({ lines: [cards], delivery: blankDelivery(), printerPct: 20, illustratorPct: 50, downPct: 50 })).toMatchObject({ subtotal: P(375), printerShare: P(75), a4: 0 });
  });

  it('fills in a saved price list that’s missing parts', () => {
    expect(shopFrom(undefined)).toBe(S);
    const s = shopFrom({ products: [{ key: 'k', name: 'Stickers on board' }] });
    expect(s.leadDays).toEqual(S.leadDays);
    expect(s.products[0]).toMatchObject({ sizes: [], options: [], minQty: 0, note: '' });
  });

  it('books a menu board order as a job called Printing, ready by the printing lead time', async () => {
    const ownerId = await runSetup({ businessName: 'JoshWorks', ownerName: 'Joshua', ownerRole: 'Brand, Logo & Shirt Design', pin: '', deviceName: 'Laptop', seedPackages: false });
    setActor(ownerId);
    const res = await savePrintOrder(null, {
      clientId: null, clientName: 'Hilway Café', contact: 'cafe@example.com', lines: [generalLine(S, 'menu-boards', 'a4', ['sintra-stand'], 2)!],
      delivery: blankDelivery(), printerId: null, printerPct: 20, illustratorId: null, illustratorPct: 50, designNo: '', files: '', notes: '',
    });
    const job = (await db.jobs.get(res.jobId))!;
    expect(job).toMatchObject({ type: 'Sticker Printing', source: 'Printing' });
    expect(job.title).toMatch(/^Printing: Menu boards, A4/);
    expect(job.brief).toMatch(/^Printing: 2 × Menu boards/);
    expect((await db.jobMoney.get(res.jobId))?.total).toBe(P(500));
    expect(await approvePrint(res.jobId)).toBe(addWorkingDays(todayISO(), S.leadDays.max));
  });

  it('the owner saves their own printing prices; a product needs a name and a size', async () => {
    await savePrintShop({ ...S, products: [...S.products, { key: 'tarp', name: ' Tarpaulin ', note: '', sizes: [{ key: '2x3', name: '2 × 3 ft', price: P(180) }], options: [{ key: 'e', name: '', prices: {} }], minQty: 0 }] });
    const saved = await getSetting('printShop');
    expect(saved.products.at(-1)).toMatchObject({ name: 'Tarpaulin', options: [] });
    await expect(savePrintShop({ ...S, products: [{ key: 'x', name: '', note: '', sizes: [], options: [], minQty: 0 }] })).rejects.toThrow(/needs a name/);
    await expect(savePrintShop({ ...S, products: [{ key: 'x', name: 'Mugs', note: '', sizes: [], options: [], minQty: 0 }] })).rejects.toThrow(/at least one size/);
  });
});

describe('sticker sheet volume discounts and button pin bulk prices (December 2026)', () => {
  it('takes 5% off the sheets from 15 A4 sheets, up to 15% from 50, every design together', () => {
    const at = (n: number) => volumeTier(R, n)?.pct ?? 0;
    expect([10, 14, 15, 19, 20, 25, 30, 35, 40, 45, 49, 50, 80].map(at)).toEqual([0, 0, 5, 5, 6, 7, 8, 9, 10, 12, 12, 15, 15]);
    // The first tier is 15 sheets: there's no 10-sheet discount.
    expect(volumeTiers(R).map((t) => t.sheets)).toEqual([15, 20, 25, 30, 35, 40, 45, 50]);
    const a = sheetsLine(R, 'prem-matte-glossy', 'die', 10); // 10 × ₱90
    const b = sheetsLine(R, 'std-matte-glossy', 'kiss', 5); // 5 × ₱60
    const pack = packLine(R, 'sleeve', 'small', 20); // not discounted
    expect(volumeLine(R, [a, pack])).toBeNull();
    const v = volumeLine(R, [a, b, pack])!;
    // (₱900 + ₱300) × 5%
    expect(v).toMatchObject({ kind: 'discount', qty: 1, a4: 0, unitPrice: -P(60), label: 'Volume discount: 15 A4 sheets, 5% off the sticker sheets' });
    const priced = withVolume(R, [a, b, pack]);
    expect(priced.at(-1)).toEqual(v);
    // Worked out again each time: one discount line at most, gone below the first tier.
    expect(withVolume(R, [...priced, a]).filter((l) => l.kind === 'discount')).toEqual([volumeLine(R, [a, b, pack, a])]);
    expect(withVolume(R, [a, v])).toEqual([a]);
    expect(printTotals({ lines: priced, delivery: blankDelivery(), printerPct: 0, illustratorPct: 0, downPct: 50 }).subtotal).toBe(P(900 + 300 + 100 - 60));
    expect(printTitle(priced)).not.toMatch(/discount/i);
    expect(printWarnings({ lines: priced }, R)).toEqual([]);
    // Peel-off sheets count as sheets too.
    const peel = peelLine(R, 'prem-matte-glossy', R.peelSizes[0].key, R.peelSizes[0].perA4 * 20);
    expect(volumeLine(R, [peel])?.label).toBe('Volume discount: 20 A4 sheets, 6% off the sticker sheets');
    // No tiers, no discount; a saved rate card from before the tiers gets them.
    expect(volumeLine({ volume: [] }, [a, b])).toBeNull();
    expect(ratesFrom({ minSheets: 3 }).volume).toEqual(R.volume);
  });

  it('saves an order with its discount line, and the owner’s own tiers in order', async () => {
    const ownerId = await runSetup({ businessName: 'JoshWorks', ownerName: 'Joshua', ownerRole: 'Brand, Logo & Shirt Design', pin: '', deviceName: 'Laptop', seedPackages: false });
    setActor(ownerId);
    const lines = withVolume(R, [sheetsLine(R, 'prem-matte-glossy', 'die', 20)]);
    const base = { clientId: null, clientName: 'Mira Bakeshop', contact: '', delivery: blankDelivery(), printerId: null, printerPct: 20, illustratorId: null, illustratorPct: 0, designNo: '', files: '', notes: '' };
    const res = await savePrintOrder(null, { ...base, lines });
    // 20 × ₱90 = ₱1,800, 6% off: ₱108.
    expect((await db.jobMoney.get(res.jobId))?.total).toBe(P(1692));
    expect((await db.jobs.get(res.jobId))?.brief).not.toMatch(/Volume discount/);
    await expect(savePrintOrder(null, { ...base, lines: [lines[0], { ...lines[1], unitPrice: P(10) }] })).rejects.toThrow(/Set the price/);
    await savePrintRates({ ...R, volume: [{ sheets: 30, pct: 8 }, { sheets: 15, pct: 5 }, { sheets: 15, pct: 4 }, { sheets: 0, pct: 3 }] });
    expect((await getSetting('printRates')).volume).toEqual([{ sheets: 15, pct: 4 }, { sheets: 30, pct: 8 }]);
  });

  it('prices button pins from 10, with the bulk price from 100 of a size, and the new print merch', () => {
    const pins = S.products.find((p) => p.key === 'button-pins')!;
    expect(pins.minQty).toBe(10);
    expect(pins.sizes.map((z) => [z.key, z.price])).toEqual([['58mm', P(35)], ['44mm', P(30)], ['32mm', P(25)]]);
    expect(generalLine(S, 'button-pins', '58mm', [], 99)).toMatchObject({ unitPrice: P(35), label: 'Button pins, 58 mm (2.25 in)' });
    expect(generalLine(S, 'button-pins', '58mm', [], 100)).toMatchObject({ unitPrice: P(25), label: 'Button pins, 58 mm (2.25 in) · bulk price (100+)' });
    expect([generalLine(S, 'button-pins', '44mm', [], 150)?.unitPrice, generalLine(S, 'button-pins', '32mm', [], 100)?.unitPrice]).toEqual([P(20), P(15)]);
    expect(bulkPrice(pins, '32mm', 12)).toBeNull();
    expect(printWarnings({ lines: [generalLine(S, 'button-pins', '32mm', [], 5)!] }, R, S)).toEqual(['Button pins: at least 10 per order (5 here).']);
    for (const k of ['bookmarks', 'photocards', 'postcards', 'inserts']) expect(S.products.find((p) => p.key === k), k).toBeTruthy();
    // 100 laminated bookmarks with tassels: ₱12 + ₱5 + ₱5 each.
    expect(lineTotal(generalLine(S, 'bookmarks', '2x6', ['laminated', 'tassel'], 100)!)).toBe(P(2200));
  });

  it('adds the new products to a price list saved before them, once', () => {
    const v1 = { version: 1, leadDays: { min: 1, max: 3 }, products: [S.products[0]] };
    const up = shopFrom(v1);
    expect(up.version).toBe(2);
    expect(up.products.map((p) => p.key)).toEqual(['business-cards', 'button-pins', 'bookmarks', 'photocards', 'postcards', 'inserts']);
    // Saved at version 2 without the pins: the owner removed them, so they stay out.
    expect(shopFrom({ ...v1, version: 2 }).products.map((p) => p.key)).toEqual(['business-cards']);
  });
});
