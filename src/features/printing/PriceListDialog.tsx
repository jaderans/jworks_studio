import { useState } from 'react';
import { FileDown, Mail } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Dialog } from '../../components/Dialog';
import { Button, Callout, PageHeader } from '../../components/ui';
import { Check, Field, Select, TextInput } from '../../components/form';
import { settingValue } from '../../db/settings';
import { useClients, useSettingRows } from '../../hooks/data';
import { ART_KEY, PINS_KEY, fromPrice, shopFrom } from '../../domain/print';
import { printPriceListEmail } from '../../email/templates';
import { emailReady, sendEmail } from '../../email/send';
import { safeFileName } from '../../lib/files';
import { peso } from '../../lib/money';
import { todayISO } from '../../lib/time';
import type { PrintRates, PrintShop } from '../../db/types';

/** The production price list as a PDF: stickers, button pins, art prints and general printing, downloaded or emailed. */
function PriceListForm({ rates, shop, onSent, idPrefix = 'pl' }: { rates: PrintRates; shop: PrintShop; onSent?: () => void; idPrefix?: string }) {
  const app = useApp();
  const rows = useSettingRows();
  const clients = useClients();
  const business = settingValue(rows, 'business');
  const payMethods = settingValue(rows, 'payMethods');
  const email = settingValue(rows, 'email');
  const hasPins = shop.products.some((p) => p.key === PINS_KEY);
  const hasArt = shop.products.some((p) => p.key === ART_KEY);
  const generalList = shop.products.filter((p) => p.key !== PINS_KEY && p.key !== ART_KEY);
  const [stickers, setStickers] = useState(true);
  const [pins, setPins] = useState(hasPins);
  const [art, setArt] = useState(hasArt);
  const [general, setGeneral] = useState(generalList.length > 0);
  const [name, setName] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<'' | 'pdf' | 'email'>('');
  const id = (s: string) => `${idPrefix}-${s}`;

  const pdf = async () => {
    const { buildPrintPriceListPdf } = await import('../../reports/studioDocs');
    return buildPrintPriceListPdf({ business, payMethods, rates, shop, date: todayISO(), preparedFor: name.trim() || undefined, stickers, pins, art, general });
  };
  const fileName = `${safeFileName(business.name || 'JoshWorks')} - production price list${name.trim() ? ` - ${safeFileName(name.trim())}` : ''}.pdf`;
  const run = async (what: 'pdf' | 'email', job: () => Promise<void>) => {
    setBusy(what);
    try {
      await job();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : 'Couldn’t do that', { tone: 'bad' });
    } finally {
      setBusy('');
    }
  };
  const pickClient = (cid: string) => {
    const c = (clients ?? []).find((x) => x.id === cid);
    if (!c) return;
    setName(c.name);
    if (c.email) setTo(c.email);
  };
  const included = shop.products.filter((p) => (p.key === PINS_KEY ? pins : p.key === ART_KEY ? art : general));
  const from = [
    ...(stickers && rates.materials.length ? [{ label: 'Sticker sheets, per A4', price: Math.min(...rates.materials.map((m) => m.price)) }] : []),
    ...included.filter((p) => p.sizes.length).map((p) => ({ label: p.name, price: fromPrice(p) })),
  ];
  const nothing = !stickers && !pins && !art && !general;

  return (
    <div className="stack">
      <fieldset className="plain-fieldset stack tight">
        <legend className="label strong small">What goes on it</legend>
        <Check id={id('stickers')} checked={stickers} onChange={setStickers} label="Sticker printing" sub="Sheets with the volume discount, cuts, how many fit on an A4, peel-off sheets, packaging and illustration" />
        {hasPins ? <Check id={id('pins')} checked={pins} onChange={setPins} label="Button pins" sub="Every size, with the price bands" /> : null}
        {hasArt ? <Check id={id('art')} checked={art} onChange={setArt} label="Art prints" sub="Every size on each paper stock, with the minimums" /> : null}
        <Check id={id('general')} checked={general} onChange={setGeneral} disabled={!generalList.length} label="General printing" sub="Business cards, menu boards, QR standees, name tags, labels and prints" />
      </fieldset>
      {nothing ? <Callout tone="warn">Pick at least one.</Callout> : null}
      <div className="form-grid">
        <Field label="Saved client" htmlFor={id('client')} hint="Optional: fills in the name and email.">
          <Select id={id('client')} value="" onChange={(e) => pickClient(e.target.value)}>
            <option value="">Pick a client…</option>
            {(clients ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prepared for" htmlFor={id('name')} hint="Optional: printed on the price list.">
          <TextInput id={id('name')} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hilway Café" />
        </Field>
        <Field label="Email to" htmlFor={id('to')} className="span-2" hint={emailReady(email) ? 'Sent from the studio Gmail, with the PDF attached.' : 'Connect the studio Gmail in Settings → Email to send it from here; or download the PDF and attach it yourself.'}>
          <TextInput id={id('to')} type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" />
        </Field>
      </div>
      <div className="row wrap price-list-actions">
        <Button
          disabled={!!busy || nothing}
          onClick={() =>
            run('pdf', async () => {
              const { deliverPdf } = await import('../../reports/pdf');
              await deliverPdf(await pdf(), fileName);
            })
          }
        >
          <FileDown size={16} /> PDF
        </Button>
        <Button
          variant="primary"
          disabled={!!busy || nothing || !to.trim() || !emailReady(email)}
          title={emailReady(email) ? undefined : 'Connect the studio Gmail in Settings → Email first'}
          onClick={() =>
            run('email', async () => {
              const { renderPdf } = await import('../../reports/pdf');
              await sendEmail({ email: to.trim(), name: name.trim() }, printPriceListEmail(business, { name: name.trim(), stickers, general: pins || art || general, from }), {
                what: 'the production price list',
                attachments: [{ name: fileName, blob: await renderPdf(await pdf()) }],
              });
              app.toast(`Price list emailed to ${to.trim()}`, { tone: 'good' });
              onSent?.();
            })
          }
        >
          <Mail size={16} /> Email it
        </Button>
      </div>
      {from.length ? (
        <div className="stack tight">
          <span className="label strong small">Starting prices on it</span>
          <ul className="product-list">
            {from.map((x) => (
              <li key={x.label}>
                <span className="grow">{x.label}</span>
                <span className="nowrap">from {peso(x.price)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** The price list in a dialog, from an email campaign. */
export function PriceListDialog({ rates, shop, onClose }: { rates: PrintRates; shop: PrintShop; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title="Production price list" footer={<Button onClick={onClose}>Close</Button>}>
      <p className="muted small">One PDF with the current prices, on the letterhead, with how to order and the payment QR codes. Send it when someone asks how much, or attach it to an email campaign.</p>
      <PriceListForm rates={rates} shop={shop} onSent={onClose} />
    </Dialog>
  );
}

/** Production → Price list. */
export function PriceListTab() {
  const rows = useSettingRows();
  const rates = settingValue(rows, 'printRates');
  const shop = shopFrom(settingValue(rows, 'printShop'));
  return (
    <>
      <PageHeader title="Price list" subtitle="One PDF with the current prices, on the letterhead, with how to order and the payment QR codes. Send it when someone asks how much, or attach it to an email campaign." />
      <section className="card price-list-card" aria-label="Make the price list">
        <PriceListForm rates={rates} shop={shop} idPrefix="plt" />
      </section>
    </>
  );
}
