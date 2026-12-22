import { useState } from 'react';
import { FileDown, Mail } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Dialog } from '../../components/Dialog';
import { Button, Callout } from '../../components/ui';
import { Check, Field, Select, TextInput } from '../../components/form';
import { settingValue } from '../../db/settings';
import { useClients, useSettingRows } from '../../hooks/data';
import { fromPrice } from '../../domain/print';
import { printPriceListEmail } from '../../email/templates';
import { emailReady, sendEmail } from '../../email/send';
import { safeFileName } from '../../lib/files';
import { todayISO } from '../../lib/time';
import type { PrintRates, PrintShop } from '../../db/types';

/** The printing price list as a PDF: stickers, general printing or both, downloaded or emailed. */
export function PriceListDialog({ rates, shop, onClose }: { rates: PrintRates; shop: PrintShop; onClose: () => void }) {
  const app = useApp();
  const rows = useSettingRows();
  const clients = useClients();
  const business = settingValue(rows, 'business');
  const payMethods = settingValue(rows, 'payMethods');
  const email = settingValue(rows, 'email');
  const [stickers, setStickers] = useState(true);
  const [general, setGeneral] = useState(shop.products.length > 0);
  const [name, setName] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<'' | 'pdf' | 'email'>('');

  const pdf = async () => {
    const { buildPrintPriceListPdf } = await import('../../reports/studioDocs');
    return buildPrintPriceListPdf({ business, payMethods, rates, shop, date: todayISO(), preparedFor: name.trim() || undefined, stickers, general });
  };
  const fileName = `${safeFileName(business.name || 'JoshWorks')} - printing price list${name.trim() ? ` - ${safeFileName(name.trim())}` : ''}.pdf`;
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
  const pickClient = (id: string) => {
    const c = (clients ?? []).find((x) => x.id === id);
    if (!c) return;
    setName(c.name);
    if (c.email) setTo(c.email);
  };
  const from = [
    ...(general ? shop.products.filter((p) => p.sizes.length).map((p) => ({ label: p.name, price: fromPrice(p) })) : []),
    ...(stickers && rates.materials.length ? [{ label: 'Sticker sheets, per A4', price: Math.min(...rates.materials.map((m) => m.price)) }] : []),
  ];
  const nothing = !stickers && !general;

  return (
    <Dialog
      open
      onClose={onClose}
      title="Printing price list"
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <span className="grow" />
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
                await sendEmail({ email: to.trim(), name: name.trim() }, printPriceListEmail(business, { name: name.trim(), stickers, general, from }), {
                  what: 'the printing price list',
                  attachments: [{ name: fileName, blob: await renderPdf(await pdf()) }],
                });
                app.toast(`Price list emailed to ${to.trim()}`, { tone: 'good' });
                onClose();
              })
            }
          >
            <Mail size={16} /> Email it
          </Button>
        </>
      }
    >
      <p className="muted small">One PDF with the current prices, on the letterhead, with how to order and the payment QR codes. Send it when someone asks how much, or attach it to an email campaign.</p>
      <div className="stack tight">
        <Check id="pl-general" checked={general} onChange={setGeneral} disabled={!shop.products.length} label="General printing" sub="Business cards, menu boards, QR standees, name tags, prints and the rest" />
        <Check id="pl-stickers" checked={stickers} onChange={setStickers} label="Sticker printing" sub="Sheets, cuts, how many fit on an A4, peel-off sheets, packaging and illustration" />
      </div>
      {nothing ? <Callout tone="warn">Pick at least one.</Callout> : null}
      <div className="form-grid">
        <Field label="Saved client" htmlFor="pl-client" hint="Optional: fills in the name and email.">
          <Select id="pl-client" value="" onChange={(e) => pickClient(e.target.value)}>
            <option value="">Pick a client…</option>
            {(clients ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prepared for" htmlFor="pl-name" hint="Optional: printed on the price list.">
          <TextInput id="pl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hilway Café" />
        </Field>
        <Field label="Email to" htmlFor="pl-to" className="span-2" hint={emailReady(email) ? 'Sent from the studio Gmail, with the PDF attached.' : 'Connect the studio Gmail in Settings → Email to send it from here; or download the PDF and attach it yourself.'}>
          <TextInput id="pl-to" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" />
        </Field>
      </div>
    </Dialog>
  );
}
