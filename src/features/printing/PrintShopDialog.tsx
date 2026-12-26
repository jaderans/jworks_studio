import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Dialog } from '../../components/Dialog';
import { Button, Callout, IconButton } from '../../components/ui';
import { Field, MoneyInput, NumberInput, TextInput } from '../../components/form';
import { ART_KEY, DEFAULT_PRINT_SHOP, PINS_KEY, tiersOf } from '../../domain/print';
import { savePrintShop } from '../../services/print';
import type { Cents } from '../../lib/money';
import type { PrintProduct, PrintShop } from '../../db/types';

const newKey = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

/** Which part of the list the dialog edits: button pins, art prints, or the rest (general printing). */
export type ShopPart = 'pins' | 'art' | 'general';
const TITLE: Record<ShopPart, string> = { pins: 'Button pin prices', art: 'Art print prices', general: 'General printing prices' };
const inPart = (part: ShopPart, p: PrintProduct) => (part === 'pins' ? p.key === PINS_KEY : part === 'art' ? p.key === ART_KEY : p.key !== PINS_KEY && p.key !== ART_KEY);

/**
 * Studio's own production prices, one part at a time: button pins (with their price bands), art prints
 * (each size's minimum, the paper stocks), or general printing (business cards, menu boards…). The whole
 * list is saved together; the owner saves it, managers can look.
 */
export function PrintShopDialog({ shop, part = 'general', canSave, onClose }: { shop: PrintShop; part?: ShopPart; canSave: boolean; onClose: () => void }) {
  const app = useApp();
  // Older lists keep a single bulk price: shown and saved as the first band.
  const [s, setS] = useState<PrintShop>(() => ({ ...shop, products: shop.products.map((p) => (p.bulk && !p.tiers?.length ? { ...p, tiers: tiersOf(p), bulk: undefined } : p)) }));
  const [busy, setBusy] = useState(false);
  const setProduct = (i: number, ch: Partial<PrintProduct>) => setS({ ...s, products: s.products.map((p, k) => (k === i ? { ...p, ...ch } : p)) });
  const setOptionPrice = (i: number, optKey: string, sizeKey: string, price: Cents | null) =>
    setProduct(i, { options: s.products[i].options.map((o) => (o.key === optKey ? { ...o, prices: { ...o.prices, [sizeKey]: price } } : o)) });
  const shown = s.products.map((p, i) => ({ p, i })).filter(({ p }) => inPart(part, p));

  const addProduct = () =>
    setS({
      ...s,
      products: [...s.products, { key: newKey('p'), name: '', note: '', sizes: [{ key: newKey('s'), name: '', price: 0 }], options: [], minQty: 0 }],
    });
  const addSize = (i: number) => {
    const p = s.products[i];
    const key = newKey('s');
    const last = p.sizes[p.sizes.length - 1];
    setProduct(i, {
      sizes: [...p.sizes, { key, name: '', price: last?.price ?? 0, ...(last?.minQty ? { minQty: last.minQty } : {}) }],
      options: p.options.map((o) => ({ ...o, prices: { ...o.prices, [key]: last ? (o.prices[last.key] ?? null) : null } })),
      ...(p.tiers ? { tiers: p.tiers.map((t) => ({ ...t, prices: { ...t.prices, [key]: last ? (t.prices[last.key] ?? null) : null } })) } : {}),
    });
  };
  const removeSize = (i: number, key: string) => {
    const p = s.products[i];
    const drop = <T,>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== key));
    setProduct(i, {
      sizes: p.sizes.filter((x) => x.key !== key),
      options: p.options.map((o) => ({ ...o, prices: drop(o.prices) })),
      ...(p.tiers ? { tiers: p.tiers.map((t) => ({ ...t, prices: drop(t.prices) })) } : {}),
    });
  };
  const addOption = (i: number) => {
    const p = s.products[i];
    setProduct(i, { options: [...p.options, { key: newKey('o'), name: '', prices: Object.fromEntries(p.sizes.map((x) => [x.key, 0])) }] });
  };
  const addTier = (i: number) => {
    const p = s.products[i];
    const list = p.tiers ?? [];
    const last = list[list.length - 1];
    const from = last ? last.minQty * 2 : Math.max(20, (p.minQty || 1) * 2);
    setProduct(i, { tiers: [...list, { minQty: from, prices: Object.fromEntries(p.sizes.map((z) => [z.key, last ? (last.prices[z.key] ?? z.price) : z.price])) }] });
  };
  const setTier = (i: number, j: number, ch: { minQty?: number; size?: string; price?: Cents | null }) => {
    const p = s.products[i];
    setProduct(i, {
      tiers: (p.tiers ?? []).map((t, k) => (k !== j ? t : { minQty: ch.minQty ?? t.minQty, prices: ch.size ? { ...t.prices, [ch.size]: ch.price ?? null } : t.prices })),
    });
  };

  const save = async () => {
    setBusy(true);
    try {
      await savePrintShop(s);
      app.toast(`${TITLE[part]} saved`, { tone: 'good' });
      onClose();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : 'Couldn’t save the prices', { tone: 'bad' });
    } finally {
      setBusy(false);
    }
  };
  // "Back to the starting prices" puts back only this part.
  const reset = () => setS({ ...s, products: [...s.products.filter((p) => !inPart(part, p)), ...DEFAULT_PRINT_SHOP.products.filter((p) => inPart(part, p))] });

  return (
    <Dialog
      open
      onClose={onClose}
      title={TITLE[part]}
      size="xwide"
      footer={
        <>
          {canSave ? (
            <Button variant="ghost" onClick={reset}>
              Back to the starting prices
            </Button>
          ) : null}
          <span className="grow" />
          <Button onClick={onClose}>{canSave ? 'Cancel' : 'Close'}</Button>
          {canSave ? (
            <Button variant="primary" onClick={save} disabled={busy}>
              Save prices
            </Button>
          ) : null}
        </>
      }
    >
      {!canSave ? <Callout>Only the owner changes the production prices.</Callout> : null}
      <p className="muted small">
        {part === 'pins'
          ? 'The price each is for one pin. A band’s price starts when the order has that many pins of one size, every design together; below the first band, the size’s own price. Leave a band blank for a size it doesn’t cover.'
          : part === 'art'
            ? 'The price each is for one copy on standard stock; a paper stock adds to it, and “back to back” doubles it. A size’s minimum is for the whole order, designs mixed.'
            : 'Business cards, menu boards, QR standees and everything else that isn’t a sticker, a button pin or an art print. A price is for one piece, and an add-on (laminated, on sintra board with a stand…) is added to each piece. Leave an add-on blank for a size that doesn’t offer it.'}
      </p>
      <fieldset disabled={!canSave} className="plain-fieldset stack">
        {part === 'general' ? (
          <div className="form-grid">
            <Field label="Ready in, from" htmlFor="ps-lead-min" hint="Working days after the proof is approved, for orders with no stickers.">
              <NumberInput id="ps-lead-min" decimals={false} min={0} value={s.leadDays.min} onChange={(n) => setS({ ...s, leadDays: { ...s.leadDays, min: n ?? 0 } })} suffix="days" />
            </Field>
            <Field label="to" htmlFor="ps-lead-max">
              <NumberInput id="ps-lead-max" decimals={false} min={0} value={s.leadDays.max} onChange={(n) => setS({ ...s, leadDays: { ...s.leadDays, max: n ?? 0 } })} suffix="days" />
            </Field>
          </div>
        ) : null}
        {shown.length === 0 ? <p className="muted small">It isn&rsquo;t on the list. Press &ldquo;Back to the starting prices&rdquo; to put it back.</p> : null}
        {shown.map(({ p, i }) => {
          const tiers = p.tiers ?? [];
          const sizeMins = part === 'art' || p.sizes.some((z) => z.minQty);
          const opts = p.options;
          return (
            <section key={p.key} className="card stack tight shop-product" aria-label={p.name || 'New product'}>
              <div className="form-grid">
                <Field label="Product" htmlFor={`ps-name-${p.key}`}>
                  <TextInput id={`ps-name-${p.key}`} value={p.name} onChange={(e) => setProduct(i, { name: e.target.value })} placeholder="e.g. Stickers on sintra board" />
                </Field>
                <Field label="Minimum of each design" htmlFor={`ps-min-${p.key}`} hint="One line of the order; 0 for none.">
                  <NumberInput id={`ps-min-${p.key}`} decimals={false} min={0} value={p.minQty} onChange={(n) => setProduct(i, { minQty: Math.max(0, n ?? 0) })} />
                </Field>
                <Field label="What the customer gets" htmlFor={`ps-note-${p.key}`} className="span-2">
                  <TextInput id={`ps-note-${p.key}`} value={p.note} onChange={(e) => setProduct(i, { note: e.target.value })} placeholder="Paper, finish, what's included" />
                </Field>
              </div>
              {tiers.length ? (
                <div className="row wrap shop-tiers" role="group" aria-label={`Price bands of ${p.name || 'this product'}`}>
                  <span className="label small">Price bands from</span>
                  {tiers.map((t, j) => (
                    <span key={j} className="row shop-tier">
                      <NumberInput ariaLabel={`Band ${j + 2} of ${p.name}: from how many`} decimals={false} min={1} value={t.minQty} onChange={(n) => setTier(i, j, { minQty: Math.max(1, n ?? 1) })} suffix="pcs" />
                      <IconButton label={`Remove the band from ${t.minQty}`} size="sm" plain onClick={() => setProduct(i, { tiers: tiers.filter((_, k) => k !== j) })}>
                        <Trash2 size={15} />
                      </IconButton>
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="table-wrap">
                <table className="table shop-table">
                  <thead>
                    <tr>
                      <th>Size</th>
                      {sizeMins ? <th className="r">Min. an order</th> : null}
                      <th className="r">{tiers.length ? `Each (${p.minQty || 1}–${tiers[0].minQty - 1})` : 'Price each'}</th>
                      {tiers.map((t, j) => (
                        <th key={j} className="r">
                          From {t.minQty}
                        </th>
                      ))}
                      {opts.map((o, j) => (
                        <th key={o.key} className="r">
                          <div className="row shop-opt-head">
                            <TextInput aria-label={`Add-on ${j + 1} of ${p.name || 'this product'}`} value={o.name} onChange={(e) => setProduct(i, { options: opts.map((x) => (x.key === o.key ? { ...x, name: e.target.value } : x)) })} placeholder="Add-on, e.g. Laminated" />
                            <IconButton label={`Remove the add-on ${o.name || j + 1}`} size="sm" plain onClick={() => setProduct(i, { options: opts.filter((x) => x.key !== o.key) })}>
                              <Trash2 size={15} />
                            </IconButton>
                          </div>
                          {o.times ? <span className="tiny muted">{o.times}× the price</span> : o.group ? <span className="tiny muted">one {o.group} at a time</span> : null}
                        </th>
                      ))}
                      <th aria-label="Remove" />
                    </tr>
                  </thead>
                  <tbody>
                    {p.sizes.map((z) => (
                      <tr key={z.key}>
                        <td style={{ minWidth: 160 }}>
                          <TextInput aria-label={`Size of ${p.name || 'this product'}`} value={z.name} onChange={(e) => setProduct(i, { sizes: p.sizes.map((x) => (x.key === z.key ? { ...x, name: e.target.value } : x)) })} placeholder="e.g. A4" />
                        </td>
                        {sizeMins ? (
                          <td className="r" style={{ width: 110 }}>
                            <NumberInput
                              ariaLabel={`Minimum of ${p.name} ${z.name} in one order`}
                              decimals={false}
                              min={0}
                              value={z.minQty ?? null}
                              onChange={(n) => setProduct(i, { sizes: p.sizes.map((x) => (x.key === z.key ? { ...x, minQty: n ? Math.max(0, n) : undefined } : x)) })}
                              placeholder="—"
                            />
                          </td>
                        ) : null}
                        <td className="r" style={{ width: 130 }}>
                          <MoneyInput ariaLabel={`Price of ${p.name} ${z.name}`} value={z.price} onChange={(c) => setProduct(i, { sizes: p.sizes.map((x) => (x.key === z.key ? { ...x, price: c ?? 0 } : x)) })} />
                        </td>
                        {tiers.map((t, j) => (
                          <td key={j} className="r" style={{ width: 120 }}>
                            <MoneyInput ariaLabel={`Price of ${p.name} ${z.name} from ${t.minQty}`} value={t.prices[z.key] ?? null} onChange={(c) => setTier(i, j, { size: z.key, price: c })} placeholder="—" />
                          </td>
                        ))}
                        {opts.map((o) => (
                          <td key={o.key} className="r" style={{ width: 150 }}>
                            {o.times ? (
                              <span className="muted small">{o.times}×</span>
                            ) : (
                              <MoneyInput ariaLabel={`${o.name || 'Add-on'} on ${p.name} ${z.name}`} value={o.prices[z.key] ?? null} onChange={(c) => setOptionPrice(i, o.key, z.key, c)} placeholder="—" />
                            )}
                          </td>
                        ))}
                        <td className="r">
                          <IconButton label={`Remove the size ${z.name || ''}`.trim()} size="sm" plain onClick={() => removeSize(i, z.key)} disabled={p.sizes.length <= 1}>
                            <Trash2 size={15} />
                          </IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="row wrap">
                <Button size="sm" onClick={() => addSize(i)}>
                  <Plus size={15} /> Add a size
                </Button>
                <Button size="sm" onClick={() => addTier(i)}>
                  <Plus size={15} /> Add a price band
                </Button>
                <Button size="sm" onClick={() => addOption(i)}>
                  <Plus size={15} /> Add an add-on
                </Button>
                <span className="grow" />
                <Button size="sm" variant="ghost" onClick={() => setS({ ...s, products: s.products.filter((_, k) => k !== i) })}>
                  <Trash2 size={15} /> Remove {p.name || 'this product'}
                </Button>
              </div>
            </section>
          );
        })}
        {part === 'general' ? (
          <div>
            <Button onClick={addProduct}>
              <Plus size={16} /> Add a product
            </Button>
          </div>
        ) : null}
      </fieldset>
    </Dialog>
  );
}
