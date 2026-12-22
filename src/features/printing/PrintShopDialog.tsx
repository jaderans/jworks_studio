import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Dialog } from '../../components/Dialog';
import { Button, Callout, IconButton } from '../../components/ui';
import { Field, MoneyInput, NumberInput, TextInput } from '../../components/form';
import { DEFAULT_PRINT_SHOP } from '../../domain/print';
import { savePrintShop } from '../../services/print';
import type { Cents } from '../../lib/money';
import type { PrintProduct, PrintShop } from '../../db/types';

const newKey = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

/** General printing prices (business cards, menu boards, QR standees…): the owner saves them; managers can look. */
export function PrintShopDialog({ shop, canSave, onClose }: { shop: PrintShop; canSave: boolean; onClose: () => void }) {
  const app = useApp();
  const [s, setS] = useState<PrintShop>(shop);
  const [busy, setBusy] = useState(false);
  const setProduct = (i: number, ch: Partial<PrintProduct>) => setS({ ...s, products: s.products.map((p, k) => (k === i ? { ...p, ...ch } : p)) });
  const setOptionPrice = (i: number, optKey: string, sizeKey: string, price: Cents | null) =>
    setProduct(i, { options: s.products[i].options.map((o) => (o.key === optKey ? { ...o, prices: { ...o.prices, [sizeKey]: price } } : o)) });

  const addProduct = () =>
    setS({
      ...s,
      products: [...s.products, { key: newKey('p'), name: '', note: '', sizes: [{ key: newKey('s'), name: '', price: 0 }], options: [], minQty: 0 }],
    });
  const addSize = (i: number) => {
    const p = s.products[i];
    const key = newKey('s');
    const last = p.sizes[p.sizes.length - 1];
    setProduct(i, { sizes: [...p.sizes, { key, name: '', price: last?.price ?? 0 }], options: p.options.map((o) => ({ ...o, prices: { ...o.prices, [key]: last ? (o.prices[last.key] ?? null) : null } })) });
  };
  const removeSize = (i: number, key: string) => {
    const p = s.products[i];
    setProduct(i, { sizes: p.sizes.filter((x) => x.key !== key), options: p.options.map((o) => ({ ...o, prices: Object.fromEntries(Object.entries(o.prices).filter(([k]) => k !== key)) })) });
  };
  const addOption = (i: number) => {
    const p = s.products[i];
    setProduct(i, { options: [...p.options, { key: newKey('o'), name: '', prices: Object.fromEntries(p.sizes.map((x) => [x.key, 0])) }] });
  };

  const save = async () => {
    setBusy(true);
    try {
      await savePrintShop(s);
      app.toast('Printing prices saved', { tone: 'good' });
      onClose();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : 'Couldn’t save the prices', { tone: 'bad' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="General printing prices"
      size="xwide"
      footer={
        <>
          {canSave ? (
            <Button variant="ghost" onClick={() => setS(DEFAULT_PRINT_SHOP)}>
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
      {!canSave ? <Callout>Only the owner changes the printing prices.</Callout> : null}
      <p className="muted small">
        Business cards, menu boards, QR standees and everything else that isn&rsquo;t a sticker. The sticker rate card stays the same as JoshWorks POS; these prices are Studio&rsquo;s own. A price is for one piece, and an add-on (laminated, on sintra board with a stand…) is added to each piece. Leave an add-on blank for a size that doesn&rsquo;t offer it.
      </p>
      <fieldset disabled={!canSave} className="plain-fieldset stack">
        <div className="form-grid">
          <Field label="Ready in, from" htmlFor="ps-lead-min" hint="Working days after the proof is approved, for orders with no stickers.">
            <NumberInput id="ps-lead-min" decimals={false} min={0} value={s.leadDays.min} onChange={(n) => setS({ ...s, leadDays: { ...s.leadDays, min: n ?? 0 } })} suffix="days" />
          </Field>
          <Field label="to" htmlFor="ps-lead-max">
            <NumberInput id="ps-lead-max" decimals={false} min={0} value={s.leadDays.max} onChange={(n) => setS({ ...s, leadDays: { ...s.leadDays, max: n ?? 0 } })} suffix="days" />
          </Field>
        </div>
        {s.products.map((p, i) => (
          <section key={p.key} className="card stack tight shop-product" aria-label={p.name || 'New product'}>
            <div className="form-grid">
              <Field label="Product" htmlFor={`ps-name-${p.key}`}>
                <TextInput id={`ps-name-${p.key}`} value={p.name} onChange={(e) => setProduct(i, { name: e.target.value })} placeholder="e.g. Stickers on sintra board" />
              </Field>
              <Field label="Minimum per order" htmlFor={`ps-min-${p.key}`} hint="0 for none.">
                <NumberInput id={`ps-min-${p.key}`} decimals={false} min={0} value={p.minQty} onChange={(n) => setProduct(i, { minQty: Math.max(0, n ?? 0) })} />
              </Field>
              <Field label="Bulk price from" htmlFor={`ps-bulk-${p.key}`} hint="Pieces in one order for the lower price each; 0 for none.">
                <NumberInput
                  id={`ps-bulk-${p.key}`}
                  decimals={false}
                  min={0}
                  value={p.bulk?.minQty ?? 0}
                  onChange={(n) => setProduct(i, { bulk: { minQty: Math.max(0, n ?? 0), prices: p.bulk?.prices ?? Object.fromEntries(p.sizes.map((x) => [x.key, x.price])) } })}
                  suffix="pcs"
                />
              </Field>
              <Field label="What the customer gets" htmlFor={`ps-note-${p.key}`}>
                <TextInput id={`ps-note-${p.key}`} value={p.note} onChange={(e) => setProduct(i, { note: e.target.value })} placeholder="Paper, finish, what's included" />
              </Field>
            </div>
            <div className="table-wrap">
              <table className="table shop-table">
                <thead>
                  <tr>
                    <th>Size</th>
                    <th className="r">Price each</th>
                    {p.bulk?.minQty ? <th className="r">From {p.bulk.minQty}</th> : null}
                    {p.options.map((o, j) => (
                      <th key={o.key} className="r">
                        <div className="row shop-opt-head">
                          <TextInput aria-label={`Add-on ${j + 1} of ${p.name || 'this product'}`} value={o.name} onChange={(e) => setProduct(i, { options: p.options.map((x) => (x.key === o.key ? { ...x, name: e.target.value } : x)) })} placeholder="Add-on, e.g. Laminated" />
                          <IconButton label={`Remove the add-on ${o.name || j + 1}`} size="sm" plain onClick={() => setProduct(i, { options: p.options.filter((x) => x.key !== o.key) })}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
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
                      <td className="r" style={{ width: 130 }}>
                        <MoneyInput ariaLabel={`Price of ${p.name} ${z.name}`} value={z.price} onChange={(c) => setProduct(i, { sizes: p.sizes.map((x) => (x.key === z.key ? { ...x, price: c ?? 0 } : x)) })} />
                      </td>
                      {p.bulk?.minQty ? (
                        <td className="r" style={{ width: 130 }}>
                          <MoneyInput
                            ariaLabel={`Bulk price of ${p.name} ${z.name}`}
                            value={p.bulk.prices[z.key] ?? null}
                            onChange={(c) => setProduct(i, { bulk: { minQty: p.bulk!.minQty, prices: { ...p.bulk!.prices, [z.key]: c } } })}
                            placeholder="—"
                          />
                        </td>
                      ) : null}
                      {p.options.map((o) => (
                        <td key={o.key} className="r" style={{ width: 150 }}>
                          <MoneyInput ariaLabel={`${o.name || 'Add-on'} on ${p.name} ${z.name}`} value={o.prices[z.key] ?? null} onChange={(c) => setOptionPrice(i, o.key, z.key, c)} placeholder="—" />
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
              <Button size="sm" onClick={() => addOption(i)}>
                <Plus size={15} /> Add an add-on
              </Button>
              <span className="grow" />
              <Button size="sm" variant="ghost" onClick={() => setS({ ...s, products: s.products.filter((_, k) => k !== i) })}>
                <Trash2 size={15} /> Remove {p.name || 'this product'}
              </Button>
            </div>
          </section>
        ))}
        <div>
          <Button onClick={addProduct}>
            <Plus size={16} /> Add a product
          </Button>
        </div>
      </fieldset>
    </Dialog>
  );
}
