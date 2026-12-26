import { useState, type ReactNode } from 'react';
import { BadgeCheck, Image as ImageIcon, Pencil, Printer, Sticker } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { settingValue } from '../../db/settings';
import { useSettingRows } from '../../hooks/data';
import { Button, PageHeader } from '../../components/ui';
import { ART_KEY, PINS_KEY, bandsOf, discountedSheet, fromPrice, optionsFor, shopFrom, volumeTiers } from '../../domain/print';
import { RateCardDialog } from './StickerRatesDialog';
import { PrintShopDialog, type ShopPart } from './PrintShopDialog';
import { peso } from '../../lib/money';
import './printing.css';

/** Production → Products & rates: what the studio makes and what each costs, one card for each order type. */
export function ProductsTab() {
  const app = useApp();
  const rows = useSettingRows();
  const rates = settingValue(rows, 'printRates');
  const shop = shopFrom(settingValue(rows, 'printShop'));
  const [ratesOpen, setRatesOpen] = useState(false);
  const [part, setPart] = useState<ShopPart | null>(null);
  const owner = app.role === 'owner';
  const edit = owner ? 'Edit' : 'See';

  const tiers = volumeTiers(rates);
  const kiss = rates.cuts.find((c) => c.key === 'kiss');
  const cuts = rates.cuts.filter((c) => c.price > 0);
  const pins = shop.products.find((p) => p.key === PINS_KEY);
  const art = shop.products.find((p) => p.key === ART_KEY);
  const general = shop.products.filter((p) => p.key !== PINS_KEY && p.key !== ART_KEY);
  const pinBands = pins?.sizes.length ? bandsOf(pins, pins.sizes[0].key) : [];
  const artStocks = art ? art.options.filter((o) => o.group === 'stock') : [];
  const backToBack = art?.options.find((o) => o.times);

  return (
    <>
      <PageHeader
        title="Products & rates"
        subtitle="What Production makes and what each costs. The sticker rate card is the same as JoshWorks POS → Services; button pins, art prints and general printing are Studio's own prices. Only the owner changes them."
      />
      <div className="product-grid">
        <ProductCard
          icon={<Sticker size={20} />}
          title="Sticker printing"
          sub={`Per A4 sheet${kiss && !kiss.price ? ', kiss cut included' : ''}. At least ${rates.minSheets} sheets an order and ${rates.minPacks} packs of each packaging design. Ready in ${rates.leadDays.min}–${rates.leadDays.max} working days.`}
          action={
            <Button size="sm" onClick={() => setRatesOpen(true)}>
              <Pencil size={15} /> {edit} the sticker rate card
            </Button>
          }
        >
          <div className="table-wrap">
            <table className="table rate-table" aria-label="Sticker sheet prices by sheets in one order">
              <thead>
                <tr>
                  <th>Material</th>
                  <th className="r">{tiers.length ? `1–${tiers[0].sheets - 1}` : 'Per sheet'}</th>
                  {tiers.map((t, i) => (
                    <th key={t.sheets} className="r">
                      {i < tiers.length - 1 ? `${t.sheets}–${tiers[i + 1].sheets - 1}` : `${t.sheets}+`}
                      <span className="tiny muted block">−{t.pct}%</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rates.materials.map((m) => (
                  <tr key={m.key}>
                    <td>
                      <span className="muted tiny block">{m.group}</span>
                      {m.name}
                    </td>
                    <td className="r strong">{peso(m.price)}</td>
                    {tiers.map((t) => (
                      <td key={t.sheets} className="r">
                        {peso(discountedSheet(m.price, t.pct))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Sheets of every design count together; the discount is on the sheet price only.
            {cuts.length ? ` ${cuts.map((c) => `${c.name} +${peso(c.price)}`).join(', ')} a sheet stay full price.` : ''}
            {rates.packs.length ? ` Packaging from ${peso(Math.min(...rates.packs.map((x) => x.small)))} a pack;` : ''}
            {rates.illustration.tiers.length ? ` illustration from ${peso(Math.min(...rates.illustration.tiers.map((x) => x.price)))} a design.` : ''}
          </p>
        </ProductCard>

        {pins ? (
          <ProductCard
            icon={<BadgeCheck size={20} />}
            title="Button pins"
            sub={`At least ${pins.minQty || 1} of each design. The band is set by every pin of one size in the order, designs together.${pins.leadDays ? ` Ready in ${pins.leadDays.min}–${pins.leadDays.max} working days.` : ''}`}
            action={
              <Button size="sm" onClick={() => setPart('pins')}>
                <Pencil size={15} /> {edit} pin prices
              </Button>
            }
          >
            <div className="table-wrap">
              <table className="table rate-table" aria-label="Button pin prices by pieces of one size">
                <thead>
                  <tr>
                    <th>Size</th>
                    {pinBands.map((b) => (
                      <th key={b.label} className="r">
                        {b.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pins.sizes.map((z) => (
                    <tr key={z.key}>
                      <td>{z.name}</td>
                      {bandsOf(pins, z.key).map((b, i) => (
                        <td key={b.label} className={`r${i === 0 ? ' strong' : ''}`}>
                          {peso(b.price)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ProductCard>
        ) : null}

        {art ? (
          <ProductCard
            icon={<ImageIcon size={20} />}
            title="Art prints"
            sub={`At least ${art.minQty || 1} of each design; each size has a minimum for the order, designs mixed.${backToBack ? ' Back to back is 2× the rate.' : ''}${art.leadDays ? ` Ready in ${art.leadDays.min}–${art.leadDays.max} working days.` : ''}`}
            action={
              <Button size="sm" onClick={() => setPart('art')}>
                <Pencil size={15} /> {edit} art print prices
              </Button>
            }
          >
            <div className="table-wrap">
              <table className="table rate-table" aria-label="Art print prices by size and paper">
                <thead>
                  <tr>
                    <th>Size</th>
                    <th className="r">Min.</th>
                    <th className="r">Standard</th>
                    {artStocks.map((o) => (
                      <th key={o.key} className="r">
                        {o.name.split(' ')[0]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {art.sizes.map((z) => {
                    const opts = optionsFor(art, z.key);
                    return (
                      <tr key={z.key}>
                        <td>{z.name}</td>
                        <td className="r muted">{z.minQty ?? '—'}</td>
                        <td className="r strong">{peso(z.price)}</td>
                        {artStocks.map((o) => {
                          const x = opts.find((y) => y.key === o.key);
                          return (
                            <td key={o.key} className="r">
                              {x ? peso(z.price + x.price) : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </ProductCard>
        ) : null}

        <ProductCard
          icon={<Printer size={20} />}
          title="General printing"
          sub={`Business cards, menu boards, QR standees, name tags, labels and prints. Ready in ${shop.leadDays.min}–${shop.leadDays.max} working days after the proof is approved.`}
          action={
            <Button size="sm" onClick={() => setPart('general')}>
              <Pencil size={15} /> {edit} printing prices
            </Button>
          }
        >
          {general.length ? (
            <ul className="product-list">
              {general.map((p) => (
                <li key={p.key}>
                  <span className="grow">
                    <b>{p.name}</b>
                    <span className="muted tiny">
                      {' '}
                      · {p.sizes.length} size{p.sizes.length === 1 ? '' : 's'}
                      {p.options.length ? `, ${p.options.length} add-on${p.options.length === 1 ? '' : 's'}` : ''}
                      {p.minQty ? `, min. ${p.minQty}` : ''}
                    </span>
                  </span>
                  {p.sizes.length ? <span className="nowrap">from {peso(fromPrice(p))}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Nothing on the general printing list yet.</p>
          )}
        </ProductCard>
      </div>

      {ratesOpen ? <RateCardDialog rates={rates} canSave={owner} onClose={() => setRatesOpen(false)} /> : null}
      {part ? <PrintShopDialog shop={shop} part={part} canSave={owner} onClose={() => setPart(null)} /> : null}
    </>
  );
}

function ProductCard({ icon, title, sub, action, children }: { icon: ReactNode; title: string; sub: string; action: ReactNode; children: ReactNode }) {
  return (
    <section className="card stack tight product-card" aria-label={title}>
      <div className="product-head">
        <span className="product-icon" aria-hidden="true">
          {icon}
        </span>
        <div className="grow">
          <h2>{title}</h2>
          <p className="muted small">{sub}</p>
        </div>
      </div>
      {children}
      <div className="row product-actions">{action}</div>
    </section>
  );
}
