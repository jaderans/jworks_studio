import { roundUpTo, sum, toCents, type Cents } from '../lib/money';
import { addDays } from '../lib/time';
import type { CutArea, IllustrationTier, JobStatus, PackSize, PrintDelivery, PrintJob, PrintLine, PrintProduct, PrintRates, PrintShop, PriceTier, StickerPreset, VolumeTier } from '../db/types';

/**
 * The sticker printing service, the same as JoshWorks POS → Services, for
 * orders that don't come from a booth event: prices from the rate card (per
 * A4 sheet, cutting add-ons, peel-off sheets, packaging, illustration), the
 * down payment, the printer's and illustrator's shares, and how many stickers
 * fit inside the Cricut cut area. Keep it in step with the POS's
 * src/domain/print.ts.
 */

const P = toCents;

/** JoshWorks Sticker Printing · Rates 2026 (the POS rate card). */
export const DEFAULT_PRINT_RATES: PrintRates = {
  ratesVersion: 2,
  materials: [
    { key: 'std-matte-glossy', group: 'Standard', name: 'Matte or Glossy', price: P(60), cost: null },
    { key: 'prem-matte-glossy', group: 'Premium', name: 'Matte or Glossy', price: P(80), cost: null },
    { key: 'prem-satin', group: 'Premium', name: 'Satin, Glitter or Prismatic', price: P(85), cost: null },
    { key: 'prem-holo', group: 'Premium', name: 'Holo Rainbow or Holo Broken Glass', price: P(90), cost: null },
    { key: 'prem-holo-stars', group: 'Premium', name: 'Holo Stars, Hearts or Sparkle', price: P(95), cost: null },
    { key: 'prem-clear', group: 'Premium', name: 'Transparent (clear)', price: P(100), cost: null },
    { key: 'paper-photo', group: 'Paper', name: 'Photo Paper, Glossy', price: P(50), cost: null },
    { key: 'paper-kraft', group: 'Paper', name: 'Kraft Paper (no white ink)', price: P(50), cost: null },
    { key: 'paper-label', group: 'Paper', name: 'Label Paper, Matte or Glossy (food labels)', price: P(60), cost: null },
  ],
  cuts: [
    { key: 'kiss', name: 'Kiss cut', price: 0 },
    { key: 'die', name: 'Die cut', price: P(10) },
    { key: 'peel', name: 'Peel-off sheet (kiss + die cut)', price: P(17) },
  ],
  peelSizes: [
    { key: '7x10', name: '7 × 10 in', perA4: 1, pack: null },
    { key: '5x7', name: '5 × 7 in', perA4: 2, pack: 'large' },
    { key: '4x6', name: '4 × 6 in', perA4: 2, pack: 'medium' },
    { key: '3.5x5', name: '3.5 × 5 in', perA4: 4, pack: 'small' },
    { key: '2.5x7', name: '2.5 × 7 in', perA4: 4, pack: 'small' },
  ],
  packs: [
    { key: 'sleeve', name: 'Clear sleeve only', small: P(5), medium: P(6), large: P(7) },
    { key: 'backing', name: 'Backing card + sleeve', small: P(12), medium: P(14), large: P(16) },
    { key: 'backing-lam', name: 'Backing card + sleeve, laminated card', small: P(14), medium: P(16), large: P(19) },
    { key: 'header', name: 'Header card + sleeve', small: P(11), medium: P(13), large: P(16) },
    { key: 'header-lam', name: 'Header card + sleeve, laminated card', small: P(12), medium: P(14), large: P(17) },
    { key: 'full', name: 'Full pack: header + backing + sleeve', small: P(17), medium: P(19), large: P(23) },
    { key: 'full-lam', name: 'Full pack, laminated card', small: P(20), medium: P(23), large: P(27) },
  ],
  // The rate sheet's size guide. Its inch column had two typos ("2 × 1.5" and "2.5 × 3"); the cm column and the
  // counts are for 2 × 2.5 in and 2 × 3 in. Counts are worked out from the cut area, never typed.
  stickerSizes: [
    { name: '1 × 1 in', w: 1, h: 1 },
    { name: '1.5 × 1.5 in', w: 1.5, h: 1.5 },
    { name: '2 × 2 in', w: 2, h: 2 },
    { name: '2.5 × 2.5 in', w: 2.5, h: 2.5 },
    { name: '3 × 3 in', w: 3, h: 3 },
    { name: '3.5 × 3.5 in', w: 3.5, h: 3.5 },
    { name: '4 × 4 in', w: 4, h: 4 },
    { name: '2 × 2.5 in', w: 2, h: 2.5 },
    { name: '2 × 3 in', w: 2, h: 3 },
    { name: '3 × 4 in', w: 3, h: 4 },
    { name: '1 × 3 in strip', w: 1, h: 3 },
  ],
  // Cricut Print Then Cut on A4: its largest design is 7.2 × 10.62 in, inside the registration marks.
  cutArea: { w: 7.2, h: 10.62, gapMm: 3 },
  minSheets: 3,
  minPacks: 20,
  leadDays: { min: 4, max: 7 },
  downPct: 50,
  printerPct: 20,
  illustration: {
    artistPct: 0,
    tiers: [
      {
        key: 'simple',
        name: 'Small / simple',
        note: 'One subject, flat colours, light shading, little or no lettering. Mascots, icons and small doodles.',
        price: P(130),
        sets: [{ designs: 2, price: P(240) }, { designs: 5, price: P(600) }, { designs: 10, price: P(1150) }],
      },
      {
        key: 'detailed',
        name: 'Detailed',
        note: 'Full illustration with shading, texture, props, hand lettering or a character in a scene. Portraits and pet stickers.',
        price: P(250),
        sets: [{ designs: 2, price: P(450) }, { designs: 5, price: P(1100) }, { designs: 10, price: P(2000) }],
      },
    ],
  },
  // Sticker & Pins rate card 2026, Bulk Discounts: off the sheet price (cuts stay full price), counted by every
  // A4 sheet in one order, materials and designs together.
  volume: [
    { sheets: 15, pct: 5 },
    { sheets: 20, pct: 10 },
    { sheets: 30, pct: 15 },
    { sheets: 40, pct: 20 },
    { sheets: 50, pct: 25 },
  ],
};

/** The tiers of December 22, 2026 (5% at 15 sheets up to 15% at 50): a rate card still on them takes the rate card's tiers. */
const VOLUME_V2: VolumeTier[] = [
  { sheets: 15, pct: 5 },
  { sheets: 20, pct: 6 },
  { sheets: 25, pct: 7 },
  { sheets: 30, pct: 8 },
  { sheets: 35, pct: 9 },
  { sheets: 40, pct: 10 },
  { sheets: 45, pct: 12 },
  { sheets: 50, pct: 15 },
];
const sameTiers = (a: readonly VolumeTier[] | undefined, b: readonly VolumeTier[]) => !!a && a.length === b.length && a.every((t, i) => t.sheets === b[i].sheets && t.pct === b[i].pct);

// ----- general printing (Studio only) -----

/** Prices for one size of each option: size key → price, from the same list of sizes. */
const by = (sizes: string[], prices: number[]): Record<string, number> => Object.fromEntries(sizes.map((k, i) => [k, P(prices[i])]));

/** Button pins, Sticker & Pins rate card 2026: per piece, at least 10 of a design; the band is set by every pin of one size in the order. */
const PINS: PrintProduct = {
  key: 'button-pins',
  name: 'Button pins',
  note: 'Round metal button pins made in-house: printed insert under a clear mylar top, metal shell with a safety-pin back, pressed and checked one by one. Matte or glossy included; glitter, holo and prismatic on request. At least 10 of each design; the price band is set by the pins of one size in the order, every design together (60 pins across four designs pay the 51–100 rate).',
  sizes: [
    { key: '58mm', name: '58 mm (2¼ in)', price: P(35) },
    { key: '44mm', name: '44 mm (1¾ in)', price: P(30) },
    { key: '32mm', name: '32 mm (1¼ in)', price: P(25) },
  ],
  options: [],
  minQty: 10,
  leadDays: { min: 2, max: 5 },
  tiers: [
    { minQty: 20, prices: by(['58mm', '44mm', '32mm'], [32, 27, 22]) },
    { minQty: 51, prices: by(['58mm', '44mm', '32mm'], [29, 24, 19]) },
    { minQty: 101, prices: by(['58mm', '44mm', '32mm'], [27, 22, 17]) },
    { minQty: 251, prices: by(['58mm', '44mm', '32mm'], [25, 20, 15]) },
  ],
};

const ART_SIZES = ['card', '3x3', '4x4', '4r', '5r', '6r', 'a5', '8x11', 'a4'];
/** Art prints, Sticker & Pins rate card 2026: per copy on heavy stock, each size with its own minimum. */
const ART_PRINTS: PrintProduct = {
  key: 'art-prints',
  name: 'Art prints',
  note: 'Illustration and photo prints on heavy stock, trimmed to size. Standard: 250 gsm matte cardstock, non-laminated. Premium: 250 gsm cardstock, laminated matte or glossy. Textured: textured matte stock, non-laminated. Priced per copy: mix designs freely, at least 2 copies each; the minimum applies per size. Custom sizes on request.',
  sizes: [
    { key: 'card', name: 'Card · 2.125 × 3.37 in', price: P(8), minQty: 30 },
    { key: '3x3', name: '3 × 3 in', price: P(9), minQty: 30 },
    { key: '4x4', name: '4 × 4 in', price: P(12), minQty: 25 },
    { key: '4r', name: '4R · 4 × 6 in', price: P(16), minQty: 15 },
    { key: '5r', name: '5R · 5 × 7 in', price: P(22), minQty: 12 },
    { key: '6r', name: '6R · 6 × 8 in', price: P(30), minQty: 10 },
    { key: 'a5', name: 'A5 · 5.8 × 8.3 in', price: P(32), minQty: 10 },
    { key: '8x11', name: '8 × 11 in', price: P(48), minQty: 6 },
    { key: 'a4', name: 'A4 · 8.3 × 11.7 in', price: P(55), minQty: 5 },
  ],
  // Premium and textured are what each costs over standard (card ₱12 − ₱8 = +₱4).
  options: [
    { key: 'premium', name: 'Premium stock, laminated', group: 'stock', prices: by(ART_SIZES, [4, 4, 5, 6, 8, 10, 12, 18, 20]) },
    { key: 'textured', name: 'Textured stock', group: 'stock', prices: by(ART_SIZES, [4, 4, 5, 6, 8, 12, 12, 20, 23]) },
    { key: 'back-to-back', name: 'Printed back to back (2× the rate)', times: 2, prices: by(ART_SIZES, ART_SIZES.map(() => 0)) },
  ],
  minQty: 2,
  leadDays: { min: 2, max: 5 },
};

/** How long a production quote holds its prices (the Sticker & Pins rate card 2026). */
export const PRINT_QUOTE_DAYS = 30;

/** The products that are their own order type in Production, beside sticker printing and general printing. */
export const PINS_KEY = 'button-pins';
export const ART_KEY = 'art-prints';

/** What kind of order a line makes: stickers, button pins, art prints, general printing, or none (extras, the discount). */
export type OrderType = 'stickers' | 'pins' | 'art' | 'print';
export const ORDER_TYPE_LABEL: Record<OrderType, string> = { stickers: 'Sticker printing', pins: 'Button pins', art: 'Art prints', print: 'General printing' };
export function lineType(l: Pick<PrintLine, 'kind' | 'product'>): OrderType | null {
  if (l.kind === 'sheets' || l.kind === 'peel' || l.kind === 'pack' || l.kind === 'illustration') return 'stickers';
  if (l.kind !== 'print') return null;
  return l.product === PINS_KEY ? 'pins' : l.product === ART_KEY ? 'art' : 'print';
}
/** The order types of an order, in the order Production lists them. */
export const orderTypes = (lines: readonly Pick<PrintLine, 'kind' | 'product'>[]): OrderType[] => {
  const have = new Set(lines.map(lineType));
  return (['stickers', 'pins', 'art', 'print'] as const).filter((t) => have.has(t));
};

/**
 * General printing: what the studio prints besides stickers. Business card ₱7.50, laminated A4 print ₱70
 * (₱20 + ₱30 photo paper + ₱20 laminate), name tag ₱3 and menu board ₱150 are the studio's own order
 * prices (December 2026); sintra board + stand is +₱100 on an A4 board. The rest are estimates for the
 * owner to check (Production → Products & rates).
 */
export const DEFAULT_PRINT_SHOP: PrintShop = {
  version: 3,
  leadDays: { min: 1, max: 3 },
  products: [
    {
      key: 'business-cards',
      name: 'Business cards',
      note: 'Full color on thick card stock, cut to size.',
      sizes: [{ key: 'std', name: '3.5 × 2 in (standard)', price: P(7.5) }],
      options: [
        { key: 'both-sides', name: 'Printed both sides', prices: by(['std'], [2.5]) },
        { key: 'laminated', name: 'Laminated, matte or glossy', prices: by(['std'], [2.5]) },
        { key: 'rounded', name: 'Rounded corners', prices: by(['std'], [1]) },
      ],
      minQty: 0,
    },
    {
      key: 'menu-boards',
      name: 'Menu boards',
      note: 'Your menu or price list printed full color and laminated, for the wall or the counter.',
      sizes: [
        { key: 'a4', name: 'A4 (8.3 × 11.7 in)', price: P(150) },
        { key: 'a3', name: 'A3 (11.7 × 16.5 in)', price: P(280) },
      ],
      options: [{ key: 'sintra-stand', name: 'On sintra board, with a stand', prices: by(['a4', 'a3'], [100, 150]) }],
      minQty: 0,
    },
    {
      key: 'qr-standees',
      name: 'Business QR standees',
      note: 'Your payment, menu or follow-us QR code with your logo, printed and laminated, for the counter.',
      sizes: [
        { key: 'a6', name: '4 × 6 in', price: P(60) },
        { key: 'a5', name: 'A5 (5.8 × 8.3 in)', price: P(90) },
        { key: 'a4', name: 'A4 (8.3 × 11.7 in)', price: P(150) },
      ],
      options: [{ key: 'sintra-stand', name: 'On sintra board, with a stand', prices: by(['a6', 'a5', 'a4'], [100, 100, 100]) }],
      minQty: 0,
    },
    {
      key: 'name-tags',
      name: 'Name tags and ID inserts',
      note: 'Full color on card stock, cut to size.',
      sizes: [
        { key: '2x3', name: '2 × 3 in', price: P(3) },
        { key: 'id', name: 'ID size, 2.13 × 3.37 in', price: P(5) },
        { key: '3x4', name: '3 × 4 in', price: P(6) },
      ],
      options: [
        { key: 'laminated', name: 'Laminated', prices: by(['2x3', 'id', '3x4'], [5, 6, 8]) },
        { key: 'holder', name: 'Clear holder and lanyard', prices: by(['2x3', 'id', '3x4'], [25, 25, 30]) },
      ],
      minQty: 0,
    },
    {
      key: 'prints',
      name: 'Prints: documents, flyers and posters',
      note: 'Full color on plain paper, or on photo paper or card stock.',
      sizes: [
        { key: 'a5', name: 'A5', price: P(10) },
        { key: 'a4', name: 'A4', price: P(20) },
        { key: 'a3', name: 'A3', price: P(45) },
      ],
      options: [
        { key: 'photo', name: 'Photo paper or card stock', prices: by(['a5', 'a4', 'a3'], [15, 30, 60]) },
        { key: 'laminated', name: 'Laminated', prices: by(['a5', 'a4', 'a3'], [10, 20, 40]) },
      ],
      minQty: 0,
    },
    {
      key: 'photos',
      name: 'Photo prints',
      note: 'Glossy photo paper.',
      sizes: [
        { key: '4r', name: '4R (4 × 6 in)', price: P(15) },
        { key: '5r', name: '5R (5 × 7 in)', price: P(25) },
        { key: '8r', name: '8R (8 × 10 in)', price: P(45) },
        { key: 'a4', name: 'A4', price: P(50) },
      ],
      options: [{ key: 'laminated', name: 'Laminated', prices: by(['4r', '5r', '8r', 'a4'], [10, 15, 20, 20]) }],
      minQty: 0,
    },
    {
      key: 'certificates',
      name: 'Certificates',
      note: 'Full color on specialty paper.',
      sizes: [{ key: 'a4', name: 'A4', price: P(25) }],
      options: [{ key: 'laminated', name: 'Laminated', prices: by(['a4'], [20]) }],
      minQty: 0,
    },
    // Sticker & Pins rate card 2026, Button Pins: five bands, set by the pins of one size in the order.
    PINS,
    {
      key: 'bookmarks',
      name: 'Bookmarks',
      note: 'Full color on thick card stock, both sides.',
      sizes: [{ key: '2x6', name: '2 × 6 in', price: P(12) }],
      options: [
        { key: 'laminated', name: 'Laminated', prices: by(['2x6'], [5]) },
        { key: 'tassel', name: 'Tassel or ribbon', prices: by(['2x6'], [5]) },
      ],
      minQty: 0,
    },
    {
      key: 'photocards',
      name: 'Photocards',
      note: 'Full color on glossy card stock.',
      sizes: [{ key: 'pc', name: '2.1 × 3.4 in (55 × 85 mm)', price: P(10) }],
      options: [
        { key: 'both-sides', name: 'Printed both sides', prices: by(['pc'], [5]) },
        { key: 'laminated', name: 'Laminated', prices: by(['pc'], [5]) },
      ],
      minQty: 0,
    },
    {
      key: 'postcards',
      name: 'Postcards and greeting cards',
      note: 'Full color on thick card stock.',
      sizes: [
        { key: '4x6', name: '4 × 6 in postcard', price: P(15) },
        { key: '5x7', name: '5 × 7 in folded card', price: P(30) },
      ],
      options: [{ key: 'both-sides', name: 'Printed both sides', prices: by(['4x6', '5x7'], [5, 10]) }],
      minQty: 0,
    },
    {
      key: 'inserts',
      name: 'Thank-you cards, inserts and hang tags',
      note: 'For orders and packaging: full color on card stock, cut to size.',
      sizes: [
        { key: 'card', name: '3.5 × 2 in card or insert', price: P(5) },
        { key: 'tag', name: '2 × 3.5 in hang tag, with a hole', price: P(8) },
      ],
      options: [{ key: 'string', name: 'String or twine', prices: by(['tag'], [2]) }],
      minQty: 0,
    },
    // Version 3: art prints from the Sticker & Pins rate card.
    ART_PRINTS,
  ],
};

/** Products each version of the starting list added: a list saved before that version gets them. */
const ADDED_IN: Record<number, string[]> = { 2: ['button-pins', 'bookmarks', 'photocards', 'postcards', 'inserts'], 3: ['art-prints'] };

/** Button pins as version 2 had them (one bulk price from 100): a list still on them takes the five bands. */
const PINS_V2 = { sizes: [P(35), P(30), P(25)], bulk: { minQty: 100, prices: [P(25), P(20), P(15)] } };
const pinsV2 = (p: PrintProduct) =>
  p.key === 'button-pins' &&
  p.sizes.length === 3 &&
  p.sizes.every((z, i) => z.price === PINS_V2.sizes[i]) &&
  p.bulk?.minQty === PINS_V2.bulk.minQty &&
  p.sizes.every((z, i) => p.bulk!.prices[z.key] === PINS_V2.bulk.prices[i]) &&
  !(p.tiers ?? []).length;

/** A saved general printing list, with every part the Studio needs. */
export function shopFrom(stored: unknown): PrintShop {
  if (!stored || typeof stored !== 'object') return DEFAULT_PRINT_SHOP;
  const s = stored as Partial<PrintShop>;
  if (!Array.isArray(s.products)) return { ...DEFAULT_PRINT_SHOP, ...s, leadDays: s.leadDays ?? DEFAULT_PRINT_SHOP.leadDays, products: DEFAULT_PRINT_SHOP.products, version: DEFAULT_PRINT_SHOP.version };
  const products = s.products.map((p): PrintProduct => {
    const q = { ...p, sizes: p.sizes ?? [], options: p.options ?? [], minQty: p.minQty ?? 0, note: p.note ?? '' };
    if ((s.version ?? 1) < 3 && pinsV2(q)) return PINS;
    // A single bulk price from before version 3 is one band.
    if (!q.tiers && q.bulk && q.bulk.minQty > 0) {
      const { bulk, ...rest } = q;
      return { ...rest, tiers: [{ minQty: bulk.minQty, prices: bulk.prices }] };
    }
    return q;
  });
  // Products added since the list was saved; ones the owner removed later stay removed.
  for (const [v, keys] of Object.entries(ADDED_IN))
    if ((s.version ?? 1) < Number(v)) for (const k of keys) if (!products.some((p) => p.key === k)) products.push(DEFAULT_PRINT_SHOP.products.find((p) => p.key === k)!);
  return { ...DEFAULT_PRINT_SHOP, ...s, leadDays: s.leadDays ?? DEFAULT_PRINT_SHOP.leadDays, products, version: Math.max(s.version ?? 1, DEFAULT_PRINT_SHOP.version ?? 1) };
}

/** A product's price bands that count, lowest first (a pre-version-3 bulk price is one band). */
export function tiersOf(p: Pick<PrintProduct, 'tiers' | 'bulk'>): PriceTier[] {
  const list = p.tiers?.length ? p.tiers : p.bulk && p.bulk.minQty > 0 ? [{ minQty: p.bulk.minQty, prices: p.bulk.prices }] : [];
  return [...list].filter((t) => t.minQty > 0).sort((a, b) => a.minQty - b.minQty);
}

/** The bands of one size as the rate card shows them: "10–19" ₱35, "20–50" ₱32 … "251+" ₱25. */
export function bandsOf(p: PrintProduct, sizeKey: string): { from: number; to: number | null; label: string; price: Cents }[] {
  const size = p.sizes.find((z) => z.key === sizeKey);
  if (!size) return [];
  const steps = [{ from: Math.max(1, p.minQty || 1), price: size.price }, ...tiersOf(p).flatMap((t) => (typeof t.prices[sizeKey] === 'number' ? [{ from: t.minQty, price: t.prices[sizeKey] as Cents }] : []))];
  return steps.map((b, i) => {
    const to = i + 1 < steps.length ? steps[i + 1].from - 1 : null;
    return { from: b.from, to, label: to === null ? `${b.from}+` : `${b.from}–${to}`, price: b.price };
  });
}

/** The band an order with this many pieces of one size reaches; null below the first band. */
export function bandFor(p: PrintProduct, sizeKey: string, qty: number): { label: string; price: Cents } | null {
  const bands = bandsOf(p, sizeKey);
  if (bands.length < 2) return null;
  let hit: (typeof bands)[number] | null = null;
  for (const b of bands) if (qty >= b.from) hit = b;
  return hit && hit !== bands[0] ? hit : null;
}

/** The bulk price of a size, when an order of this many pieces gets one. */
export function bulkPrice(p: PrintProduct, sizeKey: string, qty: number): Cents | null {
  return bandFor(p, sizeKey, qty)?.price ?? null;
}

/** The options a size offers, with what each adds to one piece (or multiplies it by). */
export function optionsFor(p: PrintProduct, sizeKey: string): { key: string; name: string; price: Cents; times?: number; group?: string }[] {
  return p.options.flatMap((o) => {
    const price = o.prices[sizeKey];
    return typeof price === 'number' ? [{ key: o.key, name: o.name, price, ...(o.times ? { times: o.times } : {}), ...(o.group ? { group: o.group } : {}) }] : [];
  });
}

/** The options picked, keeping one per group (one paper stock): the first one picked wins. */
export function pickOptions(p: PrintProduct, sizeKey: string, optionKeys: readonly string[]) {
  const seen = new Set<string>();
  return optionsFor(p, sizeKey).filter((o) => {
    if (!optionKeys.includes(o.key)) return false;
    if (!o.group) return true;
    if (seen.has(o.group)) return false;
    seen.add(o.group);
    return true;
  });
}

/**
 * A general printing line: the size's price (its band's price when the order has enough of that size),
 * plus every chosen option, times any multiplying option (back to back = 2×), for each piece.
 * `ofSize` is how many of this size the whole order has, every design together; it sets the band.
 */
export function generalLine(shop: PrintShop, productKey: string, sizeKey: string, optionKeys: readonly string[], qty: number, ofSize?: number): PrintLine | null {
  const p = shop.products.find((x) => x.key === productKey);
  const size = p?.sizes.find((x) => x.key === sizeKey) ?? p?.sizes[0];
  if (!p || !size) return null;
  const chosen = pickOptions(p, size.key, optionKeys);
  const n = Math.max(1, Math.floor(qty));
  const band = bandFor(p, size.key, Math.max(n, ofSize ?? 0));
  const times = chosen.reduce((x, o) => x * (o.times ?? 1), 1);
  const added = sum(chosen.filter((o) => !o.times).map((o) => o.price));
  return {
    kind: 'print',
    label: `${p.name}, ${size.name}${band ? ` · ${band.label} rate` : ''}${chosen.length ? ` · ${chosen.map((o) => o.name.charAt(0).toLowerCase() + o.name.slice(1)).join(', ')}` : ''}`,
    qty: n,
    unitPrice: Math.round(((band?.price ?? size.price) + added) * times),
    unitCost: null,
    a4: 0,
    product: p.key,
    productSize: size.key,
    options: chosen.map((o) => o.key),
    ...(band ? { band: band.label } : {}),
  };
}

/** How many pieces of each product size the order has, every design together. */
export function piecesBySize(lines: readonly PrintLine[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) if (l.kind === 'print' && l.product && l.productSize) out.set(`${l.product}|${l.productSize}`, (out.get(`${l.product}|${l.productSize}`) ?? 0) + l.qty);
  return out;
}

/**
 * General printing lines priced again by band: 60 pins of one size across four designs pay the 51–100
 * rate. Lines of products without bands, and every other line, stay as they are.
 */
export function withBands(shop: PrintShop, lines: readonly PrintLine[]): PrintLine[] {
  const totals = piecesBySize(lines);
  return lines.map((l) => {
    if (l.kind !== 'print' || !l.product || !l.productSize) return l;
    const p = shop.products.find((x) => x.key === l.product);
    if (!p || !tiersOf(p).length) return l;
    const again = generalLine(shop, l.product, l.productSize, l.options ?? [], l.qty, totals.get(`${l.product}|${l.productSize}`));
    if (!again) return l;
    const { band: _b, ...rest } = l;
    void _b;
    return { ...rest, ...again };
  });
}

/** The lowest price a product starts at (its cheapest size, no options), for the price list and emails. */
export const fromPrice = (p: PrintProduct): Cents => Math.min(...p.sizes.map((s) => s.price));

// ----- the sheet volume discount (Studio only) -----

/** The A4 sheets in an order that count for the volume discount: sticker sheets and peel-off sheets, every design together. */
export const volumeSheets = (lines: readonly Pick<PrintLine, 'kind' | 'a4'>[]) => sum(lines.filter((l) => l.kind === 'sheets' || l.kind === 'peel').map((l) => l.a4));

/** The tiers that count, lowest first. */
export const volumeTiers = (r: Pick<PrintRates, 'volume'>): VolumeTier[] => [...(r.volume ?? [])].filter((t) => t.sheets > 0 && t.pct > 0).sort((a, b) => a.sheets - b.sheets);

/** The tier an order of this many A4 sheets reaches, if any. */
export function volumeTier(r: Pick<PrintRates, 'volume'>, sheets: number): VolumeTier | null {
  let hit: VolumeTier | null = null;
  for (const t of volumeTiers(r)) if (sheets >= t.sheets) hit = t;
  return hit;
}

/** A sheet price with the tier's discount, rounded to the peso as the rate card prints it (₱75 at 5% off = ₱71). */
export const discountedSheet = (price: Cents, pct: number): Cents => Math.round((price * (100 - pct)) / 100 / 100) * 100;

/**
 * The order's volume discount as a line with a negative price, or null below the first tier. It comes off
 * the sheet price only, rounded to the peso a sheet; die cut and peel-off cut stay full price.
 */
export function volumeLine(r: Pick<PrintRates, 'volume' | 'materials'>, lines: readonly PrintLine[]): PrintLine | null {
  const sheets = volumeSheets(lines);
  const t = volumeTier(r, sheets);
  if (!t) return null;
  let amount = 0;
  for (const l of lines) {
    if (l.kind !== 'sheets' && l.kind !== 'peel') continue;
    const m = r.materials.find((x) => x.key === l.material);
    // A sheet whose material isn't on the rate card any more: the discount on its whole price.
    const price = m ? m.price : l.unitPrice;
    const off = price - discountedSheet(price, t.pct);
    amount += l.kind === 'sheets' ? off * l.qty : off * l.a4;
  }
  if (amount <= 0) return null;
  return { kind: 'discount', label: `Volume discount: ${sheets} A4 sheets, ${t.pct}% off the sheet price (cuts stay full price)`, qty: 1, unitPrice: -amount, unitCost: null, a4: 0 };
}

/** The lines with the volume discount worked out again: any old one goes, a new one is added when the order reaches a tier. */
export function withVolume(r: Pick<PrintRates, 'volume' | 'materials'>, lines: readonly PrintLine[]): PrintLine[] {
  const rest = lines.filter((l) => l.kind !== 'discount');
  const v = volumeLine(r, rest);
  return v ? [...rest, v] : rest;
}

/** Sticker lines (sheets, peel-off, packaging, illustration) as opposed to general printing and extras. */
export const isStickerLine = (l: Pick<PrintLine, 'kind'>) => l.kind === 'sheets' || l.kind === 'peel' || l.kind === 'pack' || l.kind === 'illustration';

export const PACK_SIZE_LABEL: Record<PackSize, string> = { small: 'Small (3.5 × 5 | 2.5 × 7 in)', medium: 'Medium (4 × 6 in)', large: 'Large (5 × 7 in)' };

// ----- rate cards from the POS -----

const ILLUSTRATION_CHANGES: [string, number, number, number][] = [
  ['simple', 1, 100, 130], ['simple', 2, 180, 240], ['simple', 5, 450, 600], ['simple', 10, 850, 1150],
  ['detailed', 1, 220, 250], ['detailed', 2, 390, 450], ['detailed', 5, 950, 1100], ['detailed', 10, 1700, 2000],
];
const OLD_SIZE_NAMES = ['1 × 1 in', '1.5 × 1.5 in', '2 × 2 in', '2.5 × 2.5 in', '3 × 3 in', '3.5 × 3.5 in', '4 × 4 in', '2 × 1.5 in', '2.5 × 3 in', '3 × 4 in', '1 × 3 in strip'];

/** "2 × 1.5 in", "2x3", "1 × 3 in strip" → inches; null when it isn't a size. */
export function parseSize(text: string): { w: number; h: number } | null {
  const m = /(\d+(?:\.\d+)?)\s*[×x*]\s*(\d+(?:\.\d+)?)/i.exec(text);
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w > 0 && h > 0 ? { w, h } : null;
}

/** A POS rate card saved before POS 1.15.0, brought up to date the way the POS does it. */
export function upgradePrintRates<T extends Partial<PrintRates>>(stored: T): T {
  if (!stored || typeof stored !== 'object' || (stored.ratesVersion ?? 1) >= 2) return stored;
  const out: Partial<PrintRates> = { ...stored, ratesVersion: 2, cutArea: stored.cutArea ?? DEFAULT_PRINT_RATES.cutArea };
  const sizes = stored.stickerSizes as ({ name: string } & Partial<StickerPreset>)[] | undefined;
  if (Array.isArray(sizes)) {
    const untouched = sizes.length === OLD_SIZE_NAMES.length && sizes.every((s, i) => s?.name === OLD_SIZE_NAMES[i]);
    out.stickerSizes = untouched
      ? DEFAULT_PRINT_RATES.stickerSizes
      : sizes.flatMap((s) => {
          const wh = s.w && s.h ? { w: s.w, h: s.h } : parseSize(s.name ?? '');
          return wh ? [{ name: s.name, ...wh }] : [];
        });
  }
  const tiers = stored.illustration?.tiers;
  if (Array.isArray(tiers)) {
    const was = (key: string, designs: number, price: Cents) => {
      const c = ILLUSTRATION_CHANGES.find(([k, d, from]) => k === key && d === designs && P(from) === price);
      return c ? P(c[3]) : price;
    };
    out.illustration = {
      ...stored.illustration!,
      tiers: tiers.map((t) => ({ ...t, price: was(t.key, 1, t.price), sets: (t.sets ?? []).map((s) => ({ ...s, price: was(t.key, s.designs, s.price) })) })),
    };
  }
  return out as T;
}

/** A rate card read from the POS (or anywhere): up to date, with every part the Studio needs. */
export function ratesFrom(stored: unknown): PrintRates {
  if (!stored || typeof stored !== 'object') return DEFAULT_PRINT_RATES;
  const r = upgradePrintRates(stored as Partial<PrintRates>);
  // Tiers still as December 22 set them take the rate card's (5% at 15 sheets up to 25% at 50); the owner's own stay.
  const volume = !r.volume || sameTiers(r.volume, VOLUME_V2) ? DEFAULT_PRINT_RATES.volume : r.volume;
  return { ...DEFAULT_PRINT_RATES, ...r, volume, ratesVersion: 2 };
}

// ----- how many fit -----

const MM_PER_IN = 25.4;

export interface StickerFit {
  perA4: number;
  across: number;
  down: number;
  /** Turned sideways to fit more. */
  rotated: boolean;
}

/**
 * How many stickers of w × h inches fit in the cut area, trying the sticker both
 * ways round (the STICKER JOB formula): ⌊(area + gap) ÷ (size + gap)⌋ each way.
 */
export function stickerFit(area: CutArea, w: number, h: number): StickerFit {
  const none = { perA4: 0, across: 0, down: 0, rotated: false };
  if (!(w > 0) || !(h > 0) || !(area?.w > 0) || !(area?.h > 0)) return none;
  const g = Math.max(0, area.gapMm || 0);
  const count = (len: number, size: number) => Math.max(0, Math.floor((len * MM_PER_IN + g) / (size * MM_PER_IN + g) + 1e-9));
  const upright = { across: count(area.w, w), down: count(area.h, h), rotated: false };
  const sideways = { across: count(area.w, h), down: count(area.h, w), rotated: true };
  const best = sideways.across * sideways.down > upright.across * upright.down ? sideways : upright;
  return { ...best, perA4: best.across * best.down };
}

export const perSheet = (r: Pick<PrintRates, 'cutArea'>, w: number, h: number) => stickerFit(r.cutArea ?? DEFAULT_PRINT_RATES.cutArea, w, h).perA4;

const inches = (n: number) => String(Math.round(n * 100) / 100);
export const sizeName = (w: number, h: number) => `${inches(w)} × ${inches(h)} in`;

export function sheetsForStickers(stickers: number, fit: number): { sheets: number; made: number; spare: number } {
  if (!(fit > 0) || !(stickers > 0)) return { sheets: 0, made: 0, spare: 0 };
  const sheets = Math.ceil(stickers / fit);
  return { sheets, made: sheets * fit, spare: sheets * fit - stickers };
}

export type SheetSize = string | { w: number; h: number; name?: string };

function resolveSize(r: PrintRates, size: SheetSize | undefined): StickerPreset | undefined {
  if (!size) return undefined;
  if (typeof size === 'string') {
    const preset = r.stickerSizes.find((s) => s.name === size);
    if (preset) return preset;
    const wh = parseSize(size);
    return wh ? { name: sizeName(wh.w, wh.h), ...wh } : undefined;
  }
  return size.w > 0 && size.h > 0 ? { name: size.name || sizeName(size.w, size.h), w: size.w, h: size.h } : undefined;
}

// ----- lines -----

const materialName = (m: PrintRates['materials'][number]) => `${m.group} ${m.name}`;

/** A4 sheets of one material and cut; with a size, about how many stickers; with a sticker count, the sheets from it. */
export function sheetsLine(r: PrintRates, materialKey: string, cutKey: string, sheets: number, size?: SheetSize, stickers?: number): PrintLine {
  const m = r.materials.find((x) => x.key === materialKey) ?? r.materials[0];
  const c = r.cuts.find((x) => x.key === cutKey) ?? r.cuts[0];
  const s = resolveSize(r, size);
  const fit = s ? perSheet(r, s.w, s.h) : 0;
  const byCount = s && fit > 0 && stickers && stickers > 0 ? sheetsForStickers(stickers, fit) : null;
  const n = byCount ? byCount.sheets : sheets;
  const about = s ? (byCount ? ` · ${s.name}: ${stickers} stickers, ${byCount.made} fit on ${n} sheet${n === 1 ? '' : 's'}` : fit > 0 ? ` · ${s.name}, about ${fit * n} stickers` : ` · ${s.name}, too big for one sheet`) : '';
  return {
    kind: 'sheets',
    label: `${materialName(m)}, ${c.name.toLowerCase()}${about}`,
    qty: n,
    unitPrice: m.price + c.price,
    unitCost: m.cost,
    a4: n,
    material: m.key,
    cut: c.key,
    ...(s ? { size: s.name, w: s.w, h: s.h } : {}),
    ...(byCount ? { stickers } : {}),
  };
}

/** Peel-off sheets: the A4 rate plus the peel-off cut, shared by the sheets cut from one A4. */
export function peelLine(r: PrintRates, materialKey: string, sizeKey: string, count: number): PrintLine {
  const m = r.materials.find((x) => x.key === materialKey) ?? r.materials[0];
  const s = r.peelSizes.find((x) => x.key === sizeKey) ?? r.peelSizes[0];
  const peel = r.cuts.find((x) => x.key === 'peel')?.price ?? 0;
  return {
    kind: 'peel',
    label: `Peel-off sheets ${s.name}, ${materialName(m)}`,
    qty: count,
    unitPrice: Math.round((m.price + peel) / s.perA4),
    unitCost: m.cost === null ? null : Math.round(m.cost / s.perA4),
    a4: Math.ceil(count / s.perA4),
    material: m.key,
    size: s.key,
    packSize: s.pack ?? undefined,
  };
}

export function packLine(r: PrintRates, packKey: string, size: PackSize, packs: number): PrintLine {
  const p = r.packs.find((x) => x.key === packKey) ?? r.packs[0];
  return { kind: 'pack', label: `Packaging: ${p.name}, ${size}`, qty: packs, unitPrice: p[size], unitCost: null, a4: 0, pack: p.key, packSize: size };
}

export const customLine = (label: string, qty: number, unitPrice: Cents): PrintLine => ({ kind: 'custom', label, qty, unitPrice, unitCost: null, a4: 0 });

/** The cheapest mix of sets and single designs, so a set never costs more than buying the designs one by one. */
export function illustrationPrice(t: Pick<IllustrationTier, 'price' | 'sets'>, designs: number): { total: Cents; singles: Cents; saved: Cents } {
  const n = Math.max(0, Math.floor(designs));
  const best: Cents[] = [0];
  for (let k = 1; k <= n; k++) {
    let c = best[k - 1] + t.price;
    for (const s of t.sets) if (s.designs > 0 && s.designs <= k) c = Math.min(c, best[k - s.designs] + s.price);
    best.push(c);
  }
  const singles = n * t.price;
  return { total: best[n], singles, saved: singles - best[n] };
}

export function illustrationLine(r: PrintRates, tierKey: string, designs: number, price?: Cents): PrintLine {
  const t = r.illustration.tiers.find((x) => x.key === tierKey) ?? r.illustration.tiers[0];
  const n = Math.max(1, Math.floor(designs));
  return {
    kind: 'illustration',
    label: `Sticker illustration, ${t.name.toLowerCase()}: ${n} design${n === 1 ? '' : 's'}`,
    qty: 1,
    unitPrice: price ?? illustrationPrice(t, n).total,
    unitCost: null,
    a4: 0,
    tier: t.key,
    designs: n,
  };
}

export const lineTotal = (l: Pick<PrintLine, 'qty' | 'unitPrice'>): Cents => Math.round(l.qty * l.unitPrice);

// ----- totals and shares -----

export interface PrintTotals {
  /** Sheets, peel-off sheets, packaging, illustration and extras. */
  subtotal: Cents;
  /** A service coupon, off the work (not the delivery fee). */
  discount: Cents;
  delivery: Cents;
  total: Cents;
  /** The down payment to start: the rate card's %, rounded up to the next ₱5. */
  down: Cents;
  a4: number;
  /** What the materials cost the studio, where the rate card has costs. */
  materialCost: Cents;
  /** The printer's share of the print work (not the illustration) after its part of the coupon. */
  printerShare: Cents;
  illustration: Cents;
  /** The illustrator's share of the illustration after its part of the coupon. */
  illustratorShare: Cents;
}

export function printTotals(o: Pick<PrintJob, 'lines' | 'delivery' | 'printerPct' | 'illustratorPct' | 'downPct'>, discountAmount = 0): PrintTotals {
  const subtotal = sum(o.lines.map(lineTotal));
  const discount = Math.min(subtotal, Math.max(0, discountAmount));
  // Everyone shares the coupon: it comes off the print work and the illustration in proportion.
  const illustration = sum(o.lines.filter((l) => l.kind === 'illustration').map(lineTotal));
  const artOff = subtotal ? Math.round((discount * illustration) / subtotal) : 0;
  const delivery = o.delivery.method === 'courier' ? Math.max(0, o.delivery.fee) : 0;
  const total = subtotal - discount + delivery;
  return {
    subtotal,
    discount,
    delivery,
    total,
    down: total > 0 ? Math.min(total, roundUpTo(Math.round((total * o.downPct) / 100), 5)) : 0,
    a4: sum(o.lines.map((l) => l.a4)),
    materialCost: sum(o.lines.map((l) => (l.unitCost === null ? 0 : Math.round(l.unitCost * (l.kind === 'peel' ? l.qty : l.a4 || l.qty))))),
    printerShare: Math.round(((subtotal - illustration - (discount - artOff)) * Math.max(0, o.printerPct)) / 100),
    illustration,
    illustratorShare: Math.round(((illustration - artOff) * Math.max(0, o.illustratorPct)) / 100),
  };
}

/** Things to tell the customer before they pay: the rate sheet's minimums. */
export function printWarnings(o: Pick<PrintJob, 'lines'>, r: PrintRates, shop?: PrintShop): string[] {
  const out: string[] = [];
  const a4 = sum(o.lines.map((l) => l.a4));
  if (a4 > 0 && a4 < r.minSheets) out.push(`The minimum order is ${r.minSheets} A4 sheets; this is ${a4}.`);
  for (const l of o.lines) if (l.kind === 'pack' && l.qty < r.minPacks) out.push(`Packaging needs at least ${r.minPacks} packs per design (${l.label}: ${l.qty}).`);
  for (const l of o.lines) {
    const p = l.kind === 'print' ? shop?.products.find((x) => x.key === l.product) : undefined;
    if (p && p.minQty > 0 && l.qty < p.minQty) out.push(`${p.name}: at least ${p.minQty} of each design (${l.qty} here).`);
  }
  for (const [key, n] of piecesBySize(o.lines)) {
    const [pk, zk] = key.split('|');
    const p = shop?.products.find((x) => x.key === pk);
    const z = p?.sizes.find((x) => x.key === zk);
    if (p && z?.minQty && n < z.minQty) out.push(`${p.name}, ${z.name}: at least ${z.minQty} in one order, designs mixed (${n} here).`);
  }
  return out;
}

/** The date after this many working days (Monday to Friday). */
export function addWorkingDays(iso: string, days: number): string {
  let d = iso;
  let left = days;
  while (left > 0) {
    d = addDays(d, 1);
    const dow = new Date(`${d}T12:00:00`).getDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return d;
}

export const blankDelivery = (): PrintDelivery => ({ method: 'pickup', courier: '', address: '', fee: 0, tracking: '' });

// ----- where an order is -----

export type PrintStage = 'quote' | 'making' | 'ready' | 'done' | 'cancelled';

export const PRINT_STAGE_LABEL: Record<PrintStage, string> = {
  quote: 'Quote and proof',
  making: 'Making',
  ready: 'Ready',
  done: 'Done',
  cancelled: 'Cancelled',
};

/**
 * A print order's column, from its job's status (so the job board and this
 * page agree) and whether it has been handed over.
 */
export function printStage(status: JobStatus, print: Pick<PrintJob, 'doneAt'>): PrintStage {
  if (status === 'cancelled') return 'cancelled';
  if (print.doneAt) return 'done';
  if (status === 'completed') return 'ready';
  if (status === 'inquiry' || status === 'not-started') return 'quote';
  return 'making';
}

/** The job status each column puts the job in. */
export const STAGE_STATUS: Record<Exclude<PrintStage, 'done'>, JobStatus> = {
  quote: 'not-started',
  making: 'in-progress',
  ready: 'completed',
  cancelled: 'cancelled',
};

/** "Sticker printing" when the order has stickers; "Button pins" or "Art prints" when that's all it is; else "Printing". */
export const printKind = (lines: readonly Pick<PrintLine, 'kind' | 'product'>[]) => {
  if (lines.some(isStickerLine)) return 'Sticker printing';
  const types = orderTypes(lines);
  return types.length === 1 && types[0] !== 'print' ? ORDER_TYPE_LABEL[types[0]] : 'Printing';
};

/** "Sticker printing: Premium Matte or Glossy, die cut…" or "Printing: Menu boards, A4…" for the job's title. */
export const printTitle = (lines: readonly PrintLine[]) => `${printKind(lines)}: ${lines.filter((l) => l.kind !== 'discount').map((l) => l.label).join(', ')}`.slice(0, 80);

/**
 * Working days to make an order: the sticker rate card's when it has stickers; else general printing's,
 * stretched by any product with its own (button pins and art prints: 2–5 days).
 */
export function leadDaysFor(lines: readonly Pick<PrintLine, 'kind' | 'product'>[], r: Pick<PrintRates, 'leadDays'>, shop: Pick<PrintShop, 'leadDays'> & { products?: readonly PrintProduct[] }) {
  if (!lines.length || lines.some(isStickerLine)) return r.leadDays;
  const own = lines.flatMap((l) => (l.kind === 'print' ? (shop.products?.find((p) => p.key === l.product)?.leadDays ?? []) : []));
  const generic = lines.some((l) => l.kind !== 'print' || !shop.products?.find((p) => p.key === l.product)?.leadDays);
  const all = [...own, ...(generic || !own.length ? [shop.leadDays] : [])];
  return { min: Math.max(...all.map((d) => d.min)), max: Math.max(...all.map((d) => d.max)) };
}
