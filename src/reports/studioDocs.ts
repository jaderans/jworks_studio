import type { Content, TableCell } from 'pdfmake/interfaces';
import { frame, kpis, nodePages, table, td, th, waterfall, INK, LINE, MUTED, TEAL } from './pdf';
import { docTotals, proposalTotals } from '../domain/pricing';
import { invoiceTotals, type MonthRow } from '../domain/money';
import { AUTHORITY_STATEMENT, BINDING, CLIENT_ACK, DESIGNER_ACK, OUR_GOAL, WHAT_WE_DO } from '../domain/contractTemplates';
import { UNIT_LABEL } from '../domain/packages';
import { fillTemplate } from '../domain/contract';
import { contractAudience, deliverablesOf, isRushLine } from '../domain/contractPlan';
import { answerFor, parseQuestionnaire } from '../domain/questionnaire';
import { blocksOf } from '../domain/contractBlocks';
import { agreementText, agreementTitle, signedOnlineNote, terminationText } from '../domain/agreements';
import {
  ART_KEY, DEFAULT_PRINT_RATES, DEFAULT_PRINT_SHOP, PINS_KEY, PRINT_QUOTE_DAYS, bandsOf, discountedSheet, fromPrice, isStickerLine, leadDaysFor, lineTotal, optionsFor, perSheet, printKind, printTotals, tiersOf, volumeTiers,
} from '../domain/print';
import { peso } from '../lib/money';
import { addDays, fmtDateTime, fmtIsoDate, fmtMonth, isoDate } from '../lib/time';
import type {
  Agreement, BusinessSettings, Contract, ContractBlock, ContractBlockKind, ContractSection, ContractTemplate, Earning, Invoice, Member, MoneySettings, Package, Payment, Payout, PayoutAccount, PrintJob, PrintRates, PrintShop, Proposal, ProposalItem, RateSettings, StudioPayMethod,
} from '../db/types';

/**
 * The studio's documents on the JoshWorks letterhead (Legal size, brand-kit
 * frame): invoices, receipts, quotes and contracts, plus payout statements and
 * the income report. Every client document ends with where to pay.
 */

const HEAD = '#D3EEF2';
const HEAD_STRONG = '#B7E2E9';

// headlineLevel marks headings so a page never ends on one (see letterheadDoc).
const sectionTitle = (text: string): Content => ({ text: text.toUpperCase(), style: 'section', headlineLevel: 1 });
/** Invoice amounts read "PHP 3,500", like the studio's own invoice. */
const php = (n: number) => `PHP ${peso(n).replace('₱', '')}`;

/** A tick box drawn with lines (fonts don't all have ☐ ☑). */
function box(checked: boolean, label: string): Content {
  return {
    columns: [
      {
        width: 11,
        canvas: [
          { type: 'rect', x: 0, y: 1.5, w: 8.5, h: 8.5, lineWidth: 0.8, lineColor: INK, r: 1.5 },
          ...(checked
            ? [
                { type: 'line', x1: 1.8, y1: 6, x2: 3.8, y2: 8, lineWidth: 1.4, lineColor: TEAL },
                { type: 'line', x1: 3.8, y1: 8, x2: 7.2, y2: 3, lineWidth: 1.4, lineColor: TEAL },
              ]
            : []),
        ],
      },
      { text: label, bold: checked, fontSize: 8.5 },
    ],
    columnGap: 4,
  } as Content;
}

const gridLayout = {
  hLineWidth: () => 0.7,
  vLineWidth: () => 0.7,
  hLineColor: () => '#9FB4B7',
  vLineColor: () => '#9FB4B7',
  paddingLeft: () => 6,
  paddingRight: () => 6,
  paddingTop: () => 4,
  paddingBottom: () => 4,
};

/**
 * Where clients pay: only the QR codes added in Settings, each with its method's
 * name. Account names and numbers are never printed (documents get forwarded).
 */
export function paymentDetails(methods: StudioPayMethod[], fallback = ''): Content[] {
  const on = methods.filter((m) => m.on && m.qrImage);
  if (!on.length) return fallback ? [sectionTitle('Payment details'), { text: fallback }] : [];
  const cells: TableCell[] = on.map((m) => ({
    stack: [
      { image: m.qrImage, fit: [110, 110], alignment: 'center', margin: [0, 0, 0, 4] },
      { text: `Scan to pay · ${m.label}`, bold: true, alignment: 'center', color: TEAL },
    ],
    margin: [0, 4, 0, 4],
  })) as TableCell[];
  const rows: TableCell[][] = [];
  for (let i = 0; i < cells.length; i += 3) {
    const row = cells.slice(i, i + 3);
    while (row.length < 3) row.push({ text: '' });
    rows.push(row);
  }
  return [sectionTitle('Payment details'), { table: { widths: ['*', '*', '*'], body: rows, dontBreakRows: true }, layout: 'noBorders', margin: [0, 0, 0, 6] } as Content];
}

const studioLines = (b: BusinessSettings) =>
  [b.name ? `${b.name} — Graphic Design Studio` : '', b.address?.toUpperCase(), b.email, b.website || (b.handles?.facebook ? `facebook.com/${b.handles.facebook.replace(/^@/, '')}` : '')].filter(Boolean) as string[];

// ----- invoice -----

export interface InvoiceCtx {
  business: BusinessSettings;
  payMethods: StudioPayMethod[];
  jobPayments: Payment[];
  today: string;
}

/** The JoshWorks invoice, laid out like the studio's own Word invoice. */
export async function buildInvoicePdf(inv: Invoice, ctx: InvoiceCtx) {
  const t = invoiceTotals(inv, ctx.jobPayments, ctx.today);
  const status = inv.status === 'void' ? 'void' : t.state;
  const b = ctx.business;
  const from = studioLines(b);
  const billRows: [string, string][] = [
    ['Client / Organization:', inv.billTo.name],
    ['Contact Person:', inv.billTo.contact],
    ['Address:', inv.billTo.address],
    ['Email / Phone:', inv.billTo.emailPhone],
  ];
  const items = inv.items.length ? inv.items : [];
  const minRows = Math.max(items.length, 6);
  const content: Content[] = [
    { text: 'JOSHWORKS INVOICE', style: 'docTitle' },
    {
      table: {
        dontBreakRows: true,
        widths: ['*', '*', '*', 170],
        body: [
          [th('Invoice no.'), th('Invoice date'), th('Due date'), th('Payment status')].map((c) => ({ ...(c as object), fillColor: '#FFFFFF', color: INK })) as TableCell[],
          [
            { text: inv.number, bold: true },
            { text: fmtIsoDate(inv.issueDate) },
            { text: inv.dueDate ? fmtIsoDate(inv.dueDate) : '—' },
            {
              columns: [box(status === 'paid', 'PAID'), box(status === 'unpaid', 'UNPAID'), box(status === 'partial', 'PARTIAL')],
              columnGap: 4,
            },
          ] as TableCell[],
        ],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 10],
    } as Content,
    {
      table: {
        dontBreakRows: true,
        widths: ['*', 90, '*'],
        body: [
          [{ text: 'FROM', bold: true, fillColor: HEAD_STRONG, fontSize: 8 }, { text: 'BILL TO', bold: true, fillColor: HEAD_STRONG, fontSize: 8, colSpan: 2 }, {}],
          ...billRows.map(([label, value], i) => [{ text: from[i] ?? '', fontSize: 8.5 }, { text: label, fontSize: 8, color: MUTED }, { text: value || '', fontSize: 8.5, bold: i === 0 }]),
        ] as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 12],
    } as Content,
    sectionTitle('Items & Services'),
    {
      table: {
        dontBreakRows: true,
        headerRows: 1,
        widths: [26, '*', 40, 90],
        body: [
          [th('No.'), th('Design details / description'), th('Qty', true), th('Amount', true)].map((c) => ({ ...(c as object), fillColor: HEAD })) as TableCell[],
          ...Array.from({ length: minRows }, (_, i) => {
            const it = items[i];
            return [
              { text: String(i + 1), color: MUTED },
              { text: it ? `${it.addOn ? 'Add-on: ' : ''}${it.label}` : '' },
              { text: it ? String(it.qty) : '', alignment: 'right' },
              { text: it ? php(it.amount) : '', alignment: 'right' },
            ];
          }),
        ] as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 10],
    } as Content,
    {
      columns: [
        { width: '*', text: '' },
        {
          width: 260,
          table: {
            dontBreakRows: true,
            widths: ['*', 110],
            body: [
              ['Subtotal', php(t.subtotal)],
              ['Add-ons (+)', `(+) ${php(t.addOns)}`],
              [inv.discountLabel ? `Discount (−) · ${inv.discountLabel}` : 'Discount (−)', `(−) ${php(t.discount)}`],
              ['TOTAL', php(t.total)],
              ['Less: Payments Received', php(t.paid)],
              ['BALANCE DUE', php(t.balance)],
            ].map(([a, v], i) => {
              const strong = i === 3 || i === 5;
              return [
                { text: a, bold: strong, fillColor: strong ? HEAD_STRONG : undefined, fontSize: 9 },
                { text: v, bold: strong, alignment: 'right', fillColor: strong ? HEAD_STRONG : undefined, fontSize: 9 },
              ];
            }) as TableCell[][],
          },
          layout: gridLayout,
        },
      ],
      margin: [0, 0, 0, 8],
    } as Content,
    ...paymentDetails(ctx.payMethods, b.paymentDetails),
  ];
  const notes = inv.notes.split('\n').map((n) => n.trim()).filter(Boolean);
  if (notes.length) content.push(sectionTitle('Notes & Terms'), { ul: notes, fontSize: 8.5, italics: true, color: INK } as Content);
  return frame({ title: `Invoice ${inv.number}`, business: b.name, footerNote: inv.number, letterhead: { frame: 'general', cover: true } }, content);
}

// ----- acknowledgment receipt -----

export async function buildReceiptPdf(p: Payment, ctx: { business: BusinessSettings; payer: string; forWhat: string; balanceAfter: number | null; payMethods: StudioPayMethod[] }) {
  const content: Content[] = [
    { text: 'ACKNOWLEDGMENT RECEIPT', style: 'docTitle' },
    {
      table: {
        dontBreakRows: true,
        widths: ['*', '*'],
        body: [
          [th('Receipt no.'), th('Date received')],
          [{ text: p.receiptNo || '—', bold: true }, { text: fmtIsoDate(p.date) }],
        ] as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 14],
    } as Content,
    { text: [{ text: 'Received from ' }, { text: ctx.payer || '________________________', bold: true }, { text: ' the amount of' }], margin: [0, 0, 0, 6] },
    { text: peso(p.amount, { decimals: 2 }), font: 'ManropeX', fontSize: 26, color: TEAL, margin: [0, 0, 0, 6] },
    { text: [{ text: 'For: ' }, { text: ctx.forWhat || '________________________', bold: true }], margin: [0, 0, 0, 12] },
    {
      table: {
        dontBreakRows: true,
        widths: [130, '*'],
        body: [
          ['Payment', { down: 'Down payment', final: 'Final payment', partial: 'Partial payment', full: 'Full payment' }[p.kind]],
          ['Paid by', p.method],
          ['Reference no.', p.reference || '—'],
          ...(ctx.balanceAfter !== null ? [['Balance after this payment', ctx.balanceAfter > 0 ? peso(ctx.balanceAfter) : 'Fully paid']] : []),
        ].map(([a, v]) => [{ text: a, color: MUTED, fontSize: 8.5 }, { text: v, bold: true }]) as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 14],
    } as Content,
    { text: 'Thank you! Please keep this for your records.', margin: [0, 0, 0, 30] },
    {
      columns: [
        { width: '*', text: '' },
        {
          width: 220,
          stack: [
            { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 0.7, lineColor: MUTED }] },
            { text: `Received by, for ${ctx.business.name}`, style: 'muted', margin: [0, 3, 0, 0] },
          ],
        },
      ],
    } as Content,
    { text: 'This is an acknowledgment receipt for the studio’s records. It is not a BIR official receipt or invoice.', style: 'muted', margin: [0, 24, 0, 0] },
  ];
  return frame({ title: `Receipt ${p.receiptNo}`, business: ctx.business.name, footerNote: p.receiptNo, letterhead: { frame: 'general', cover: true } }, content);
}

// ----- quote -----

export async function buildQuotePdf(
  p: Proposal,
  ctx: { business: BusinessSettings; rates: RateSettings; packages: Package[]; payMethods: StudioPayMethod[]; money: MoneySettings; printRates?: PrintRates; printShop?: PrintShop },
) {
  const t = proposalTotals(p, ctx.rates);
  const printing = p.items.some((i) => i.printing);
  const pr = ctx.printRates ?? DEFAULT_PRINT_RATES;
  const ps = ctx.printShop ?? DEFAULT_PRINT_SHOP;
  const lead = { min: Math.min(pr.leadDays.min, ps.leadDays.min), max: Math.max(pr.leadDays.max, ps.leadDays.max) };
  const pkgById = new Map(ctx.packages.map((x) => [x.id, x]));
  const included = p.items.map((i) => (i.packageId ? pkgById.get(i.packageId) : undefined)).filter((x): x is Package => !!x && x.includes.length > 0);
  const monthly = p.items.some((i) => i.unit === 'month');
  const ordered = [...p.items.filter((i) => i.unit !== 'percent'), ...p.items.filter((i) => i.unit === 'percent')];
  const content: Content[] = [
    { text: 'QUOTATION', style: 'docTitle' },
    {
      table: {
        dontBreakRows: true,
        widths: ['*', 110, 110],
        body: [
          [th('Prepared for'), th('Quote no.'), th('Date · valid until')],
          [{ text: p.clientName || '—', bold: true }, { text: p.number, bold: true }, { text: `${fmtIsoDate(p.date)} · ${fmtIsoDate(p.validUntil)}` }],
        ] as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 12],
    } as Content,
  ];
  if (p.intro.trim()) content.push({ text: p.intro.trim(), margin: [0, 0, 0, 10], lineHeight: 1.35 });
  content.push(
    sectionTitle('Items'),
    table(
      ['*', 'auto', 'auto', 'auto'],
      [th('Item'), th('Qty', true), th('Price', true), th('Amount', true)],
      t.lines.map((l, idx) => {
        const item = ordered[idx];
        const priceText = item?.unit === 'percent' ? `+${(item.unitPrice / 100).toFixed(0)}%` : `${peso(l.unitPrice)} ${item ? UNIT_LABEL[item.unit] : ''}`.trim();
        return [td(l.monthly ? `${l.label} (${l.months} months)` : l.label), td(l.qty, true), td(priceText, true), td(peso(l.amount), true)];
      }),
    ),
    waterfall([
      ...(monthly ? [{ label: 'Monthly fee', value: `${peso(t.perMonth)} a month`, kind: 'sub' as const }] : []),
      { label: 'Subtotal', value: peso(t.gross) },
      ...(t.discount ? [{ label: p.discountLabel || 'Discount', value: `−${peso(t.discount)}`, kind: 'sub' as const }] : []),
      ...(p.vat ? [{ label: `VAT ${ctx.rates.vatPct}%`, value: peso(t.vat), kind: 'sub' as const }] : []),
      { label: 'Total', value: peso(t.invoice), kind: 'final' },
      { label: `${ctx.money.downPct}% down payment to start`, value: peso(Math.round((t.invoice * ctx.money.downPct) / 100)), kind: 'sub' as const },
    ]),
  );
  for (const pkg of included) content.push({ text: `${pkg.name}: what’s included`, style: 'h3' }, { ul: [...pkg.includes, ...(pkg.revisions ? [`Revisions: ${pkg.revisions}`] : []), ...(pkg.turnaround ? [`Turnaround: ${pkg.turnaround}`] : [])], fontSize: 8.5 } as Content);
  content.push(
    sectionTitle('Terms'),
    {
      ul: [
        `Full payment or a ${ctx.money.downPct}% down payment before work starts; the balance is due before the final files are released.`,
        `This quote is valid until ${fmtIsoDate(p.validUntil)}. A contract follows once you accept.`,
        'Extra revision rounds are +15% of the package; rush (3–5 days) is +25%; editable source files are +20%.',
        printing
          ? `Printing is included as listed. It starts once the design and the proof are approved, and is ready in ${lead.min}–${lead.max} working days after that; pick up in Iloilo City or by courier (the fee is added). Prints can look slightly different from your screen.`
          : 'Printing and physical production are quoted separately.',
      ],
      fontSize: 8.5,
    } as Content,
  );
  if (p.notes.trim()) content.push(sectionTitle('Notes'), { text: p.notes.trim(), fontSize: 8.5 });
  content.push(...paymentDetails(ctx.payMethods, ctx.business.paymentDetails));
  return frame({ title: `Quote ${p.number}`, business: ctx.business.name, footerNote: p.number, letterhead: { frame: 'general', cover: true } }, content);
}

// ----- contract from a template -----

export interface ContractCtx {
  business: BusinessSettings;
  packages: Package[];
  payMethods: StudioPayMethod[];
  payments: Payment[];
  /** Business or student prices (the editor works it out from the contract, template and client). */
  audience?: 'business' | 'student';
  /** The job's COM number, for the header. */
  jobNumber?: string;
}

const LINE_W = 470;
const answerLine = (): Content => ({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: LINE_W, y2: 0, lineWidth: 0.6, lineColor: '#9FB4B7' }], margin: [14, 2, 0, 6] });

/** The questionnaire as the studio prints it: numbered questions with lines to write on, tick-box grids, answers already given filled in. */
function questionnaireBlock(title: string, lines: readonly string[], answers: Contract['brief']): Content[] {
  const out: Content[] = [{ text: (title || 'Project questionnaire').toUpperCase(), font: 'Sora', fontSize: 12, alignment: 'center', margin: [0, 0, 0, 6], pageBreak: 'before' }];
  for (const it of parseQuestionnaire(lines)) {
    if (it.kind === 'intro') out.push({ text: it.text, fontSize: 9, margin: [0, 0, 0, 8] });
    else if (it.kind === 'section') out.push({ text: it.title, bold: true, fontSize: 9.5, margin: [0, 8, 0, 4], headlineLevel: 1 } as Content);
    else {
      const a = answerFor(answers, it.q);
      out.push({ text: `${it.n}.  ${it.q}`, fontSize: 8.8, margin: [0, 4, 0, 2] });
      if (it.kind === 'open') {
        if (a?.a.trim()) out.push({ text: a.a.trim(), fontSize: 9, color: TEAL, margin: [14, 2, 0, 0] });
        else out.push({ text: ' ', fontSize: 9, margin: [0, 6, 0, 0] });
        out.push(answerLine());
        continue;
      }
      // Options in their written order: plain ones fill rows, an "Other:"-style option gets a row of its own with a line.
      const rows: TableCell[][] = [];
      let row: TableCell[] = [];
      const flush = () => {
        if (!row.length) return;
        while (row.length < it.cols) row.push({ text: '' });
        rows.push(row);
        row = [];
      };
      for (const o of it.options) {
        const on = !!a?.picks?.includes(o.label);
        if (!o.fill) {
          row.push(box(on, o.label) as TableCell);
          if (row.length === it.cols) flush();
          continue;
        }
        flush();
        rows.push([
          {
            colSpan: it.cols,
            columns: [
              { width: 'auto', ...(box(on, o.label) as object) },
              on && a?.a.trim() ? { text: a.a.trim(), color: TEAL, fontSize: 8.5, margin: [6, 1, 0, 0] } : { canvas: [{ type: 'line', x1: 6, y1: 10, x2: 260, y2: 10, lineWidth: 0.6, lineColor: '#9FB4B7' }] },
            ],
          } as TableCell,
          ...Array.from({ length: it.cols - 1 }, () => ({}) as TableCell),
        ]);
      }
      flush();
      out.push({ table: { widths: Array.from({ length: it.cols }, () => '*'), body: rows, dontBreakRows: true }, layout: { ...gridLayout, paddingTop: () => 3, paddingBottom: () => 3 }, margin: [14, 2, 0, 6] } as Content);
    }
  }
  return out;
}

/** Terms and conditions as one block, so a layout pass can check it sits on a single page. */
function termsBlock(sections: ContractSection[], fields: Record<string, string>, size: number, twoCols: boolean): Content[] {
  const on = sections.filter((s) => s.on);
  const gap = size >= 8.5 ? 5 : size >= 8 ? 4 : 3;
  const part = (list: ContractSection[], from: number): Content[] =>
    list.map((s, i) => ({
      stack: [
        { text: `${from + i + 1}. ${s.title}`, bold: true, fontSize: size + 0.6, margin: [0, i || from ? gap : 0, 0, 1] },
        { ul: fillTemplate(s.body, fields).split('\n').filter(Boolean), fontSize: size, lineHeight: 1.12 },
      ],
    }));
  const half = Math.ceil(on.length / 2);
  const body: Content = twoCols
    ? { columns: [{ stack: part(on.slice(0, half), 0) }, { stack: part(on.slice(half), half) }], columnGap: 16 }
    : { stack: part(on, 0) };
  return [
    { text: 'TERMS AND CONDITIONS', style: 'section', pageBreak: 'before', margin: [0, 0, 0, 6] },
    { ...(body as object), id: 'terms' } as Content,
  ];
}

/** "Your own text" in a built contract: a heading, paragraphs, and lines starting "- " as bullets. */
function textBlock(b: ContractBlock, fields: Record<string, string>): Content[] {
  const out: Content[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) out.push({ ul: bullets, fontSize: 9, lineHeight: 1.15, margin: [0, 0, 0, 4] } as Content);
    bullets = [];
  };
  for (const raw of fillTemplate(b.body ?? '', fields).split('\n')) {
    const line = raw.trim();
    if (!line) flush();
    else if (/^[-•*]\s+/.test(line)) bullets.push(line.replace(/^[-•*]\s+/, ''));
    else {
      flush();
      out.push({ text: line, fontSize: 9, margin: [0, 0, 0, 4] });
    }
  }
  flush();
  const title = b.title?.trim();
  return title ? [sectionTitle(title), ...out] : out;
}

const startPage = (node: Content): Content => ({ ...(typeof node === 'object' && !Array.isArray(node) ? node : { stack: [node] }), pageBreak: 'before' }) as Content;

/** A v1.0 contract, filled in: the studio's own contract layout (or the blocks built for it), on the matching letterhead. */
export async function buildTemplateContractPdf(c: Contract, tpl: ContractTemplate, ctx: ContractCtx) {
  const f = c.fields;
  const items = c.items ?? [];
  const totals = docTotals(items, c.discountAmount ?? 0);
  const down = Math.round((totals.net * (c.downPct ?? 50)) / 100);
  const chosen = new Set(items.map((i) => i.packageId).filter(Boolean));
  const audience = ctx.audience ?? contractAudience(f.rates, tpl.audience, 'business');
  const blank = (v?: string) => (v && v.trim() ? v.trim() : '______________________');
  const mainCats = tpl.categories.filter((x) => x !== 'Add-ons' && x !== 'Ownership');
  // In the template's section order, then the price list's own order.
  const inOrder = (a: Package, b: Package) => tpl.categories.indexOf(a.category ?? '') - tpl.categories.indexOf(b.category ?? '') || a.sort - b.sort || a.name.localeCompare(b.name);
  const pkgs = ctx.packages.filter((p) => p.active === 1 && p.kind !== 'addon' && mainCats.includes(p.category ?? '')).sort(inOrder);
  const addOns = ctx.packages.filter((p) => p.active === 1 && p.kind === 'addon' && tpl.categories.includes(p.category ?? '')).sort(inOrder);
  // The contract's own lines win over the price list: an edited name or price prints as edited.
  const lineOf = (id: string) => items.find((i) => i.packageId === id);
  const linePrice = (l: ProposalItem) => (l.unit === 'percent' ? `+${l.unitPrice / 100}% of package price` : `${peso(l.unitPrice)} ${UNIT_LABEL[l.unit]}`.trim());
  const rushLine = items.find(isRushLine);
  const priceOf = (p: Package) => (p.unit === 'percent' ? `+${p.price / 100}% of package price` : `${peso(audience === 'student' && p.studentPrice ? p.studentPrice : p.price)} ${UNIT_LABEL[p.unit]}`.trim());
  const made = f.date || new Date(c.createdAt).toISOString().slice(0, 10);
  const dateText = (iso?: string) => (iso ? fmtIsoDate(iso) : '');
  const label = (text: string) => ({ text, bold: true, fontSize: 8.5 });

  const header: Content[] = [
    { text: 'JOSHWORKS', font: 'Sora', fontSize: 22, color: INK, alignment: 'center' },
    { text: c.title || tpl.name, font: 'Sora', fontSize: 14, color: TEAL, alignment: 'center' },
    { text: tpl.tagline, style: 'muted', alignment: 'center', margin: [0, 0, 0, 8] },
    {
      table: {
        dontBreakRows: true,
        widths: ['*', '*', '*', '*'],
        body: [
          [th('Contract no.'), th('Job no.'), th('Date made'), th('Prices valid until')],
          [{ text: c.number, bold: true }, { text: ctx.jobNumber || '—' }, { text: fmtIsoDate(made) }, { text: f.validUntil ? fmtIsoDate(f.validUntil) : '—' }],
          [{ ...(th('Prepared for') as object), fillColor: '#FFFFFF' }, { text: f['client.name'] || '', bold: true, colSpan: 3 }, {}, {}],
        ] as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 10],
    } as Content,
  ];

  const welcome = (): Content[] => [
    sectionTitle('Welcome to JoshWorks'),
    ...(tpl.welcome.trim() ? [{ text: tpl.welcome, fontSize: 9, margin: [0, 0, 0, 4] } as Content] : []),
    { text: [{ text: 'What We Do: ', bold: true }, WHAT_WE_DO], fontSize: 9, margin: [0, 0, 0, 4] },
    { text: [{ text: 'Our Goal: ', bold: true }, OUR_GOAL], fontSize: 9, margin: [0, 0, 0, 4] },
    ...(tpl.covers.trim() ? [{ text: [{ text: 'This Agreement Covers: ', bold: true }, tpl.covers], fontSize: 9, margin: [0, 0, 0, 4] } as Content] : []),
    ...(f.scope?.trim() ? [{ text: [{ text: 'This Project: ', bold: true }, f.scope.trim()], fontSize: 9, margin: [0, 0, 0, 4] } as Content] : []),
  ];
  const process = (): Content[] =>
    tpl.phases.length
      ? [
          sectionTitle('Our process — project phases'),
          {
      table: {
        dontBreakRows: true,
        widths: [46, '*'],
        body: tpl.phases.map((ph, i) => [
          { text: `PHASE\n${i + 1}`, bold: true, alignment: 'center', color: '#FFFFFF', fillColor: TEAL, fontSize: 8 },
          { stack: [{ text: ph.title, bold: true }, { text: ph.text, fontSize: 8.5 }] },
        ]) as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 4],
    } as Content,
          ...(tpl.phasesNote ? [{ text: tpl.phasesNote, style: 'muted' } as Content] : []),
        ]
      : [];
  const client = (): Content[] => [
    sectionTitle('Client information'),
    {
      table: {
        dontBreakRows: true,
        widths: [118, '*', 70, 110],
        body: [
          [label('Client Name / Organization:'), { text: f['client.name'] || '', fontSize: 9 }, label('Date:'), { text: dateText(made) }],
          [label('Contact Person:'), { text: f['client.contact'] || '', colSpan: 3 }, {}, {}],
          [label('Email:'), { text: f['client.email'] || '' }, label('Phone Number:'), { text: f['client.phone'] || '' }],
          [label('Address:'), { text: f['client.address'] || '', colSpan: 3 }, {}, {}],
          [label('Website / Social Media:'), { text: f['client.web'] || '', colSpan: 3 }, {}, {}],
          ...(audience === 'business' ? [[label('TIN:'), { text: f['client.tin'] || '', colSpan: 3 }, {}, {}]] : []),
        ] as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 6],
    } as Content,
  ];

  const pricing = (): Content[] => {
  const content: Content[] = [];
  // One grid per section; a heading for each when the contract offers more than one.
  const groups = mainCats.map((cat) => ({ cat, list: pkgs.filter((p) => p.category === cat) })).filter((g) => g.list.length);
  if (groups.length) content.push(sectionTitle(groups.length === 1 ? `${groups[0].cat} package selection` : 'Package selection'), { text: 'Selected package marked below.', style: 'muted', margin: [0, 0, 0, 4] });
  for (const g of groups) {
    if (groups.length > 1) content.push({ text: g.cat, bold: true, color: TEAL, fontSize: 10, margin: [0, 4, 0, 3], headlineLevel: 1 } as Content);
    const cells: TableCell[] = g.list.map((p) => {
      const on = chosen.has(p.id);
      const line = lineOf(p.id);
      return {
        stack: [
          { columns: [{ ...(box(on, '') as object), width: 12 } as Content, { text: line?.label.trim() || p.name, bold: true, color: on ? TEAL : INK, width: '*' }], columnGap: 2 },
          { text: line ? linePrice(line) : priceOf(p), bold: true, margin: [0, 2, 0, 2] },
          ...(p.includes.length ? [{ ul: p.includes, fontSize: 8 }] : []),
          ...(p.revisions || p.turnaround ? [{ text: [p.revisions ? `Revisions: ${p.revisions}` : '', p.turnaround ? `Turnaround: ${p.turnaround}` : ''].filter(Boolean).join('  |  '), fontSize: 7.5, color: MUTED, margin: [0, 2, 0, 0] }] : []),
        ],
        fillColor: on ? '#EAF7F8' : undefined,
      } as TableCell;
    });
    const rows: TableCell[][] = [];
    for (let i = 0; i < cells.length; i += 2) rows.push([cells[i], cells[i + 1] ?? { text: '' }]);
    content.push({ table: { widths: ['*', '*'], body: rows, dontBreakRows: true }, layout: gridLayout, margin: [0, 0, 0, 6] } as Content);
  }

  const otherLines = items.filter((i) => !i.packageId || !pkgs.some((p) => p.id === i.packageId));
  if (addOns.length) {
    content.push(sectionTitle('Optional add-ons'));
    const qtyOf = (id: string) => items.filter((i) => i.packageId === id).reduce((a, i) => a + i.qty, 0);
    content.push({
      table: {
        dontBreakRows: true,
        widths: ['*', 130],
        body: addOns.map((a) => {
          const line = lineOf(a.id);
          return [box(!!line, `${line?.label.trim() || a.name}${qtyOf(a.id) > 1 ? ` × ${qtyOf(a.id)}` : ''}`), { text: line ? linePrice(line) : priceOf(a), fontSize: 8.5 }];
        }) as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 6],
    } as Content);
  }
  if (otherLines.filter((i) => !addOns.some((a) => a.id === i.packageId)).length) {
    content.push(sectionTitle('Items for this project'));
    content.push(
      table(
        ['*', 'auto', 'auto'],
        [th('Item'), th('Qty', true), th('Amount', true)],
        totals.lines.filter((l) => otherLines.some((o) => o.label === l.label)).map((l) => [td(l.label), td(l.qty, true), td(peso(l.amount), true)]),
      ),
    );
  }
  content.push({
    table: {
      dontBreakRows: true,
      widths: ['*', 160],
      body: [
        ...(totals.discount ? [[{ text: 'Discount', fontSize: 9 }, { text: `−${peso(totals.discount)}`, alignment: 'right' }]] : []),
        [{ text: 'TOTAL PROJECT COST', bold: true, fillColor: HEAD_STRONG }, { text: peso(totals.net), bold: true, alignment: 'right', fillColor: HEAD_STRONG }],
      ] as TableCell[][],
    },
    layout: gridLayout,
    margin: [0, 6, 0, 6],
  } as Content);
  return content;
  };

  // What the client receives and by when.
  const deliverables = deliverablesOf(items, ctx.packages);
  const milestones = (c.milestones ?? []).filter((m) => m.title.trim());
  const schedule = (): Content[] => {
  const content: Content[] = [];
  if (deliverables.length || milestones.length) {
    content.push(sectionTitle('Deliverables & milestones'));
    if (deliverables.length) content.push({ text: 'You will receive:', bold: true, fontSize: 8.5, margin: [0, 0, 0, 2] }, { ul: deliverables, fontSize: 8.5, margin: [0, 0, 0, 6] } as Content);
    if (milestones.length)
      content.push({
        table: {
          dontBreakRows: true,
          headerRows: 1,
          widths: ['*', 92, '*'],
          body: [
            [th('Milestone'), th('Target date'), th('What you receive')],
            ...milestones.map((m) => [{ text: m.title, bold: true, fontSize: 8.5 }, { text: m.date ? fmtIsoDate(m.date) : '', fontSize: 8.5 }, { text: m.what, fontSize: 8.5 }]),
          ] as TableCell[][],
        },
        layout: gridLayout,
        margin: [0, 0, 0, 4],
      } as Content);
    content.push({ text: `Dates assume the ${down > 0 ? 'down payment' : 'purchase order'} and complete materials arrive on the start date, and replies within the agreed time.`, style: 'muted' });
  }
  return content;
  };

  // In the classic order, agreement, schedule and signatures share one page after the terms; where to pay (with the QR codes) follows.
  const tight = { ...gridLayout, paddingTop: () => 3, paddingBottom: () => 3 };
  const agreement = (): Content[] => [
    { text: 'CLIENT AGREEMENT STATEMENT', style: 'section' },
    { text: [{ text: 'By signing below, I, ' }, { text: blank(f.signer || f['client.contact']), bold: true }, { text: ', acknowledge and agree to the following:' }], fontSize: 9, margin: [0, 0, 0, 4] },
    ...(tpl.agreement.length ? [{ ul: tpl.agreement.map((a) => ({ text: a, fontSize: 8.2 })), lineHeight: 1.12, margin: [0, 0, 0, 4] } as Content] : []),
    { text: AUTHORITY_STATEMENT, bold: true, fontSize: 8.2, margin: [0, 0, 0, 4] },
  ];
  const timeline = (): Content[] => [
    sectionTitle('Project timeline & payment schedule'),
    {
      table: {
        dontBreakRows: true,
        widths: [150, '*', 110, '*'],
        body: [
          [label('Project Start Date:'), { text: dateText(f.startDate) }, label('Expected Completion:'), { text: dateText(f.endDate) }],
          [
            label(`Rush Service (+${rushLine?.unit === 'percent' ? rushLine.unitPrice / 100 : 25}% of package)?`),
            { stack: [{ columns: [box(!!c.rush, 'Yes'), box(!c.rush, 'No')], columnGap: 8 }, ...(c.rush && rushLine ? [{ text: rushLine.label, fontSize: 7.5, color: MUTED, margin: [0, 2, 0, 0] }] : [])] },
            label('Payment Method:'),
            { text: f.paymentMethod || '' },
          ],
          down > 0
            ? [label('Initial Payment Due:'), { text: `${peso(down)} (upon signing)` }, label('Final Payment Due:'), { text: `${peso(totals.net - down)} (before file delivery)` }]
            : [label('Payment Due:'), { text: `${peso(totals.net)} (after delivery, inspection and acceptance)`, colSpan: 3 }, {}, {}],
          [
            label('Payment Received:'),
            {
              colSpan: 3,
              columns: [box(ctx.payments.some((p) => p.kind === 'down' || p.kind === 'full' || p.kind === 'partial'), 'Initial Payment'), box(ctx.payments.some((p) => p.kind === 'final' || p.kind === 'full'), 'Final Payment')],
              columnGap: 8,
            },
            {},
            {},
          ],
        ] as TableCell[][],
      },
      layout: tight,
      margin: [0, 0, 0, 4],
    } as Content,
  ];
  const communication = (): Content[] => [
    sectionTitle('Communication & delivery'),
    {
      table: {
        dontBreakRows: true,
        widths: [150, '*'],
        body: [
          [label('Official channel:'), { text: f.channel || '', fontSize: 9 }],
          [label('Reply time & working hours:'), { text: f.hours || '', fontSize: 9 }],
          [label('How files are delivered:'), { text: f.delivery || '', fontSize: 9 }],
        ] as TableCell[][],
      },
      layout: tight,
      margin: [0, 0, 0, 4],
    } as Content,
  ];
  const signatures = (): Content[] => [
    {
      unbreakable: true,
      stack: [
        sectionTitle('Signatures'),
        {
          columns: [
            signatureBlock('CLIENT ACKNOWLEDGMENT', CLIENT_ACK, 'Client', f.signer || '', c.clientSignature, c.signedOnline ? isoDate(c.signedOnline.at) : '', c.signedOnline ? `Signed online · ${fmtDateTime(c.signedOnline.at)}` : ''),
            signatureBlock('DESIGNER ACKNOWLEDGMENT', DESIGNER_ACK, 'Designer', f.designer || ctx.business.signatory || '', c.useSignature !== false ? ctx.business.signature : undefined, c.useSignature !== false && ctx.business.signature ? made : '', ''),
          ],
          columnGap: 24,
        },
        { text: BINDING, style: 'muted', margin: [0, 10, 0, 0] },
      ],
    } as Content,
  ];

  const parts: Record<Exclude<ContractBlockKind, 'terms' | 'text' | 'pagebreak'>, () => Content[]> = {
    welcome,
    process,
    client,
    packages: pricing,
    deliverables: schedule,
    questionnaire: () => (tpl.brief.length ? questionnaireBlock(tpl.briefTitle, tpl.brief, c.brief) : []),
    agreement,
    schedule: timeline,
    communication,
    signatures,
    payment: () => paymentDetails(ctx.payMethods, ctx.business.paymentDetails),
  };
  const blocks = blocksOf(tpl);
  const hasTerms = blocks.some((b) => b.kind === 'terms') && c.sections.some((s) => s.on);
  const doc = (size: number, twoCols: boolean) => {
    const content: Content[] = [...header];
    // The terms sit on a page of their own; a page break block starts the next part on a new page.
    let breakNext = false;
    for (const b of blocks) {
      // Package selection always starts on a page of its own.
      if (b.kind === 'packages') breakNext ||= content.length > header.length;
      if (b.kind === 'pagebreak') {
        breakNext = content.length > header.length;
        continue;
      }
      const part = b.kind === 'terms' ? (hasTerms ? termsBlock(c.sections, f, size, twoCols) : []) : b.kind === 'text' ? textBlock(b, f) : parts[b.kind]();
      if (!part.length) continue;
      content.push(...(breakNext ? [startPage(part[0]), ...part.slice(1)] : part));
      breakNext = b.kind === 'terms';
    }
    return frame({ title: `${c.title || tpl.name} ${c.number}`, business: ctx.business.name, footerNote: c.number, letterhead: { frame: c.frame ?? tpl.frame } }, content);
  };
  if (!hasTerms) return doc(8.5, false);
  // The terms always fit on one page: try the house size first, then tighter, then two columns.
  for (const [size, two] of [[8.5, false], [8, false], [7.5, false], [8, true], [7.5, true]] as [number, boolean][]) {
    const d = await doc(size, two);
    if ((await nodePages(d)).get('terms')?.length === 1) return d;
  }
  return doc(7.5, true);
}

/**
 * One side of the signature block: who, the acknowledgment, the signature (if
 * saved or signed online) on the line, the signer's name in print below it, and
 * the date. `person` is "Name, Title"; the title goes on its own line.
 */
function signatureBlock(title: string, ack: string, role: string, person: string, signature: string | undefined, date: string, note: string): Content {
  const cut = person.indexOf(',');
  const name = (cut > 0 ? person.slice(0, cut) : person).trim();
  const role2 = cut > 0 ? person.slice(cut + 1).trim() : '';
  return {
    stack: [
      { text: title, bold: true, fontSize: 8.5 },
      { text: ack, fontSize: 8, margin: [0, 2, 0, signature ? 2 : 30] },
      // The signature sits on the line, clear of the printed name below it.
      ...(signature ? [{ image: signature, fit: [160, 46], margin: [6, 0, 0, 0] } as Content] : []),
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 0.7, lineColor: MUTED }] },
      ...(name ? [{ text: name, bold: true, fontSize: 9.5, margin: [0, 4, 0, 0] } as Content] : []),
      ...(role2 ? [{ text: role2, fontSize: 8, color: MUTED } as Content] : []),
      { text: `${role} Name & Signature`, style: 'muted', fontSize: 7.5, margin: [0, name ? 1 : 3, 0, 0] },
      ...(note ? [{ text: note, style: 'muted', fontSize: 7, color: TEAL } as Content] : []),
      { text: date ? fmtIsoDate(date) : ' ', margin: [0, 8, 0, 0], fontSize: 9 },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 140, y2: 0, lineWidth: 0.7, lineColor: MUTED }] },
      { text: 'Date', style: 'muted', margin: [0, 2, 0, 0] },
    ],
  };
}

// ----- agreements (temporary designers, artists, partner organizations) -----

type AgreementBusiness = Pick<BusinessSettings, 'name' | 'address' | 'signatory' | 'signature'>;

/** A formal agreement: the parties, recitals, numbered clauses, Schedule A, and both signatures. */
export async function buildAgreementPdf(a: Agreement, business: AgreementBusiness) {
  const t = agreementText(a, business);
  const studioSig = a.useSignature !== false ? business.signature : undefined;
  const made = a.fields.date || isoDate(a.createdAt);
  const para = (text: string): Content => ({ text, fontSize: 9, alignment: 'justify', margin: [0, 0, 0, 5] });
  const content: Content[] = [
    { text: 'JOSHWORKS', font: 'Sora', fontSize: 22, color: INK, alignment: 'center' },
    { text: t.title, font: 'Sora', fontSize: 13, color: TEAL, alignment: 'center', margin: [0, 0, 0, 2] },
    { text: `No. ${a.number}`, style: 'muted', alignment: 'center', margin: [0, 0, 0, 10] },
    ...t.parties.map((p, i) => ({ text: p, fontSize: 9, margin: [i ? 14 : 0, 0, 0, 4] }) as Content),
    sectionTitle('Whereas'),
    { ol: t.recitals.map((r) => ({ text: r, fontSize: 9, alignment: 'justify' })), type: 'upper-alpha', margin: [0, 0, 0, 4] } as Content,
    { text: 'Now, therefore, the parties agree as follows:', fontSize: 9, italics: true, margin: [0, 2, 0, 4] },
  ];
  t.sections.forEach((s, i) => {
    content.push({ text: `${i + 1}. ${s.title}`, bold: true, fontSize: 9.5, color: INK, margin: [0, 6, 0, 3], headlineLevel: 1 } as Content);
    for (const p of s.paras) content.push(para(p));
    if (s.bullets?.length) content.push({ ul: s.bullets.map((b) => ({ text: b, fontSize: 8.5 })), margin: [8, 0, 0, 5] } as Content);
  });
  content.push(
    startPage(sectionTitle('Schedule A: the particulars')),
    {
      table: {
        dontBreakRows: true,
        widths: [110, '*'],
        body: t.schedule.map((r) => [{ text: r.label, bold: true, fontSize: 8.5, fillColor: HEAD }, { text: r.value, fontSize: 8.5 }]) as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 10],
    } as Content,
    ...(a.termination ? [{ text: `Ended early on ${fmtIsoDate(isoDate(a.termination.at))} under “Ending the Agreement”; its last day was ${fmtIsoDate(a.termination.endsOn)}.`, style: 'muted', margin: [0, 0, 0, 8] } as Content] : []),
    {
      unbreakable: true,
      stack: [
        sectionTitle('Signatures'),
        { text: `${t.closing} By signing, each party confirms it has read and agrees to this Agreement and its Schedule A.`, fontSize: 9, margin: [0, 0, 0, 10] },
        {
          columns: [
            signatureBlock(`FOR ${(business.name?.trim() || 'JoshWorks').toUpperCase()}`, 'The Studio', 'Studio', t.studioSigner, studioSig, studioSig ? made : '', ''),
            signatureBlock(t.partyLabel.toUpperCase(), a.kind === 'org' || a.kind === 'fund' ? `For ${a.fields['party.name'] || 'the Organization'}` : `The ${t.partyLabel}`, t.partyLabel, t.partySigner, a.signature, a.signedOnline ? isoDate(a.signedOnline.at) : '', signedOnlineNote(a)),
          ],
          columnGap: 24,
        },
        { text: 'Electronic signatures are as binding as handwritten ones under RA 8792. A signed electronic copy counts as an original.', style: 'muted', margin: [0, 10, 0, 0] },
      ],
    } as Content,
  );
  return frame({ title: `${agreementTitle(a)} ${a.number}`, business: business.name, footerNote: a.number, letterhead: { frame: 'general' } }, content);
}

/** The formal notice that ends an agreement early, quoting its clause. */
export async function buildTerminationNoticePdf(a: Agreement, business: AgreementBusiness) {
  if (!a.termination) throw new Error(`${a.number} hasn’t been ended early.`);
  const t = terminationText(a, a.termination, business);
  const sig = a.useSignature !== false ? business.signature : undefined;
  const content: Content[] = [
    { text: 'JOSHWORKS', font: 'Sora', fontSize: 22, color: INK, alignment: 'center' },
    { text: t.title, font: 'Sora', fontSize: 13, color: TEAL, alignment: 'center', margin: [0, 0, 0, 2] },
    { text: `${agreementTitle(a)} no. ${a.number}`, style: 'muted', alignment: 'center', margin: [0, 0, 0, 14] },
    ...t.paras.map((p) => ({ text: p, fontSize: 9.5, alignment: 'justify', margin: [0, 0, 0, 8] }) as Content),
    { columns: [signatureBlock(`FOR ${(business.name?.trim() || 'JoshWorks').toUpperCase()}`, 'The Studio', 'Studio', business.signatory ?? '', sig, sig ? isoDate(a.termination.at) : '', ''), { text: '' }], columnGap: 24, margin: [0, 12, 0, 0] },
  ];
  return frame({ title: `Notice of termination ${a.number}`, business: business.name, footerNote: a.number, letterhead: { frame: 'general' } }, content);
}

// ----- payout statement (for a designer) -----

export async function buildPayoutStatementPdf(m: Member, ctx: { business: BusinessSettings; earnings: Earning[]; payouts: Payout[]; jobsById: Map<string, { number: string; title: string }>; account: PayoutAccount | null }) {
  const earned = ctx.earnings.reduce((a, e) => a + e.amount, 0);
  const paid = ctx.payouts.reduce((a, p) => a + p.amount, 0);
  const byJob = new Map<string, number>();
  for (const e of ctx.earnings) byJob.set(e.jobId, (byJob.get(e.jobId) ?? 0) + e.amount);
  const content: Content[] = [
    { text: 'PAYOUT STATEMENT', style: 'docTitle' },
    { text: [{ text: m.name, bold: true }, { text: m.roleLabel ? ` · ${m.roleLabel}` : '' }], alignment: 'center', margin: [0, 0, 0, 10] },
    kpis([
      { label: 'Earned', value: peso(earned) },
      { label: 'Paid out', value: peso(paid) },
      { label: 'Still owed', value: peso(Math.max(0, earned - paid)) },
    ], 3),
    sectionTitle('Earned per job'),
    table(['auto', '*', 'auto'], [th('Job'), th('Title'), th('Earned', true)], [...byJob.entries()].map(([id, amt]) => [td(ctx.jobsById.get(id)?.number ?? '—'), td(ctx.jobsById.get(id)?.title ?? ''), td(peso(amt), true)])),
    sectionTitle('Payouts'),
    table(['auto', '*', 'auto'], [th('Date'), th('Method · reference'), th('Amount', true)], ctx.payouts.map((p) => [td(fmtIsoDate(p.date)), td([p.method, p.reference].filter(Boolean).join(' · ')), td(peso(p.amount), true)])),
  ];
  if (ctx.account) {
    content.push(sectionTitle('Paid to'), { text: [ctx.account.method, ctx.account.accountName, ctx.account.accountNumber].filter(Boolean).join(' · ') });
  }
  return frame({ title: `Payout statement · ${m.name}`, business: ctx.business.name, letterhead: { frame: 'general', cover: true } }, content);
}

// ----- income report -----

export async function buildIncomeReportPdf(rows: MonthRow[], ctx: { business: BusinessSettings; members: Member[]; top: { name: string; total: number; jobs: number }[]; title: string }) {
  const sum = (k: keyof Pick<MonthRow, 'booked' | 'received' | 'net' | 'expenses' | 'pending'>) => rows.reduce((a, r) => a + r[k], 0);
  const people = ctx.members.filter((m) => rows.some((r) => r.byMember[m.id]));
  const content: Content[] = [
    { text: ctx.title, style: 'h1' },
    kpis([
      { label: 'Booked', value: peso(sum('booked')) },
      { label: 'Received', value: peso(sum('received')) },
      { label: 'Net after deduction', value: peso(sum('net')) },
      { label: 'Expenses', value: peso(sum('expenses')) },
    ]),
    { text: 'By month', style: 'h2' },
    table(
      ['auto', 'auto', 'auto', 'auto', 'auto', 'auto', 'auto'],
      [th('Month'), th('Booked', true), th('Received', true), th('Net', true), th('Pending', true), th('Expenses', true), th('Target', true)],
      rows.map((r) => [
        td(fmtMonth(r.month)),
        td(peso(r.booked), true),
        td(peso(r.received), true),
        td(peso(r.net), true),
        td(peso(r.pending), true),
        td(peso(r.expenses), true),
        td(r.target ? `${peso(r.target.low)}–${peso(r.target.high)}` : '—', true),
      ]),
    ),
    { text: 'Team earnings', style: 'h2' },
    table(
      ['*', 'auto'],
      [th('Person'), th('Earned', true)],
      people.map((m) => [td(m.name), td(peso(rows.reduce((a, r) => a + (r.byMember[m.id] ?? 0), 0)), true)]),
    ),
    { text: 'Top clients', style: 'h2' },
    table(['*', 'auto', 'auto'], [th('Client'), th('Jobs', true), th('Total', true)], ctx.top.map((t) => [td(t.name), td(t.jobs, true), td(peso(t.total), true)])),
    { text: 'Received = payments by the date they came in. Booked = job totals by start date. Net = received less the standard deduction.', style: 'muted', margin: [0, 10, 0, 0] },
  ];
  return frame({ title: ctx.title, business: ctx.business.name }, content);
}

export { LINE };

// ----- sticker printing quote slip -----

export interface PrintQuoteCtx {
  business: BusinessSettings;
  payMethods: StudioPayMethod[];
  rates: PrintRates;
  /** The general printing price list; the starting one when left out. */
  shop?: PrintShop;
  number: string;
  clientName: string;
  date: string;
  dueDate: string;
  paid: number;
}

/** One page for a printing order (stickers or general printing): what's being made, the down payment to start, and where to pay. */
export async function buildPrintQuotePdf(p: PrintJob, discountAmount: number, ctx: PrintQuoteCtx) {
  const t = printTotals(p, discountAmount);
  const balance = Math.max(0, t.total - ctx.paid);
  const kind = printKind(p.lines);
  const stickers = p.lines.some(isStickerLine);
  const lead = leadDaysFor(p.lines, ctx.rates, ctx.shop ?? DEFAULT_PRINT_SHOP);
  const content: Content[] = [
    { text: `${kind.toUpperCase()} QUOTE`, style: 'docTitle' },
    {
      table: {
        dontBreakRows: true,
        widths: ['*', 100, 130],
        body: [
          [th('Prepared for'), th('Order no.'), th(ctx.dueDate ? 'Date · ready by' : 'Date')],
          [
            { stack: [{ text: ctx.clientName || '—', bold: true }, ...(p.contact ? [{ text: p.contact, color: MUTED, fontSize: 8.5 }] : [])] },
            { text: ctx.number, bold: true },
            { text: ctx.dueDate ? `${fmtIsoDate(ctx.date)} · ${fmtIsoDate(ctx.dueDate)}` : fmtIsoDate(ctx.date) },
          ],
        ] as TableCell[][],
      },
      layout: gridLayout,
      margin: [0, 0, 0, 12],
    } as Content,
    sectionTitle('What we’ll make'),
    table(
      ['*', 'auto', 'auto', 'auto'],
      [th('Item'), th('Qty', true), th('Price', true), th('Amount', true)],
      p.lines.map((l) => (l.kind === 'discount' ? [td(l.label), td(''), td(''), td(peso(lineTotal(l)), true)] : [td(l.label), td(l.qty, true), td(peso(l.unitPrice, { decimals: 2 }), true), td(peso(lineTotal(l)), true)])),
    ),
    waterfall([
      { label: 'Subtotal', value: peso(t.subtotal) },
      ...(t.discount ? [{ label: 'Service coupon', value: `−${peso(t.discount)}`, kind: 'sub' as const }] : []),
      ...(t.delivery ? [{ label: `Delivery${p.delivery.courier ? ` (${p.delivery.courier})` : ''}`, value: peso(t.delivery), kind: 'sub' as const }] : []),
      { label: 'Total', value: peso(t.total), kind: 'final' },
      { label: `${p.downPct}% down payment to start`, value: peso(t.down), kind: 'sub' as const },
      ...(ctx.paid ? [{ label: 'Paid so far', value: peso(ctx.paid), kind: 'sub' as const }, { label: 'Balance', value: peso(balance), kind: 'total' as const }] : []),
    ]),
    sectionTitle('Good to know'),
    {
      ul: [
        t.a4 ? `${t.a4} A4 sheet${t.a4 === 1 ? '' : 's'} (8.27 × 11.69 in). Stickers are cut inside the cutter’s area (${ctx.rates.cutArea.w} × ${ctx.rates.cutArea.h} in), ${ctx.rates.cutArea.gapMm} mm apart; sticker counts are estimates, and custom shapes can fit more or fewer.` : '',
        `We start once the ${p.downPct}% down payment is in and you approve the proof. Ready in ${lead.min}–${lead.max} working days after that.`,
        `The prices on this quote hold for ${PRINT_QUOTE_DAYS} days, until ${fmtIsoDate(addDays(ctx.date, PRINT_QUOTE_DAYS))}.`,
        p.delivery.method === 'courier' ? `Shipped by ${p.delivery.courier || 'courier'} to ${p.delivery.address}, after the balance is paid.` : 'Pick up in Iloilo City; the balance is paid at pickup.',
        p.lines.some((l) => l.kind === 'sheets' || l.kind === 'peel') ? `Minimum order: ${ctx.rates.minSheets} A4 sheets${p.lines.some((l) => l.kind === 'pack') ? `; ${ctx.rates.minPacks} packs per packaging design` : ''}.` : '',
        stickers ? 'Prints can look slightly different from your screen, especially on holo, glitter and transparent stock.' : 'Colors on paper can look slightly different from your screen.',
        p.designNo ? `Design no. ${p.designNo}.` : '',
      ].filter(Boolean),
      fontSize: 8.5,
    } as Content,
  ];
  if (p.notes.trim()) content.push(sectionTitle('Notes'), { text: p.notes.trim(), fontSize: 8.5 });
  content.push(...paymentDetails(ctx.payMethods, ctx.business.paymentDetails));
  return frame({ title: `${kind} ${ctx.number}`, business: ctx.business.name, footerNote: ctx.number, letterhead: { frame: 'merch', cover: true } }, content);
}

// ----- printing price list -----

export interface PriceListCtx {
  business: BusinessSettings;
  payMethods: StudioPayMethod[];
  rates: PrintRates;
  shop: PrintShop;
  date: string;
  /** Who it's for, when it's sent to someone. */
  preparedFor?: string;
  stickers?: boolean;
  /** Button pins with their price bands; art prints by size and paper. Both default to on. */
  pins?: boolean;
  art?: boolean;
  /** Everything else on the general printing list. */
  general?: boolean;
}

/** The printing price list to send: sticker rates and general printing, how to order, and where to pay. */
export async function buildPrintPriceListPdf(ctx: PriceListCtx) {
  const r = ctx.rates;
  const withStickers = ctx.stickers !== false;
  const pins = ctx.pins !== false ? ctx.shop.products.find((p) => p.key === PINS_KEY && p.sizes.length) : undefined;
  const art = ctx.art !== false ? ctx.shop.products.find((p) => p.key === ART_KEY && p.sizes.length) : undefined;
  const general = ctx.general !== false ? ctx.shop.products.filter((p) => p.key !== PINS_KEY && p.key !== ART_KEY) : [];
  const kiss = r.cuts.find((c) => c.key === 'kiss');
  const studio = ctx.business.name || 'JoshWorks';
  const what = [withStickers ? 'sticker printing' : '', pins ? 'button pins' : '', art ? 'art prints' : '', general.length ? 'printing' : ''].filter(Boolean);
  const listed = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : (what[0] ?? 'printing');
  const content: Content[] = [
    { text: 'PRODUCTION PRICE LIST', style: 'docTitle' },
    {
      text: [
        ctx.preparedFor ? { text: `For ${ctx.preparedFor}. `, bold: true } : '',
        `${listed.charAt(0).toUpperCase()}${listed.slice(1)} from ${studio}, as of ${fmtIsoDate(ctx.date)}. Prices are in pesos. Send us your files or your idea, and we’ll reply with an exact quote and a proof.`,
      ],
      margin: [0, 0, 0, 10],
      lineHeight: 1.35,
    } as Content,
  ];
  if (withStickers) {
    content.push(
      sectionTitle('Sticker sheets'),
      { text: `Per A4 sheet (8.27 × 11.69 in), full color${kiss && !kiss.price ? ', kiss cut included' : ''}. Minimum ${r.minSheets} sheets.`, fontSize: 8.5, color: MUTED, margin: [0, 0, 0, 3] },
    );
    // The rate card's table: each material's sheet price at every discount tier.
    const tiers = volumeTiers(r);
    const band = (i: number) => (i < tiers.length - 1 ? `${tiers[i].sheets}–${tiers[i + 1].sheets - 1}` : `${tiers[i].sheets}+`);
    content.push(
      table(
        ['auto', '*', 'auto', ...tiers.map(() => 'auto')],
        [th('Material'), th(''), th(tiers.length ? `${Math.min(r.minSheets, tiers[0].sheets - 1)}–${tiers[0].sheets - 1} sheets` : 'Per sheet', true), ...tiers.map((t, i) => th(`${band(i)} (−${t.pct}%)`, true))],
        r.materials.map((m) => [td(m.group), td(m.name), td(peso(m.price), true), ...tiers.map((t) => td(peso(discountedSheet(m.price, t.pct)), true))]),
      ),
    );
    if (tiers.length)
      content.push({
        text: `Volume discount: every design’s sheets in one order count together, sticker sheets and peel-off sheets alike. It comes off the sheet price only; cuts, packaging and illustration stay full price.${tiers.length ? ` Over ${tiers[tiers.length - 1].sheets * 2} sheets? Ask us for a quote.` : ''}`,
        fontSize: 8.5,
        color: MUTED,
        margin: [0, 3, 0, 0],
      });
    const extras = r.cuts.filter((c) => c.price > 0);
    if (extras.length) content.push({ text: 'Cutting', style: 'h3' }, table(['*', 'auto'], [th('Cut'), th('Per sheet', true)], extras.map((c) => [td(c.name), td(`+${peso(c.price)}`, true)])));
    if (r.stickerSizes.length)
      content.push(
        { text: 'How many stickers fit on one A4', style: 'h3' },
        { text: `Inside the cutter’s area (${r.cutArea.w} × ${r.cutArea.h} in), ${r.cutArea.gapMm} mm apart. Custom shapes can fit more or fewer.`, fontSize: 8.5, color: MUTED, margin: [0, 0, 0, 3] },
        table(['*', 'auto'], [th('Sticker size'), th('Per A4', true)], r.stickerSizes.map((z) => [td(z.name), td(perSheet(r, z.w, z.h), true)])),
      );
    if (r.peelSizes.length) {
      const peel = r.cuts.find((c) => c.key === 'peel')?.price ?? 0;
      const base = r.materials[1] ?? r.materials[0];
      content.push(
        { text: 'Peel-off sheets', style: 'h3' },
        { text: `Small sheets cut from an A4, priced from the material per A4${peel ? ` plus ${peso(peel)} for the peel-off cut` : ''}. Shown on ${base ? `${base.group} ${base.name}` : 'standard stock'}.`, fontSize: 8.5, color: MUTED, margin: [0, 0, 0, 3] },
        table(['*', 'auto', 'auto'], [th('Size'), th('Per A4', true), th('Each', true)], r.peelSizes.map((z) => [td(z.name), td(z.perA4, true), td(base ? peso(Math.round((base.price + peel) / z.perA4), { decimals: 2 }) : '—', true)])),
      );
    }
    if (r.packs.length)
      content.push(
        { text: 'Packaging', style: 'h3' },
        { text: `Per pack. Minimum ${r.minPacks} packs per design.`, fontSize: 8.5, color: MUTED, margin: [0, 0, 0, 3] },
        table(['*', 'auto', 'auto', 'auto'], [th('Packaging'), th('Small', true), th('Medium', true), th('Large', true)], r.packs.map((x) => [td(x.name), td(peso(x.small), true), td(peso(x.medium), true), td(peso(x.large), true)])),
      );
    if (r.illustration.tiers.length) {
      const sets = [...new Set(r.illustration.tiers.flatMap((x) => x.sets.map((y) => y.designs)))].sort((a, b) => a - b);
      content.push(
        { text: 'Sticker illustration', style: 'h3' },
        table(
          ['*', 'auto', ...sets.map(() => 'auto')],
          [th('Style'), th('1 design', true), ...sets.map((n) => th(`Set of ${n}`, true))],
          r.illustration.tiers.map((x) => [
            { stack: [{ text: x.name, bold: true }, ...(x.note ? [{ text: x.note, fontSize: 7.5, color: MUTED }] : [])] } as TableCell,
            td(peso(x.price), true),
            ...sets.map((n) => td(x.sets.find((y) => y.designs === n) ? peso(x.sets.find((y) => y.designs === n)!.price) : '—', true)),
          ]),
        ),
      );
    }
    content.push({ text: `Stickers are ready in ${r.leadDays.min}–${r.leadDays.max} working days after you approve the proof.`, fontSize: 8.5, margin: [0, 4, 0, 0] });
  }
  const ready = (d: { min: number; max: number } | undefined) => ({ text: `Ready in ${(d ?? ctx.shop.leadDays).min}–${(d ?? ctx.shop.leadDays).max} working days after you approve the proof.`, fontSize: 8.5, margin: [0, 4, 0, 0] }) as Content;
  if (pins) {
    const head = bandsOf(pins, pins.sizes[0].key);
    content.push(
      sectionTitle('Button pins'),
      { text: pins.note, fontSize: 8.5, color: MUTED, margin: [0, 0, 0, 3] },
      table(
        ['*', ...head.map(() => 'auto')],
        [th('Size, per pin'), ...head.map((b) => th(`${b.label} pcs`, true))],
        pins.sizes.map((z) => [td(z.name), ...bandsOf(pins, z.key).map((b) => td(peso(b.price), true))]),
      ),
      ready(pins.leadDays),
    );
  }
  if (art) {
    const stocks = art.options.filter((o) => o.group === 'stock');
    const twice = art.options.find((o) => o.times);
    content.push(
      sectionTitle('Art prints'),
      { text: `${art.note}${twice ? ` ${twice.name}.` : ''}`, fontSize: 8.5, color: MUTED, margin: [0, 0, 0, 3] },
      table(
        ['*', 'auto', 'auto', ...stocks.map(() => 'auto')],
        [th('Size, per copy'), th('Minimum', true), th('Standard', true), ...stocks.map((o) => th(o.name.split(',')[0], true))],
        art.sizes.map((z) => {
          const opts = optionsFor(art, z.key);
          return [td(z.name), td(z.minQty ?? '—', true), td(peso(z.price), true), ...stocks.map((o) => { const x = opts.find((y) => y.key === o.key); return td(x ? peso(z.price + x.price) : '—', true); })];
        }),
      ),
      ready(art.leadDays),
    );
  }
  if (general.length) {
    content.push(sectionTitle('Printing'));
    for (const p of general) {
      const cols = p.options.filter((o) => !o.times && p.sizes.some((z) => typeof o.prices[z.key] === 'number'));
      const bands = tiersOf(p).length ? p.sizes.map((z) => bandsOf(p, z.key)) : [];
      const head = bands.find((b) => b.length > 1) ?? [];
      content.push(
        { text: [{ text: p.name, bold: true }, p.sizes.length ? { text: `  ·  from ${peso(fromPrice(p))}`, color: TEAL, bold: true } : ''], margin: [0, 6, 0, 1], headlineLevel: 1 } as Content,
        ...(p.note || p.minQty ? [{ text: `${p.note}${p.minQty && !p.note.includes(String(p.minQty)) ? ` Minimum ${p.minQty} per order.` : ''}`.trim(), fontSize: 8.5, color: MUTED, margin: [0, 0, 0, 3] } as Content] : []),
        table(
          ['*', ...(head.length ? head.map(() => 'auto') : ['auto']), ...cols.map(() => 'auto')],
          [th('Size'), ...(head.length ? head.map((b) => th(`Each (${b.label})`, true)) : [th('Price each', true)]), ...cols.map((o) => th(`+ ${o.name}`, true))],
          p.sizes.map((z, i) => [
            td(z.name),
            ...(head.length ? head.map((_, j) => td(bands[i]?.[j] ? peso(bands[i][j].price) : '—', true)) : [td(peso(z.price), true)]),
            ...cols.map((o) => td(typeof o.prices[z.key] === 'number' ? `+${peso(o.prices[z.key] as number)}` : '—', true)),
          ]),
        ),
      );
    }
    content.push(ready(undefined));
  }
  content.push(sectionTitle('How to order'), {
    ul: [
      'Message us your files (or your idea), the size and how many you need. We reply with a quote and a proof.',
      `We start once you approve the proof and the ${r.downPct}% down payment is in; the balance is paid at pickup or before we ship.`,
      'Pick up in Iloilo City, or we ship by courier (the courier fee is added).',
      'Need it designed? Ask us: layout and design are quoted separately.',
      `Prices can change without notice; a quote holds its prices for ${PRINT_QUOTE_DAYS} days.`,
    ],
    fontSize: 8.5,
  } as Content);
  content.push(...paymentDetails(ctx.payMethods, ctx.business.paymentDetails));
  return frame({ title: 'Production price list', business: ctx.business.name, footerNote: `Prices as of ${fmtIsoDate(ctx.date)}`, letterhead: { frame: 'merch', cover: true } }, content);
}
