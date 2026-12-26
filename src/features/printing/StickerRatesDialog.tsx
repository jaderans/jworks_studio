import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Dialog } from '../../components/Dialog';
import { Button, Callout, IconButton } from '../../components/ui';
import { Field, MoneyInput, NumberInput } from '../../components/form';
import { DEFAULT_PRINT_RATES, perSheet, sizeName } from '../../domain/print';
import { readDevicePosRates, savePrintRates } from '../../services/print';
import { peso, type Cents } from '../../lib/money';
import type { CutArea, IllustrationTier, PackSize, PrintRates } from '../../db/types';

/** The rate card: the same as the POS's. The owner saves it; managers can look. */
export function RateCardDialog({ rates, canSave, onClose }: { rates: PrintRates; canSave: boolean; onClose: () => void }) {
  const app = useApp();
  const [r, setR] = useState<PrintRates>(rates);
  const [posRates, setPosRates] = useState<PrintRates | null>(null);
  useEffect(() => {
    void readDevicePosRates().then(setPosRates);
  }, []);
  const setMat = (i: number, ch: Partial<PrintRates['materials'][number]>) => setR({ ...r, materials: r.materials.map((m, k) => (k === i ? { ...m, ...ch } : m)) });
  const setCut = (i: number, price: Cents) => setR({ ...r, cuts: r.cuts.map((c, k) => (k === i ? { ...c, price } : c)) });
  const setPack = (i: number, s: PackSize, price: Cents) => setR({ ...r, packs: r.packs.map((p, k) => (k === i ? { ...p, [s]: price } : p)) });
  const setTier = (i: number, ch: Partial<IllustrationTier>) => setR({ ...r, illustration: { ...r.illustration, tiers: r.illustration.tiers.map((x, k) => (k === i ? { ...x, ...ch } : x)) } });
  const setTierSet = (i: number, j: number, price: Cents) => setTier(i, { sets: r.illustration.tiers[i].sets.map((x, k) => (k === j ? { ...x, price } : x)) });
  const setSizes = [...new Set(r.illustration.tiers.flatMap((x) => x.sets.map((y) => y.designs)))].sort((a, b) => a - b);
  const volume = r.volume ?? [];
  const setVolume = (next: { sheets: number; pct: number }[]) => setR({ ...r, volume: next });
  const save = async () => {
    try {
      await savePrintRates(r);
      app.toast('Rate card saved', { tone: 'good' });
      onClose();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : 'Couldn’t save the rate card', { tone: 'bad' });
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Sticker printing rate card"
      size="xwide"
      footer={
        <>
          {canSave ? (
            <>
              <Button variant="ghost" onClick={() => setR(DEFAULT_PRINT_RATES)}>
                Back to the 2026 rate sheet
              </Button>
              {posRates ? (
                <Button variant="ghost" onClick={() => setR({ ...posRates, volume: r.volume })}>
                  Use the POS&rsquo;s rate card
                </Button>
              ) : null}
            </>
          ) : null}
          <span className="grow" />
          <Button onClick={onClose}>{canSave ? 'Cancel' : 'Close'}</Button>
          {canSave ? (
            <Button variant="primary" onClick={save}>
              Save rate card
            </Button>
          ) : null}
        </>
      }
    >
      {!canSave ? <Callout>Only the owner changes the rate card.</Callout> : null}
      <p className="muted small">The same rate card as JoshWorks POS → Services. Prices are per A4 sheet with kiss cut. “Cost” is what one sheet costs the studio (paper, laminate, ink); it&rsquo;s booked as the job&rsquo;s materials. Leave it blank if you don&rsquo;t know it yet.</p>
      <fieldset disabled={!canSave} className="plain-fieldset stack">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Material</th>
                <th className="r">Price / sheet</th>
                <th className="r">Cost / sheet</th>
              </tr>
            </thead>
            <tbody>
              {r.materials.map((m, i) => (
                <tr key={m.key}>
                  <td>
                    <b>{m.group}</b> {m.name}
                  </td>
                  <td className="r" style={{ width: 140 }}>
                    <MoneyInput ariaLabel={`Price of ${m.group} ${m.name}`} value={m.price} onChange={(c) => setMat(i, { price: c ?? 0 })} />
                  </td>
                  <td className="r" style={{ width: 140 }}>
                    <MoneyInput ariaLabel={`Cost of ${m.group} ${m.name}`} value={m.cost} onChange={(c) => setMat(i, { cost: c })} placeholder="—" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid-2">
          <div className="stack tight">
            <span className="label strong small">Cutting add-ons (per sheet)</span>
            {r.cuts.map((c, i) => (
              <Field key={c.key} label={c.name} htmlFor={`rc-cut-${c.key}`}>
                <MoneyInput id={`rc-cut-${c.key}`} value={c.price} onChange={(v) => setCut(i, v ?? 0)} />
              </Field>
            ))}
          </div>
          <div className="stack tight">
            <span className="label strong small">Rules</span>
            <div className="form-grid">
              <Field label="Minimum A4 sheets" htmlFor="rc-min">
                <NumberInput id="rc-min" decimals={false} min={1} value={r.minSheets} onChange={(n) => setR({ ...r, minSheets: Math.max(1, n ?? 1) })} />
              </Field>
              <Field label="Minimum packs per design" htmlFor="rc-packs">
                <NumberInput id="rc-packs" decimals={false} min={1} value={r.minPacks} onChange={(n) => setR({ ...r, minPacks: Math.max(1, n ?? 1) })} />
              </Field>
              <Field label="Lead time from" htmlFor="rc-lead-min">
                <NumberInput id="rc-lead-min" decimals={false} min={0} value={r.leadDays.min} onChange={(n) => setR({ ...r, leadDays: { ...r.leadDays, min: n ?? 0 } })} suffix="days" />
              </Field>
              <Field label="to" htmlFor="rc-lead-max">
                <NumberInput id="rc-lead-max" decimals={false} min={0} value={r.leadDays.max} onChange={(n) => setR({ ...r, leadDays: { ...r.leadDays, max: n ?? 0 } })} suffix="days" />
              </Field>
              <Field label="Down payment" htmlFor="rc-down">
                <NumberInput id="rc-down" min={0} value={r.downPct} onChange={(n) => setR({ ...r, downPct: Math.min(100, Math.max(0, n ?? 0)) })} suffix="%" />
              </Field>
              <Field label="Printer’s share" htmlFor="rc-printer" hint="The default for new orders.">
                <NumberInput id="rc-printer" min={0} value={r.printerPct} onChange={(n) => setR({ ...r, printerPct: Math.min(100, Math.max(0, n ?? 0)) })} suffix="%" />
              </Field>
              <Field label="Illustrator’s share" htmlFor="rc-artist" hint="Of the illustration; the default for new orders.">
                <NumberInput id="rc-artist" min={0} value={r.illustration.artistPct} onChange={(n) => setR({ ...r, illustration: { ...r.illustration, artistPct: Math.min(100, Math.max(0, n ?? 0)) } })} suffix="%" />
              </Field>
            </div>
          </div>
        </div>
        <div className="stack tight">
          <span className="label strong small">Sheet volume discount (Studio only)</span>
          <p className="muted small">
            Comes off the sticker sheets and peel-off sheets when one order reaches this many A4 sheets, every design together. It shows on service orders, quotes and the price list. The POS
            doesn&rsquo;t use it.
          </p>
          {volume.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>From (A4 sheets)</th>
                    <th className="r">Off the sheets</th>
                    <th aria-label="Remove" />
                  </tr>
                </thead>
                <tbody>
                  {volume.map((t, i) => (
                    <tr key={i}>
                      <td style={{ width: 180 }}>
                        <NumberInput ariaLabel={`Tier ${i + 1}: from how many sheets`} decimals={false} min={1} value={t.sheets} onChange={(n) => setVolume(volume.map((x, k) => (k === i ? { ...x, sheets: Math.max(1, n ?? 1) } : x)))} suffix="sheets" />
                      </td>
                      <td className="r" style={{ width: 160 }}>
                        <NumberInput ariaLabel={`Tier ${i + 1}: percent off`} min={0} value={t.pct} onChange={(n) => setVolume(volume.map((x, k) => (k === i ? { ...x, pct: Math.min(90, Math.max(0, n ?? 0)) } : x)))} suffix="%" />
                      </td>
                      <td className="r">
                        <IconButton label={`Remove the ${t.sheets}-sheet tier`} size="sm" onClick={() => setVolume(volume.filter((_, k) => k !== i))}>
                          <Trash2 size={15} />
                        </IconButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">No volume discount.</p>
          )}
          <div className="row">
            <Button size="sm" onClick={() => { const last = volume[volume.length - 1]; setVolume([...volume, { sheets: (last?.sheets ?? 10) + 5, pct: (last?.pct ?? 0) + 1 }]); }}>
              <Plus size={15} /> Add a tier
            </Button>
          </div>
        </div>
        <CutAreaFields rates={r} onChange={setR} />
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Packaging (per pack)</th>
                <th className="r">Small</th>
                <th className="r">Medium</th>
                <th className="r">Large</th>
              </tr>
            </thead>
            <tbody>
              {r.packs.map((p, i) => (
                <tr key={p.key}>
                  <td>{p.name}</td>
                  {(['small', 'medium', 'large'] as const).map((s) => (
                    <td key={s} className="r" style={{ width: 120 }}>
                      <MoneyInput ariaLabel={`${p.name}, ${s}`} value={p[s]} onChange={(c) => setPack(i, s, c ?? 0)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Sticker illustration</th>
                <th className="r">1 design</th>
                {setSizes.map((n) => (
                  <th key={n} className="r">
                    Set of {n}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.illustration.tiers.map((x, i) => (
                <tr key={x.key}>
                  <td>
                    <b>{x.name}</b>
                    <div className="muted tiny">{x.note}</div>
                  </td>
                  <td className="r" style={{ width: 120 }}>
                    <MoneyInput ariaLabel={`${x.name}, one design`} value={x.price} onChange={(c) => setTier(i, { price: c ?? 0 })} />
                  </td>
                  {setSizes.map((n) => {
                    const j = x.sets.findIndex((y) => y.designs === n);
                    return (
                      <td key={n} className="r" style={{ width: 120 }}>
                        {j >= 0 ? (
                          <>
                            <MoneyInput ariaLabel={`${x.name}, set of ${n}`} value={x.sets[j].price} onChange={(c) => setTierSet(i, j, c ?? 0)} />
                            <div className={`tiny ${x.sets[j].price < n * x.price ? 'muted' : 'bad'}`}>{x.sets[j].price < n * x.price ? `save ${peso(n * x.price - x.sets[j].price)}` : 'no saving'}</div>
                          </>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>
    </Dialog>
  );
}

/** The cut area and the size guide; counts are worked out, never typed. */
function CutAreaFields({ rates: r, onChange }: { rates: PrintRates; onChange: (r: PrintRates) => void }) {
  const area = r.cutArea ?? DEFAULT_PRINT_RATES.cutArea;
  const setArea = (ch: Partial<CutArea>) => onChange({ ...r, cutArea: { ...area, ...ch } });
  const setSize = (i: number, ch: { w?: number; h?: number }) =>
    onChange({
      ...r,
      stickerSizes: r.stickerSizes.map((s, k) => {
        if (k !== i) return s;
        const next = { ...s, ...ch };
        return { ...next, name: sizeName(next.w, next.h) };
      }),
    });
  return (
    <div className="grid-2">
      <div className="stack tight">
        <span className="label strong small">Where the cutter cuts</span>
        <p className="muted small">Cricut Print Then Cut prints registration marks around the design, so stickers only fit inside this area of the A4. Cricut&rsquo;s A4 limit is 7.2 × 10.62 in.</p>
        <div className="form-grid">
          <Field label="Cut area width" htmlFor="rc-area-w">
            <NumberInput id="rc-area-w" min={0} value={area.w} onChange={(n) => setArea({ w: Math.max(0, n ?? 0) })} suffix="in" />
          </Field>
          <Field label="Cut area height" htmlFor="rc-area-h">
            <NumberInput id="rc-area-h" min={0} value={area.h} onChange={(n) => setArea({ h: Math.max(0, n ?? 0) })} suffix="in" />
          </Field>
          <Field label="Space between stickers" htmlFor="rc-gap" hint="3 mm for die cut, 5 mm when trimming by hand.">
            <NumberInput id="rc-gap" min={0} value={area.gapMm} onChange={(n) => setArea({ gapMm: Math.max(0, n ?? 0) })} suffix="mm" />
          </Field>
        </div>
      </div>
      <div className="stack tight">
        <span className="label strong small">Size guide</span>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Width</th>
                <th>Height</th>
                <th className="r">Per A4</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {r.stickerSizes.map((s, i) => (
                <tr key={i}>
                  <td style={{ width: 110 }}>
                    <NumberInput ariaLabel={`Width of ${s.name}`} min={0} value={s.w} onChange={(n) => setSize(i, { w: n ?? 0 })} suffix="in" />
                  </td>
                  <td style={{ width: 110 }}>
                    <NumberInput ariaLabel={`Height of ${s.name}`} min={0} value={s.h} onChange={(n) => setSize(i, { h: n ?? 0 })} suffix="in" />
                  </td>
                  <td className="r">{perSheet({ cutArea: area }, s.w, s.h)}</td>
                  <td className="r">
                    <IconButton label={`Remove ${s.name}`} size="sm" plain onClick={() => onChange({ ...r, stickerSizes: r.stickerSizes.filter((_, k) => k !== i) })}>
                      <Trash2 size={15} />
                    </IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <Button size="sm" onClick={() => onChange({ ...r, stickerSizes: [...r.stickerSizes, { name: sizeName(2, 2), w: 2, h: 2 }] })}>
            <Plus size={15} /> Add a size
          </Button>
        </div>
      </div>
    </div>
  );
}
