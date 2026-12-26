import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, Segmented } from '../../components/ui';
import { Check, Field, MoneyInput, NumberInput, Select, TextInput } from '../../components/form';
import {
  ART_KEY, PACK_SIZE_LABEL, PINS_KEY, bandFor, bandsOf, customLine, fromPrice, generalLine, illustrationLine, illustrationPrice, lineTotal, optionsFor, packLine, peelLine, piecesBySize,
  sheetsLine, volumeTiers,
} from '../../domain/print';
import { StickerSizeFields, blankSizePick, pickedSize, type SizePick } from './StickerSize';
import { peso, type Cents } from '../../lib/money';
import type { PackSize, PrintLine, PrintProduct, PrintRates, PrintShop } from '../../db/types';

export type LineKind = PrintLine['kind'];
type StickerKind = 'sheets' | 'peel' | 'pack' | 'illustration';
/** The order types across the top: stickers (with their four kinds), button pins, art prints, general printing, other. */
type Group = 'stickers' | 'pins' | 'art' | 'print' | 'custom';

const GROUP_LABEL: Record<Group, string> = { stickers: 'Stickers', pins: 'Button pins', art: 'Art prints', print: 'General printing', custom: 'Other' };
const STICKER_LABEL: Record<StickerKind, string> = { sheets: 'Sticker sheets', peel: 'Peel-off sheets', pack: 'Packaging', illustration: 'Illustration' };
const STICKER_KINDS: StickerKind[] = ['sheets', 'peel', 'pack', 'illustration'];
const isSticker = (k: string): k is StickerKind => (STICKER_KINDS as string[]).includes(k);

/**
 * Builds one line of a production order from the price lists: sticker sheets, peel-off sheets, packaging
 * and illustration; button pins at their price band; art prints by size and paper; general printing
 * (business cards, menu boards, QR standees… with their add-ons); or anything else.
 * Used by an order in Production and by "Add printing" on a quote. `existing` is what the order has
 * already, so pins of one size across designs reach their band together.
 */
export function PrintLineBuilder({
  rates,
  shop,
  onAdd,
  kinds = ['sheets', 'peel', 'pack', 'illustration', 'print', 'custom'],
  start = 'sheets',
  existing = [],
  idPrefix = 'pr',
  addLabel = 'Add to the order',
}: {
  rates: PrintRates;
  shop: PrintShop;
  onAdd: (line: PrintLine) => void;
  kinds?: LineKind[];
  start?: LineKind | 'pins' | 'art';
  existing?: readonly PrintLine[];
  idPrefix?: string;
  addLabel?: string;
}) {
  const id = (s: string) => `${idPrefix}-${s}`;
  const pins = shop.products.find((p) => p.key === PINS_KEY);
  const art = shop.products.find((p) => p.key === ART_KEY);
  const general = shop.products.filter((p) => p.key !== PINS_KEY && p.key !== ART_KEY);
  const stickerKinds = STICKER_KINDS.filter((k) => kinds.includes(k));
  const groups: Group[] = [
    ...(stickerKinds.length ? (['stickers'] as const) : []),
    ...(kinds.includes('print') && pins?.sizes.length ? (['pins'] as const) : []),
    ...(kinds.includes('print') && art?.sizes.length ? (['art'] as const) : []),
    ...(kinds.includes('print') ? (['print'] as const) : []),
    ...(kinds.includes('custom') ? (['custom'] as const) : []),
  ];
  const startGroup: Group = isSticker(start) ? 'stickers' : start === 'pins' || start === 'art' || start === 'print' || start === 'custom' ? start : 'stickers';
  const [group, setGroup] = useState<Group>(groups.includes(startGroup) ? startGroup : groups[0]);
  const [stickerKind, setStickerKind] = useState<StickerKind>(isSticker(start) && stickerKinds.includes(start) ? start : (stickerKinds[0] ?? 'sheets'));

  const [material, setMaterial] = useState(rates.materials[1]?.key ?? rates.materials[0]?.key ?? '');
  const [cut, setCut] = useState('kiss');
  const [sizePick, setSizePick] = useState<SizePick>(blankSizePick());
  const [sheets, setSheets] = useState<number | null>(rates.minSheets);
  const [peelSize, setPeelSize] = useState(rates.peelSizes[0]?.key ?? '');
  const [peelCount, setPeelCount] = useState<number | null>(20);
  const [pack, setPack] = useState(rates.packs[0]?.key ?? '');
  const [packSize, setPackSize] = useState<PackSize>('small');
  const [packs, setPacks] = useState<number | null>(rates.minPacks);
  const [customLabel, setCustomLabel] = useState('');
  const [customQty, setCustomQty] = useState<number | null>(1);
  const [customPrice, setCustomPrice] = useState<Cents | null>(null);
  const [tier, setTier] = useState(rates.illustration.tiers[0]?.key ?? '');
  const [designs, setDesigns] = useState<number | null>(1);
  const [artPrice, setArtPrice] = useState<Cents | null>(null);
  // Button pins
  const [pinSize, setPinSize] = useState(pins?.sizes[0]?.key ?? '');
  const [pinQty, setPinQty] = useState<number | null>(pins?.minQty || 10);
  // Art prints
  const [artSize, setArtSize] = useState(art?.sizes.find((z) => z.key === '4r')?.key ?? art?.sizes[0]?.key ?? '');
  const [artStock, setArtStock] = useState('');
  const [artExtra, setArtExtra] = useState<string[]>([]);
  const [artQty, setArtQty] = useState<number | null>(art?.sizes.find((z) => z.key === artSize)?.minQty ?? art?.minQty ?? 1);
  // General printing
  const [product, setProduct] = useState(general[0]?.key ?? '');
  const [productSize, setProductSize] = useState(general[0]?.sizes[0]?.key ?? '');
  const [picked, setPicked] = useState<string[]>([]);
  const [printQty, setPrintQty] = useState<number | null>(general[0]?.minQty || 1);

  const kind: LineKind = group === 'stickers' ? stickerKind : group === 'custom' ? 'custom' : 'print';
  const ofSize = (p: PrintProduct | undefined, sizeKey: string) => (p ? (piecesBySize(existing).get(`${p.key}|${sizeKey}`) ?? 0) : 0);

  const size = pickedSize(rates, sizePick);
  const prod = general.find((p) => p.key === product);
  const prodSize = prod?.sizes.find((s) => s.key === productSize) ?? prod?.sizes[0];
  const prodOptions = prod && prodSize ? optionsFor(prod, prodSize.key) : [];
  const pinZ = pins?.sizes.find((z) => z.key === pinSize) ?? pins?.sizes[0];
  const pinSoFar = pinZ ? ofSize(pins, pinZ.key) : 0;
  const pinBands = pins && pinZ ? bandsOf(pins, pinZ.key) : [];
  const pinBand = pins && pinZ ? (bandFor(pins, pinZ.key, pinSoFar + (pinQty ?? 0))?.label ?? pinBands[0]?.label) : undefined;
  const artZ = art?.sizes.find((z) => z.key === artSize) ?? art?.sizes[0];
  const artOptions = art && artZ ? optionsFor(art, artZ.key) : [];
  const stocks = artOptions.filter((o) => o.group === 'stock');
  const artExtras = artOptions.filter((o) => !o.group);
  const artSoFar = artZ ? ofSize(art, artZ.key) : 0;

  const preview: PrintLine | null =
    group === 'stickers'
      ? stickerKind === 'sheets' && (sizePick.by === 'stickers' && size ? (sizePick.stickers ?? 0) > 0 : !!sheets)
        ? sheetsLine(rates, material, cut, sheets ?? 0, size ?? undefined, sizePick.by === 'stickers' ? (sizePick.stickers ?? 0) : undefined)
        : stickerKind === 'peel' && peelCount
          ? peelLine(rates, material, peelSize, peelCount)
          : stickerKind === 'pack' && packs
            ? packLine(rates, pack, packSize, packs)
            : stickerKind === 'illustration' && designs
              ? illustrationLine(rates, tier, designs, artPrice ?? undefined)
              : null
      : group === 'pins' && pinQty && pinZ
        ? generalLine(shop, PINS_KEY, pinZ.key, [], pinQty, pinSoFar + pinQty)
        : group === 'art' && artQty && artZ
          ? generalLine(shop, ART_KEY, artZ.key, [artStock, ...artExtra].filter(Boolean), artQty, artSoFar + artQty)
          : group === 'print' && printQty && prodSize
            ? generalLine(shop, product, prodSize.key, picked, printQty)
            : group === 'custom' && customLabel.trim() && customQty && customPrice !== null
              ? customLine(customLabel.trim(), customQty, customPrice)
              : null;
  const tiers = volumeTiers(rates);
  const bulkBands = prod && prodSize ? bandsOf(prod, prodSize.key) : [];
  const artTier = rates.illustration.tiers.find((x) => x.key === tier);
  const artRate = artTier && designs ? illustrationPrice(artTier, designs) : null;

  const pickProduct = (key: string) => {
    const p = general.find((x) => x.key === key);
    setProduct(key);
    setProductSize(p?.sizes[0]?.key ?? '');
    setPicked([]);
    setPrintQty(p?.minQty || 1);
  };
  const pickArtSize = (key: string) => {
    setArtSize(key);
    const z = art?.sizes.find((x) => x.key === key);
    // One design of this size: the size's minimum, less what the order has already.
    setArtQty(Math.max(art?.minQty || 1, (z?.minQty ?? 0) - ofSize(art, key)));
  };
  // Options of one group (one paper stock) replace each other.
  const toggle = (opts: { key: string; group?: string }[], key: string, on: boolean) => {
    const g = opts.find((o) => o.key === key)?.group;
    const others = g ? opts.filter((o) => o.group === g).map((o) => o.key) : [];
    setPicked(on ? [...picked.filter((k) => !others.includes(k)), key] : picked.filter((k) => k !== key));
  };

  const groupsOf = ['Standard', 'Premium', 'Paper'] as const;
  const materialSelect = (
    <Select id={id('material')} value={material} onChange={(e) => setMaterial(e.target.value)}>
      {groupsOf.map((g) => (
        <optgroup key={g} label={g}>
          {rates.materials
            .filter((m) => m.group === g)
            .map((m) => (
              <option key={m.key} value={m.key}>
                {m.name} · {peso(m.price)}/sheet
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  );

  return (
    <div className="card soft stack tight line-builder">
      {groups.length > 1 ? <Segmented label="Order type" value={group} onChange={setGroup} options={groups.map((g) => ({ value: g, label: GROUP_LABEL[g] }))} /> : null}
      {group === 'stickers' && stickerKinds.length > 1 ? (
        <Segmented label="Sticker line" value={stickerKind} onChange={setStickerKind} options={stickerKinds.map((k) => ({ value: k, label: STICKER_LABEL[k] }))} />
      ) : null}
      <div className="form-grid">
        {kind === 'sheets' ? (
          <>
            <Field label="Material" htmlFor={id('material')}>
              {materialSelect}
            </Field>
            <Field label="Cut" htmlFor={id('cut')}>
              <Select id={id('cut')} value={cut} onChange={(e) => setCut(e.target.value)}>
                {rates.cuts
                  .filter((c) => c.key !== 'peel')
                  .map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.name}
                      {c.price ? ` +${peso(c.price)}/sheet` : ' (included)'}
                    </option>
                  ))}
              </Select>
            </Field>
            <StickerSizeFields rates={rates} pick={sizePick} onPick={setSizePick} sheets={sheets} onSheets={setSheets} idPrefix={idPrefix} />
          </>
        ) : kind === 'peel' ? (
          <>
            <Field label="Material" htmlFor={id('material')}>
              {materialSelect}
            </Field>
            <Field label="Peel-off sheet size" htmlFor={id('peel')}>
              <Select id={id('peel')} value={peelSize} onChange={(e) => setPeelSize(e.target.value)}>
                {rates.peelSizes.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.name} · {s.perA4} per A4
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Peel-off sheets" htmlFor={id('peel-count')}>
              <NumberInput id={id('peel-count')} decimals={false} min={1} value={peelCount} onChange={setPeelCount} />
            </Field>
          </>
        ) : kind === 'pack' ? (
          <>
            <Field label="Packaging" htmlFor={id('pack')} className="span-2">
              <Select id={id('pack')} value={pack} onChange={(e) => setPack(e.target.value)}>
                {rates.packs.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Size" htmlFor={id('pack-size')}>
              <Select id={id('pack-size')} value={packSize} onChange={(e) => setPackSize(e.target.value as PackSize)}>
                {(['small', 'medium', 'large'] as const).map((s) => (
                  <option key={s} value={s}>
                    {PACK_SIZE_LABEL[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Packs" htmlFor={id('packs')} hint={`At least ${rates.minPacks} per design.`}>
              <NumberInput id={id('packs')} decimals={false} min={1} value={packs} onChange={setPacks} />
            </Field>
          </>
        ) : kind === 'illustration' ? (
          <>
            <Field label="Tier" htmlFor={id('tier')} hint={artTier?.note} className="span-2">
              <Select id={id('tier')} value={tier} onChange={(e) => setTier(e.target.value)}>
                {rates.illustration.tiers.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.name} · {peso(x.price)} a design
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Designs" htmlFor={id('designs')} hint={artTier?.sets.length ? `Sets of ${artTier.sets.map((x) => x.designs).join(', ')} cost less.` : undefined}>
              <NumberInput id={id('designs')} decimals={false} min={1} value={designs} onChange={setDesigns} />
            </Field>
            <Field
              label="Price"
              htmlFor={id('art-price')}
              hint={artRate ? `Rate card: ${peso(artRate.total)}${artRate.saved ? `, a set saving ${peso(artRate.saved)}` : ''}. Type another price for this order.` : undefined}
            >
              <MoneyInput id={id('art-price')} value={artPrice ?? artRate?.total ?? null} onChange={setArtPrice} />
            </Field>
          </>
        ) : group === 'pins' && pins ? (
          <>
            <Field label="Pin size" htmlFor={id('pin-size')}>
              <Select id={id('pin-size')} value={pinZ?.key ?? ''} onChange={(e) => setPinSize(e.target.value)}>
                {pins.sizes.map((z) => {
                  const b = bandsOf(pins, z.key);
                  return (
                    <option key={z.key} value={z.key}>
                      {z.name} · {peso(b[0]?.price ?? z.price)}
                      {b.length > 1 ? ` down to ${peso(b[b.length - 1].price)}` : ''} each
                    </option>
                  );
                })}
              </Select>
            </Field>
            <Field
              label="Pins of this design"
              htmlFor={id('pin-qty')}
              hint={`At least ${pins.minQty || 1} of each design.${pinSoFar ? ` The order has ${pinSoFar} ${pinZ?.name.split(' (')[0]} pins already; they count toward the band together.` : ''}`}
            >
              <NumberInput id={id('pin-qty')} decimals={false} min={1} value={pinQty} onChange={setPinQty} suffix="pcs" />
            </Field>
            {pinBands.length > 1 ? (
              <div className="span-2 band-strip" role="list" aria-label={`${pinZ?.name} price bands`}>
                {pinBands.map((b) => (
                  <span key={b.label} role="listitem" className={`band${b.label === pinBand ? ' on' : ''}`} aria-current={b.label === pinBand ? 'true' : undefined}>
                    <span className="band-qty">{b.label} pcs</span>
                    <b>{peso(b.price)}</b>
                  </span>
                ))}
              </div>
            ) : null}
            {pins.note ? <p className="muted tiny span-2">{pins.note}</p> : null}
          </>
        ) : group === 'art' && art ? (
          <>
            <Field label="Print size" htmlFor={id('art-size')}>
              <Select id={id('art-size')} value={artZ?.key ?? ''} onChange={(e) => pickArtSize(e.target.value)}>
                {art.sizes.map((z) => (
                  <option key={z.key} value={z.key}>
                    {z.name} · {peso(z.price)}
                    {z.minQty ? ` · min. ${z.minQty}` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Copies of this design"
              htmlFor={id('art-qty')}
              hint={[
                art.minQty ? `At least ${art.minQty} of each design.` : '',
                artZ?.minQty ? `At least ${artZ.minQty} of this size in one order, designs mixed${artSoFar ? ` (${artSoFar} so far)` : ''}.` : '',
              ].filter(Boolean).join(' ') || undefined}
            >
              <NumberInput id={id('art-qty')} decimals={false} min={1} value={artQty} onChange={setArtQty} />
            </Field>
            {stocks.length ? (
              <div className="span-2 stack tight">
                <span className="label small">Paper</span>
                <Segmented
                  label="Paper"
                  value={artStock || 'standard'}
                  onChange={(v) => setArtStock(v === 'standard' ? '' : v)}
                  options={[
                    { value: 'standard', label: `Standard ${peso(artZ?.price ?? 0)}` },
                    ...stocks.map((o) => ({ value: o.key, label: `${o.name.split(' ')[0]} ${peso((artZ?.price ?? 0) + o.price)}` })),
                  ]}
                />
              </div>
            ) : null}
            {artExtras.map((o) => (
              <div key={o.key} className="span-2">
                <Check id={id(`art-${o.key}`)} checked={artExtra.includes(o.key)} onChange={(on) => setArtExtra(on ? [...artExtra, o.key] : artExtra.filter((k) => k !== o.key))} label={o.name} sub={o.times ? (o.name.includes('×') ? undefined : `${o.times}× the price of each copy`) : `+${peso(o.price)}`} />
              </div>
            ))}
            {art.note ? <p className="muted tiny span-2">{art.note}</p> : null}
          </>
        ) : group === 'print' ? (
          general.length ? (
            <>
              <Field label="What to print" htmlFor={id('product')} hint={prod?.note} className="span-2">
                <Select id={id('product')} value={product} onChange={(e) => pickProduct(e.target.value)}>
                  {general.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                      {p.sizes.length ? ` · from ${peso(fromPrice(p))}` : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Size" htmlFor={id('product-size')}>
                <Select id={id('product-size')} value={prodSize?.key ?? ''} onChange={(e) => setProductSize(e.target.value)}>
                  {(prod?.sizes ?? []).map((s) => {
                    const b = prod ? bandsOf(prod, s.key) : [];
                    return (
                      <option key={s.key} value={s.key}>
                        {s.name} · {peso(s.price)} each
                        {b.length > 1 ? `, ${peso(b[b.length - 1].price)} from ${b[b.length - 1].from}` : ''}
                      </option>
                    );
                  })}
                </Select>
              </Field>
              <Field
                label="How many"
                htmlFor={id('print-qty')}
                hint={[prod?.minQty ? `At least ${prod.minQty}.` : '', bulkBands.length > 1 ? `Lower prices from ${bulkBands.slice(1).map((b) => b.from).join(', ')}.` : ''].filter(Boolean).join(' ') || undefined}
              >
                <NumberInput id={id('print-qty')} decimals={false} min={1} value={printQty} onChange={setPrintQty} />
              </Field>
              {prodOptions.length ? (
                <fieldset className="plain-fieldset span-2 print-options">
                  <legend className="label small">Add-ons, each piece</legend>
                  {prodOptions.map((x) => (
                    <Check
                      key={x.key}
                      id={id(`opt-${x.key}`)}
                      checked={picked.includes(x.key)}
                      onChange={(on) => toggle(prodOptions, x.key, on)}
                      label={x.name}
                      sub={x.times ? `${x.times}× the price` : `+${peso(x.price)}`}
                    />
                  ))}
                </fieldset>
              ) : null}
            </>
          ) : (
            <p className="muted small span-2">There&rsquo;s nothing on the general printing price list. The owner adds products in Production → Products &amp; rates.</p>
          )
        ) : (
          <>
            <Field label="What it is" htmlFor={id('custom')} className="span-2">
              <TextInput id={id('custom')} value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} placeholder="e.g. Label layout and design, rush fee" />
            </Field>
            <Field label="How many" htmlFor={id('custom-qty')}>
              <NumberInput id={id('custom-qty')} decimals={false} min={1} value={customQty} onChange={setCustomQty} />
            </Field>
            <Field label="Price each" htmlFor={id('custom-price')}>
              <MoneyInput id={id('custom-price')} value={customPrice} onChange={setCustomPrice} />
            </Field>
          </>
        )}
      </div>
      {(kind === 'sheets' || kind === 'peel') && tiers.length ? (
        <p className="muted small">
          Sheet discount: {tiers[0].pct}% off the sheet price from {tiers[0].sheets} A4 sheets in one order, up to {tiers[tiers.length - 1].pct}% from {tiers[tiers.length - 1].sheets}. Every
          design&rsquo;s sheets count together; cuts stay full price.
        </p>
      ) : null}
      <div className="row between wrap line-preview">
        <span className="muted small">{preview ? `${preview.label}: ${preview.qty} × ${peso(preview.unitPrice, { decimals: 2 })} = ${peso(lineTotal(preview))}` : 'Fill in the line to add it.'}</span>
        <Button
          size="sm"
          disabled={!preview}
          onClick={() => {
            if (!preview) return;
            onAdd(preview);
            if (kind === 'custom') {
              setCustomLabel('');
              setCustomPrice(null);
            }
            if (kind === 'illustration') setArtPrice(null);
            if (group === 'print') setPicked([]);
          }}
        >
          <Plus size={15} /> {addLabel}
        </Button>
      </div>
    </div>
  );
}
