import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useSearchParams } from 'react-router';
import { Ban, Briefcase, FileDown, Pencil, Plus, Printer, RotateCcw, Trash2, UserRound, X } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { settingValue } from '../../db/settings';
import { useClients, useJobMoney, useJobs, useMembers, usePayments, useSettingRows } from '../../hooks/data';
import { Dialog } from '../../components/Dialog';
import { Badge, Button, Callout, EmptyState, IconButton, Loading, PageHeader, Segmented, Stat } from '../../components/ui';
import { Field, MoneyInput, NumberInput, SearchInput, Select, TextArea, TextInput } from '../../components/form';
import { PaymentDialog, type PaymentPreset } from '../money/PaymentDialog';
import {
  ORDER_TYPE_LABEL, PRINT_STAGE_LABEL, blankDelivery, leadDaysFor, lineTotal, orderTypes, printKind, printStage, printTotals, printWarnings, shopFrom, withBands, withVolume, type OrderType,
  type PrintStage,
} from '../../domain/print';
import { approvePrint, markProofSent, savePrintOrder, setPrintStage } from '../../services/print';
import { checkCouponForJob } from '../../services/posCoupons';
import { PrintLineBuilder } from './LineBuilder';
import { ProductsTab } from './ProductsTab';
import { PriceListTab } from './PriceListDialog';
import { peso, sum, type Cents } from '../../lib/money';
import { fmtDateTime, fmtIsoDate, todayISO } from '../../lib/time';
import { safeFileName } from '../../lib/files';
import type { JobMoney, JobView, Payment, PrintDelivery, PrintJob, PrintLine, PrintRates, PrintShop } from '../../db/types';
import './printing.css';

/** One production order on the page: its job, the order, where it is and what's paid. */
interface Order {
  job: JobView;
  money: JobMoney;
  print: PrintJob;
  stage: PrintStage;
  total: Cents;
  paid: Cents;
  balance: Cents;
  down: Cents;
  payments: Payment[];
}

type OpenStage = Exclude<PrintStage, 'done' | 'cancelled'>;
const COLUMNS: { stage: OpenStage; hint: string }[] = [
  { stage: 'quote', hint: 'Files, proof, and the down payment' },
  { stage: 'making', hint: 'Approved and paid down' },
  { stage: 'ready', hint: 'Waiting for pickup or the courier' },
];
/** Short names for the order type tags on a card. */
const TYPE_TAG: Record<OrderType, string> = { stickers: 'Stickers', pins: 'Button pins', art: 'Art prints', print: 'Printing' };

const digits = (s: string) => s.replace(/\D+/g, '');

/**
 * Production: sticker printing, button pins, art prints and general printing (business cards, menu
 * boards…) for customers outside a booth event, from quote to pickup or courier. Three tabs: the orders,
 * the products and their rates, and the price list to send.
 */
export default function ProductionPage() {
  return (
    <div className="page wide">
      <Routes>
        <Route index element={<OrdersTab />} />
        <Route path="products" element={<ProductsTab />} />
        <Route path="prices" element={<PriceListTab />} />
        <Route path="*" element={<Navigate to="/production" replace />} />
      </Routes>
    </div>
  );
}

function OrdersTab() {
  const app = useApp();
  const jobs = useJobs();
  const moneyById = useJobMoney();
  const allPayments = usePayments();
  const members = useMembers();
  const rows = useSettingRows();
  const rates = settingValue(rows, 'printRates');
  const shop = shopFrom(settingValue(rows, 'printShop'));
  const business = settingValue(rows, 'business');
  const payMethods = settingValue(rows, 'payMethods');
  const [editing, setEditing] = useState<Order | 'new' | null>(null);
  const [paying, setPaying] = useState<PaymentPreset | null>(null);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<OrderType | 'all'>('all');
  // Phones show one stage at a time.
  const [phoneStage, setPhoneStage] = useState<OpenStage>('quote');
  const [params, setParams] = useSearchParams();
  // Deep links: /production?new=1, /production?order=<job id> (from the job's Money tab).
  const wanted = params.get('order');
  useEffect(() => {
    if (params.get('new')) {
      setEditing('new');
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const memberName = useMemo(() => new Map((members ?? []).map((m) => [m.id, m.name])), [members]);
  const orders = useMemo<Order[]>(() => {
    if (!jobs || !moneyById || !allPayments) return [];
    const byJob = new Map<string, Payment[]>();
    for (const p of allPayments) if (p.jobId) byJob.set(p.jobId, [...(byJob.get(p.jobId) ?? []), p]);
    return jobs.flatMap((job) => {
      const money = moneyById.get(job.id);
      if (!money?.print) return [];
      const payments = byJob.get(job.id) ?? [];
      const paid = sum(payments.map((p) => p.amount));
      const t = printTotals(money.print, money.discountAmount);
      return [{ job, money, print: money.print, stage: printStage(job.status, money.print), total: money.total, paid, balance: Math.max(0, money.total - paid), down: t.down, payments }];
    });
  }, [jobs, moneyById, allPayments]);

  useEffect(() => {
    if (!wanted || !orders.length) return;
    const o = orders.find((x) => x.job.id === wanted);
    if (o) setEditing(o);
    setParams({}, { replace: true });
  }, [wanted, orders, setParams]);

  if (!jobs || !moneyById || !allPayments || !members) return <Loading />;
  const q = query.trim().toLowerCase();
  const matches = (o: Order) =>
    (type === 'all' || orderTypes(o.print.lines).includes(type)) &&
    (!q ||
      o.job.number.toLowerCase().includes(q) ||
      o.job.clientName.toLowerCase().includes(q) ||
      o.print.designNo.toLowerCase().includes(q) ||
      o.print.lines.some((l) => l.label.toLowerCase().includes(q)) ||
      (digits(q).length >= 3 && digits(o.print.contact).includes(digits(q))));
  const shown = orders.filter(matches);
  const open = shown.filter((o) => o.stage !== 'done' && o.stage !== 'cancelled');
  const closed = shown.filter((o) => o.stage === 'done' || o.stage === 'cancelled').slice(0, 60);
  const allOpen = orders.filter((o) => o.stage !== 'done' && o.stage !== 'cancelled');
  const month = todayISO().slice(0, 7);
  const doneThisMonth = orders.filter((o) => o.stage === 'done' && (o.print.doneAt ? new Date(o.print.doneAt).toISOString().slice(0, 7) : '') === month);
  const typesInUse = (['stickers', 'pins', 'art', 'print'] as const).filter((t) => orders.some((o) => orderTypes(o.print.lines).includes(t)));

  const act = async (label: string, run: () => Promise<unknown>) => {
    try {
      await run();
      app.toast(label, { tone: 'good' });
    } catch (e) {
      app.toast(e instanceof Error ? e.message : 'Couldn’t do that', { tone: 'bad' });
    }
  };
  const pay = (o: Order) =>
    setPaying({
      jobId: o.job.id,
      clientId: o.job.clientId,
      amount: o.paid < o.down ? o.down - o.paid : o.balance,
      kind: o.paid === 0 ? (o.down >= o.total ? 'full' : 'down') : 'final',
    });
  const startMaking = async (o: Order) => {
    if (o.paid < o.down && !(await app.confirm({ title: `Make ${o.job.number} without the down payment?`, message: `The rate sheet says we make it once the ${o.print.downPct}% down payment (${peso(o.down)}) is in.`, confirmLabel: 'Make it anyway' }))) return;
    await act(`${o.job.number} is being made`, () => setPrintStage(o.job.id, 'making'));
  };
  const handOver = async (o: Order) => {
    if (o.balance > 0) {
      app.toast(`Record the balance first: ${peso(o.balance)}.`);
      pay(o);
      return;
    }
    await act(`${o.job.number} ${o.print.delivery.method === 'courier' ? 'shipped' : 'picked up'}`, () => setPrintStage(o.job.id, 'done'));
  };
  const cancel = async (o: Order) => {
    const ok = await app.confirm({
      title: `Cancel ${o.job.number}?`,
      message: o.paid ? `${peso(o.paid)} has been paid on it. The payments stay on the job; refund the customer yourself if you need to.` : 'It moves to Done and cancelled, and its job is marked Cancelled.',
      confirmLabel: 'Cancel the order',
      tone: 'danger',
    });
    if (ok) await act(`${o.job.number} cancelled`, () => setPrintStage(o.job.id, 'cancelled'));
  };
  const pdf = async (o: Order) => {
    const { buildPrintQuotePdf } = await import('../../reports/studioDocs');
    const { deliverPdf } = await import('../../reports/pdf');
    await deliverPdf(
      await buildPrintQuotePdf(o.print, o.money.discountAmount, { business, payMethods, rates, shop, number: o.job.number, clientName: o.job.clientName, date: o.job.startDate || todayISO(), dueDate: o.job.dueDate, paid: o.paid }),
      `${o.job.number} - ${safeFileName(o.job.clientName || 'customer')} - ${printKind(o.print.lines).toLowerCase()}.pdf`,
    );
  };

  return (
    <>
      <PageHeader
        title="Production"
        subtitle={`Sticker printing, button pins, art prints and general printing for customers outside a booth event: quote and proof, ${rates.downPct}% down, make it, then pickup or courier. Each order is a job, so payments, the printer's and illustrator's shares and payouts all stay in Studio.`}
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            <Plus size={18} /> New order
          </Button>
        }
      />
      {orders.length ? (
        <div className="grid-4 production-stats">
          <Stat label="Open orders" value={allOpen.length} hint={`${allOpen.filter((o) => o.stage === 'making').length} being made`} />
          <Stat label="To collect" value={peso(sum(allOpen.map((o) => o.balance)))} hint="Balances on open orders" />
          <Stat label="Ready" value={allOpen.filter((o) => o.stage === 'ready').length} hint="For pickup or the courier" />
          <Stat label="Done this month" value={doneThisMonth.length} hint={peso(sum(doneThisMonth.map((o) => o.total)))} />
        </div>
      ) : null}
      <div className="print-tools">
        <div className="print-find">
          <SearchInput value={query} onChange={setQuery} placeholder="Find an order: number, name, design no. or phone" ariaLabel="Find an order" />
        </div>
        {typesInUse.length > 1 ? (
          <Segmented
            label="Show"
            value={type}
            onChange={setType}
            options={[{ value: 'all' as const, label: 'All' }, ...typesInUse.map((t) => ({ value: t, label: ORDER_TYPE_LABEL[t] }))]}
          />
        ) : null}
      </div>

      {orders.length === 0 ? (
        <EmptyState icon={<Printer size={44} />} title="No production orders yet">
          When someone messages for stickers, button pins, art prints, business cards, a menu board or a QR standee, price it here from the price lists and send them the quote.
        </EmptyState>
      ) : (
        <>
          <div className="show-phone print-stage-pick">
            <Segmented
              label="Stage"
              full
              value={phoneStage}
              onChange={setPhoneStage}
              options={COLUMNS.map((c) => ({ value: c.stage, label: `${PRINT_STAGE_LABEL[c.stage]} · ${open.filter((o) => o.stage === c.stage).length}` }))}
            />
          </div>
          <div className="print-board">
            {COLUMNS.map((col) => {
              const list = open.filter((o) => o.stage === col.stage);
              return (
                <section key={col.stage} className="print-col" data-off={col.stage !== phoneStage ? '' : undefined} aria-label={PRINT_STAGE_LABEL[col.stage]}>
                  <div className="print-col-head">
                    <b>{PRINT_STAGE_LABEL[col.stage]}</b>
                    <Badge>{list.length}</Badge>
                  </div>
                  <p className="muted tiny">{col.hint}</p>
                  {list.length === 0 ? <p className="muted small print-col-empty">Nothing here.</p> : null}
                  {list.map((o) => (
                    <PrintCard
                      key={o.job.id}
                      order={o}
                      printer={o.print.printerId ? memberName.get(o.print.printerId) : undefined}
                      onEdit={() => setEditing(o)}
                      onPdf={() => void pdf(o)}
                      onCancel={() => void cancel(o)}
                      onPay={() => pay(o)}
                      onProof={() => void act('Proof marked as sent', () => markProofSent(o.job.id))}
                      onApprove={() => void act('Approved', async () => app.toast(`Ready by ${fmtIsoDate(await approvePrint(o.job.id))}`))}
                      onMake={() => void startMaking(o)}
                      onReady={() => void act(`${o.job.number} is ready`, () => setPrintStage(o.job.id, 'ready'))}
                      onHandOver={() => void handOver(o)}
                    />
                  ))}
                </section>
              );
            })}
          </div>
        </>
      )}

      {closed.length ? (
        <details className="card">
          <summary className="strong">Done and cancelled ({closed.length})</summary>
          <div className="list" style={{ marginTop: 8 }}>
            {closed.map((o) => (
              <div key={o.job.id} className="list-item print-closed">
                <b className="mono">{o.job.number}</b>
                <span className="main-text grow">
                  <b>{o.job.clientName}</b>
                  <span className="muted small"> · {o.print.lines.map((l) => l.label).join(', ')}</span>
                </span>
                <Badge tone={o.stage === 'done' ? 'good' : undefined}>{o.stage === 'done' ? (o.print.delivery.method === 'courier' ? 'Shipped' : 'Picked up') : 'Cancelled'}</Badge>
                {o.print.doneAt ? <span className="muted tiny nowrap">{fmtDateTime(o.print.doneAt)}</span> : null}
                <span className="row print-closed-actions">
                  <IconButton label={`Quote slip for ${o.job.number}`} size="sm" plain onClick={() => void pdf(o)}>
                    <FileDown size={15} />
                  </IconButton>
                  <IconButton label={`Edit ${o.job.number}`} size="sm" plain onClick={() => setEditing(o)}>
                    <Pencil size={15} />
                  </IconButton>
                  <IconButton label={`Reopen ${o.job.number}`} size="sm" plain onClick={() => void act(`${o.job.number} reopened`, () => setPrintStage(o.job.id, o.stage === 'done' ? 'ready' : 'quote'))}>
                    <RotateCcw size={15} />
                  </IconButton>
                </span>
              </div>
            ))}
          </div>
        </details>
      ) : null}
      <p className="muted small">Orders taken at events stay in JoshWorks POS → Services and come in through Money → Booth events.</p>

      {editing ? <PrintOrderDialog order={editing} rates={rates} shop={shop} onClose={() => setEditing(null)} /> : null}
      <PaymentDialog open={!!paying} preset={paying ?? undefined} onClose={() => setPaying(null)} />
    </>
  );
}

function PrintCard(p: {
  order: Order;
  printer?: string;
  onEdit: () => void;
  onPdf: () => void;
  onCancel: () => void;
  onPay: () => void;
  onProof: () => void;
  onApprove: () => void;
  onMake: () => void;
  onReady: () => void;
  onHandOver: () => void;
}) {
  const { job, print, stage } = p.order;
  const late = !!job.dueDate && stage !== 'ready' && job.dueDate < todayISO();
  return (
    <article className="print-card" aria-label={`${printKind(print.lines)} ${job.number}`}>
      <div className="row between top">
        <div>
          <div className="print-no">{job.number}</div>
          <div className="strong">{job.clientName}</div>
        </div>
        <div className="row" style={{ gap: 2 }}>
          <IconButton label={`Quote slip for ${job.number}`} size="sm" plain onClick={p.onPdf}>
            <FileDown size={15} />
          </IconButton>
          <IconButton label={`Edit ${job.number}`} size="sm" plain onClick={p.onEdit}>
            <Pencil size={15} />
          </IconButton>
          <Link className="icon-btn sm plain" to={`/jobs?job=${job.id}`} aria-label={`Open job ${job.number}`} title="Open the job">
            <Briefcase size={15} />
          </Link>
          <IconButton label={`Cancel ${job.number}`} size="sm" plain onClick={p.onCancel}>
            <Ban size={15} />
          </IconButton>
        </div>
      </div>
      <ul className="print-lines">
        {print.lines.map((l, i) => (
          <li key={i}>
            {l.qty} × {l.label}
          </li>
        ))}
      </ul>
      <div className="row wrap" style={{ gap: 6 }}>
        {orderTypes(print.lines).map((t) => (
          <Badge key={t} tone="teal">
            {TYPE_TAG[t]}
          </Badge>
        ))}
        {stage === 'quote' ? <Badge tone={print.approvedAt ? 'good' : print.proofAt ? 'teal' : undefined}>{print.approvedAt ? 'Approved' : print.proofAt ? 'Proof sent' : 'Quote'}</Badge> : null}
        {job.dueDate ? <Badge tone={late ? 'warn' : undefined}>Ready by {fmtIsoDate(job.dueDate)}</Badge> : null}
        {print.delivery.method === 'courier' ? <Badge>Courier{print.delivery.courier ? `: ${print.delivery.courier}` : ''}</Badge> : null}
        {p.printer ? <Badge>{p.printer}</Badge> : null}
        {print.designNo ? <Badge>{print.designNo}</Badge> : null}
        {p.order.money.couponCode ? <Badge tone="yellow">Coupon {p.order.money.couponCode}</Badge> : null}
      </div>
      <div className="row between small">
        <span className="muted">
          {peso(p.order.total)}
          {p.order.paid ? ` · ${peso(p.order.paid)} paid` : ' · no payment yet'}
        </span>
        <b className={p.order.balance ? '' : 'good'}>{p.order.balance ? `${peso(p.order.balance)} due` : 'Paid'}</b>
      </div>
      {stage === 'quote' && p.order.paid < p.order.down ? <p className="muted tiny">Down payment to start: {peso(p.order.down)}</p> : null}
      <div className="print-actions">
        {stage === 'quote' ? (
          <>
            {!print.proofAt ? (
              <Button size="sm" onClick={p.onProof}>
                Proof sent
              </Button>
            ) : null}
            {!print.approvedAt ? (
              <Button size="sm" onClick={p.onApprove}>
                Approved
              </Button>
            ) : null}
            {p.order.balance ? (
              <Button size="sm" onClick={p.onPay}>
                Payment
              </Button>
            ) : null}
            <Button size="sm" variant="primary" onClick={p.onMake}>
              Start making
            </Button>
          </>
        ) : stage === 'making' ? (
          <>
            {p.order.balance ? (
              <Button size="sm" onClick={p.onPay}>
                Payment
              </Button>
            ) : null}
            <Button size="sm" variant="primary" onClick={p.onReady}>
              Ready
            </Button>
          </>
        ) : (
          <>
            {p.order.balance ? (
              <Button size="sm" onClick={p.onPay}>
                Payment
              </Button>
            ) : null}
            <Button size="sm" variant="primary" onClick={p.onHandOver}>
              {print.delivery.method === 'courier' ? 'Shipped' : 'Picked up'}
            </Button>
          </>
        )}
      </div>
    </article>
  );
}

function PrintOrderDialog({ order, rates, shop, onClose }: { order: Order | 'new'; rates: PrintRates; shop: PrintShop; onClose: () => void }) {
  const app = useApp();
  const members = useMembers();
  const clients = useClients();
  const isNew = order === 'new';
  const o = isNew ? null : order;
  const [clientId, setClientId] = useState<string | null>(o?.job.clientId ?? null);
  const [clientName, setClientName] = useState(o?.job.clientName ?? '');
  const [contact, setContact] = useState(o?.print.contact ?? '');
  // The volume discount isn't a line anyone adds: it's worked out from the sheets each time the lines change.
  const [lines, setLinesRaw] = useState<PrintLine[]>((o?.print.lines ?? []).filter((l) => l.kind !== 'discount'));
  const [touched, setTouched] = useState(isNew);
  const setLines = (next: PrintLine[]) => {
    setLinesRaw(next);
    setTouched(true);
  };
  const [delivery, setDelivery] = useState<PrintDelivery>(o?.print.delivery ?? blankDelivery());
  const [printerId, setPrinterId] = useState(o?.print.printerId ?? '');
  const [printerPct, setPrinterPct] = useState<number | null>(o?.print.printerPct ?? rates.printerPct);
  const [illustratorId, setIllustratorId] = useState(o?.print.illustratorId ?? '');
  const [illustratorPct, setIllustratorPct] = useState<number | null>(o?.print.illustratorPct ?? rates.illustration.artistPct);
  const [designNo, setDesignNo] = useState(o?.print.designNo ?? '');
  const [files, setFiles] = useState(o?.print.files ?? '');
  const [notes, setNotes] = useState(o?.print.notes ?? '');
  const [coupon, setCoupon] = useState<{ code: string; couponId: string; discount: Cents } | null>(
    o?.money.couponCode && o.money.couponId ? { code: o.money.couponCode, couponId: o.money.couponId, discount: o.money.discountAmount } : null,
  );
  const [couponTyped, setCouponTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const closed = !!o && (o.stage === 'done' || o.stage === 'cancelled');
  // A saved order keeps the prices it was quoted with until its lines change; then pins of one size
  // across designs reach their band together, and the sheet discount is worked out again.
  const priced = touched ? withVolume(rates, withBands(shop, lines)) : (o?.print.lines ?? []);
  const draft = { lines: priced, delivery, printerPct: printerPct ?? 0, illustratorPct: illustratorPct ?? 0, downPct: o?.print.downPct ?? rates.downPct };
  const subtotal = sum(priced.map(lineTotal));
  // A coupon is worth no more than the work it comes off.
  const t = printTotals(draft, Math.min(coupon?.discount ?? 0, subtotal));
  const warnings = printWarnings({ lines: priced }, rates, shop);
  const lead = leadDaysFor(lines, rates, shop);
  const hasArt = lines.some((l) => l.kind === 'illustration') || !!illustratorId;
  const client = clientId ? (clients ?? []).find((c) => c.id === clientId) : null;
  const active = (members ?? []).filter((m) => m.active === 1);

  const applyCoupon = async () => {
    const r = await checkCouponForJob(couponTyped, subtotal, o?.job.id ?? 'new');
    if (!r.ok) return app.toast(r.reason, { tone: 'bad' });
    setCoupon({ code: r.code, couponId: r.couponId, discount: r.discount });
    setCouponTyped('');
    app.toast(`${r.code}: ${peso(r.discount)} off`, { tone: 'good' });
  };

  const save = async () => {
    setError('');
    setBusy(true);
    try {
      // The price may have changed since the coupon went on: check it again (when the POS is on this device).
      let c = coupon;
      if (c) {
        const r = await checkCouponForJob(c.code, subtotal, o?.job.id ?? 'new');
        if (r.ok) c = { ...c, discount: r.discount };
        else if (!r.offline) throw new Error(`Coupon ${c.code}: ${r.reason}`);
      }
      const res = await savePrintOrder(o?.job.id ?? null, {
        clientId,
        clientName: client?.name ?? clientName,
        contact: contact || client?.phone || client?.email || '',
        lines: priced,
        delivery,
        printerId: printerId || null,
        printerPct: printerPct ?? rates.printerPct,
        illustratorId: illustratorId || null,
        illustratorPct: illustratorPct ?? rates.illustration.artistPct,
        designNo,
        files,
        notes,
        coupon: c ? { ...c, discount: Math.min(c.discount, subtotal) } : null,
      });
      app.toast(res.created ? `Order ${res.number} saved as a ${printKind(lines)} job` : 'Saved', { tone: 'good' });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save it');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={isNew ? 'New order' : `Edit ${o!.job.number}`}
      size="wide"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={busy}>
            {isNew ? 'Save the order' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="stack tight">
        <span className="label strong small">Customer</span>
        {client ? (
          <div className="row">
            <UserRound size={18} />
            <b className="grow">{client.name}</b>
            <IconButton label="Choose a different customer" size="sm" onClick={() => setClientId(null)}>
              <X size={16} />
            </IconButton>
          </div>
        ) : (
          <div className="form-grid">
            <Field label="Name" htmlFor="pr-name">
              <TextInput id="pr-name" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Who it’s for" />
            </Field>
            <Field label="Saved client" htmlFor="pr-client" hint="Or a new client is added with the name.">
              <Select id="pr-client" value="" onChange={(e) => setClientId(e.target.value || null)}>
                <option value="">Pick a saved client…</option>
                {(clients ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <Field label="Mobile, email or @handle" htmlFor="pr-contact">
          <TextInput id="pr-contact" value={contact} onChange={(e) => setContact(e.target.value)} placeholder={client ? client.phone || client.email || '' : ''} />
        </Field>
      </div>

      <div className="stack tight">
        <span className="label strong small">What to make</span>
        {priced.length ? (
          <div className="list card flush">
            {priced.map((l, i) => (
              <div key={i} className={`list-item${l.kind === 'discount' ? ' print-discount' : ''}`}>
                <span className="main-text grow">
                  <b>{l.label}</b>
                  {l.kind === 'discount' ? null : (
                    <span className="muted small">
                      {' '}
                      · {l.qty} × {peso(l.unitPrice, { decimals: 2 })}
                      {l.a4 ? ` · ${l.a4} A4 sheet${l.a4 === 1 ? '' : 's'}` : ''}
                    </span>
                  )}
                </span>
                <b>{peso(lineTotal(l))}</b>
                {!closed && l.kind !== 'discount' ? (
                  <IconButton label={`Remove ${l.label}`} size="sm" onClick={() => setLines(lines.filter((_, k) => k !== i))}>
                    <Trash2 size={15} />
                  </IconButton>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="muted small">Nothing yet. Add stickers, button pins, art prints or general printing (business cards, menu boards, QR standees…) below.</p>
        )}
        {closed ? (
          <p className="muted small">A closed order keeps what was made and its price; the rest can still be fixed.</p>
        ) : (
          <>
            <PrintLineBuilder rates={rates} shop={shop} existing={lines} onAdd={(l) => setLines([...lines, l])} />
            {lines.length ? <p className="muted tiny">Ready in {lead.min}–{lead.max} working days after the proof is approved.</p> : null}
            {warnings.length ? (
              <Callout tone="warn">
                {warnings.map((w) => (
                  <div key={w}>{w}</div>
                ))}
              </Callout>
            ) : null}
          </>
        )}
      </div>

      {!closed ? (
        <div className="stack tight">
          <span className="label strong small">Delivery</span>
          <Segmented
            label="Delivery"
            value={delivery.method}
            onChange={(method) => setDelivery({ ...delivery, method })}
            options={[
              { value: 'pickup', label: 'Pick up in Iloilo City' },
              { value: 'courier', label: 'Courier' },
            ]}
          />
          {delivery.method === 'courier' ? (
            <div className="form-grid">
              <Field label="Courier" htmlFor="pr-courier">
                <TextInput id="pr-courier" value={delivery.courier} onChange={(e) => setDelivery({ ...delivery, courier: e.target.value })} placeholder="J&T, LBC, Lalamove…" />
              </Field>
              <Field label="Delivery fee" htmlFor="pr-fee" hint="Added to the order; the studio pays the courier (an expense on the job).">
                <MoneyInput id="pr-fee" value={delivery.fee} onChange={(c) => setDelivery({ ...delivery, fee: c ?? 0 })} />
              </Field>
              <Field label="Address" htmlFor="pr-address" className="span-2">
                <TextArea id="pr-address" rows={2} value={delivery.address} onChange={(e) => setDelivery({ ...delivery, address: e.target.value })} />
              </Field>
              <Field label="Tracking no." htmlFor="pr-tracking">
                <TextInput id="pr-tracking" value={delivery.tracking} onChange={(e) => setDelivery({ ...delivery, tracking: e.target.value })} />
              </Field>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="form-grid">
        <Field label="Who prints it" htmlFor="pr-printer" hint="Their share goes to their earnings, paid out from Money → Payouts as the customer pays.">
          <Select id="pr-printer" value={printerId} onChange={(e) => setPrinterId(e.target.value)}>
            <option value="">Not set yet</option>
            {active.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Printer’s share" htmlFor="pr-pct" hint={`Of the print work${t.discount ? ' after the coupon' : ''}, not the illustration or the delivery fee: ${peso(t.printerShare)}.`}>
          <NumberInput id="pr-pct" min={0} value={printerPct} onChange={setPrinterPct} suffix="%" />
        </Field>
        {hasArt ? (
          <>
            <Field label="Who draws it" htmlFor="pr-artist" hint="Their share of the illustration goes to their earnings.">
              <Select id="pr-artist" value={illustratorId} onChange={(e) => setIllustratorId(e.target.value)}>
                <option value="">Not set yet</option>
                {active.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Illustrator’s share" htmlFor="pr-art-pct" hint={`Of the illustration${t.discount ? ' after its part of the coupon' : ''}: ${peso(t.illustratorShare)}.`}>
              <NumberInput id="pr-art-pct" min={0} value={illustratorPct} onChange={setIllustratorPct} suffix="%" />
            </Field>
          </>
        ) : null}
        <Field label="Design no." htmlFor="pr-design" hint="For custom stickers: the number on the design file in Drive, e.g. CS01.">
          <TextInput id="pr-design" value={designNo} onChange={(e) => setDesignNo(e.target.value.toUpperCase())} placeholder="CS01" maxLength={12} />
        </Field>
        <Field label="Files" htmlFor="pr-files" hint="Drive or Messenger link to the designs. It goes on the job for whoever prints it.">
          <TextInput id="pr-files" value={files} onChange={(e) => setFiles(e.target.value)} placeholder="https://drive.google.com/…" />
        </Field>
        <Field label="Notes" htmlFor="pr-notes" className="span-2">
          <TextArea id="pr-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {!closed ? (
          coupon ? (
            <div className="row wrap span-2">
              <Badge tone="yellow">Coupon {coupon.code}</Badge>
              <span className="muted small grow">{peso(Math.min(coupon.discount, subtotal))} off the work, a JoshWorks POS service coupon. Everyone&rsquo;s share is worked out on the price after it.</span>
              <Button size="sm" variant="ghost" onClick={() => setCoupon(null)}>
                Remove
              </Button>
            </div>
          ) : (
            <Field label="Service coupon" htmlFor="pr-coupon" hint="A code from a JoshWorks event, checked against JoshWorks POS on this device." className="span-2">
              <div className="row">
                <TextInput id="pr-coupon" className="grow" value={couponTyped} onChange={(e) => setCouponTyped(e.target.value)} placeholder="e.g. KI26-7F3QX" />
                <Button onClick={() => void applyCoupon()} disabled={!couponTyped.trim() || !lines.length}>
                  Apply
                </Button>
              </div>
            </Field>
          )
        ) : null}
      </div>

      <div className="waterfall card">
        <div className="wf-row">
          <span>The order</span>
          <span className="v">{peso(t.subtotal)}</span>
        </div>
        {t.discount ? (
          <div className="wf-row">
            <span>Coupon {coupon?.code}</span>
            <span className="v">−{peso(t.discount)}</span>
          </div>
        ) : null}
        {t.delivery ? (
          <div className="wf-row">
            <span>Delivery</span>
            <span className="v">{peso(t.delivery)}</span>
          </div>
        ) : null}
        <div className="wf-row total">
          <span>Total</span>
          <span className="v">{peso(t.total)}</span>
        </div>
        {!closed ? (
          <div className="wf-row">
            <span>
              {draft.downPct}% down payment to start{t.a4 ? ` · ${t.a4} A4 sheet${t.a4 === 1 ? '' : 's'} to print` : ''}
            </span>
            <span className="v">{peso(t.down)}</span>
          </div>
        ) : null}
        <div className="wf-row sub">
          <span>Studio keeps, before materials</span>
          <span className="v">{peso(t.total - (printerId ? t.printerShare : 0) - (illustratorId ? t.illustratorShare : 0) - t.delivery)}</span>
        </div>
      </div>
      {error ? <Callout tone="bad">{error}</Callout> : null}
    </Dialog>
  );
}
