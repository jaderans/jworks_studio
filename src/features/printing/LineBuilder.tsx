import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, Segmented } from '../../components/ui';
import { Check, Field, MoneyInput, NumberInput, Select, TextInput } from '../../components/form';
import {
  PACK_SIZE_LABEL, customLine, fromPrice, generalLine, illustrationLine, illustrationPrice, lineTotal, optionsFor, packLine, peelLine, sheetsLine, volumeTiers,
} from '../../domain/print';
import { StickerSizeFields, blankSizePick, pickedSize, type SizePick } from './StickerSize';
import { peso, type Cents } from '../../lib/money';
import type { PackSize, PrintLine, PrintRates, PrintShop } from '../../db/types';

export type LineKind = PrintLine['kind'];

const KIND_LABEL: Record<LineKind, string> = {
  sheets: 'Sticker sheets',
  peel: 'Peel-off sheets',
  pack: 'Packaging',
  illustration: 'Illustration',
  print: 'General printing',
  custom: 'Other',
  discount: 'Volume discount',
};

/**
 * Builds one print line from the rate cards: sticker sheets, peel-off sheets, packaging, illustration,
 * general printing (business cards, menu boards, QR standees… with their add-ons) or anything else.
 * Used by a service order on the Printing page and by "Add printing" on a quote.
 */
export function PrintLineBuilder({
  rates,
  shop,
  onAdd,
  kinds = ['sheets', 'peel', 'pack', 'illustration', 'print', 'custom'],
  start = 'sheets',
  idPrefix = 'pr',
  addLabel = 'Add to the order',
}: {
  rates: PrintRates;
  shop: PrintShop;
  onAdd: (line: PrintLine) => void;
  kinds?: LineKind[];
  start?: LineKind;
  idPrefix?: string;
  addLabel?: string;
}) {
  const id = (s: string) => `${idPrefix}-${s}`;
  const [kind, setKind] = useState<LineKind>(kinds.includes(start) ? start : kinds[0]);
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
  const [product, setProduct] = useState(shop.products[0]?.key ?? '');
  const [productSize, setProductSize] = useState(shop.products[0]?.sizes[0]?.key ?? '');
  const [picked, setPicked] = useState<string[]>([]);
  const [printQty, setPrintQty] = useState<number | null>(shop.products[0]?.minQty || 1);

  const size = pickedSize(rates, sizePick);
  const prod = shop.products.find((p) => p.key === product);
  const prodSize = prod?.sizes.find((s) => s.key === productSize) ?? prod?.sizes[0];
  const prodOptions = prod && prodSize ? optionsFor(prod, prodSize.key) : [];
  const preview: PrintLine | null =
    kind === 'sheets' && (sizePick.by === 'stickers' && size ? (sizePick.stickers ?? 0) > 0 : !!sheets)
      ? sheetsLine(rates, material, cut, sheets ?? 0, size ?? undefined, sizePick.by === 'stickers' ? (sizePick.stickers ?? 0) : undefined)
      : kind === 'peel' && peelCount
        ? peelLine(rates, material, peelSize, peelCount)
        : kind === 'pack' && packs
          ? packLine(rates, pack, packSize, packs)
          : kind === 'custom' && customLabel.trim() && customQty && customPrice !== null
            ? customLine(customLabel.trim(), customQty, customPrice)
            : kind === 'illustration' && designs
              ? illustrationLine(rates, tier, designs, artPrice ?? undefined)
              : kind === 'print' && printQty && prodSize
                ? generalLine(shop, product, prodSize.key, picked, printQty)
                : null;
  const tiers = volumeTiers(rates);
  const bulkAt = prod?.bulk?.minQty ?? 0;
  const bulkFor = (key: string) => (bulkAt > 0 ? prod?.bulk?.prices[key] : null);
  const artTier = rates.illustration.tiers.find((x) => x.key === tier);
  const artRate = artTier && designs ? illustrationPrice(artTier, designs) : null;

  const pickProduct = (key: string) => {
    const p = shop.products.find((x) => x.key === key);
    setProduct(key);
    setProductSize(p?.sizes[0]?.key ?? '');
    setPicked([]);
    setPrintQty(p?.minQty || 1);
  };

  const groups = ['Standard', 'Premium', 'Paper'] as const;
  const materialSelect = (
    <Select id={id('material')} value={material} onChange={(e) => setMaterial(e.target.value)}>
      {groups.map((g) => (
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
    <div className="card soft stack tight">
      {kinds.length > 1 ? <Segmented label="Add" value={kind} onChange={setKind} options={kinds.map((k) => ({ value: k, label: KIND_LABEL[k] }))} /> : null}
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
        ) : kind === 'print' ? (
          shop.products.length ? (
            <>
              <Field label="What to print" htmlFor={id('product')} hint={prod?.note} className="span-2">
                <Select id={id('product')} value={product} onChange={(e) => pickProduct(e.target.value)}>
                  {shop.products.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                      {p.sizes.length ? ` · from ${peso(fromPrice(p))}` : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Size" htmlFor={id('product-size')}>
                <Select id={id('product-size')} value={prodSize?.key ?? ''} onChange={(e) => setProductSize(e.target.value)}>
                  {(prod?.sizes ?? []).map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.name} · {peso(s.price)} each
                      {typeof bulkFor(s.key) === 'number' ? `, ${peso(bulkFor(s.key)!)} from ${bulkAt}` : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="How many"
                htmlFor={id('print-qty')}
                hint={[prod?.minQty ? `At least ${prod.minQty}.` : '', prodSize && typeof bulkFor(prodSize.key) === 'number' ? `Bulk price from ${bulkAt}.` : ''].filter(Boolean).join(' ') || undefined}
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
                      onChange={(on) => setPicked(on ? [...picked, x.key] : picked.filter((k) => k !== x.key))}
                      label={x.name}
                      sub={`+${peso(x.price)}`}
                    />
                  ))}
                </fieldset>
              ) : null}
            </>
          ) : (
            <p className="muted small span-2">There’s nothing on the general printing price list. The owner adds products in Printing → Printing prices.</p>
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
          Sheet discount: {tiers[0].pct}% off the sheets from {tiers[0].sheets} A4 sheets in one order, up to {tiers[tiers.length - 1].pct}% from {tiers[tiers.length - 1].sheets}. Every
          design’s sheets count together.
        </p>
      ) : null}
      <div className="row between wrap">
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
            if (kind === 'print') setPicked([]);
          }}
        >
          <Plus size={15} /> {addLabel}
        </Button>
      </div>
    </div>
  );
}
