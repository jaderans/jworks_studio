import { addDays, dayStart, fmtDateTime, fmtIsoDate, isoDate, todayISO } from '../lib/time';
import { parseMoney, peso } from '../lib/money';
import type { Agreement, AgreementKind, BusinessSettings, Engagement, Member, Termination } from '../db/types';

/**
 * Formal agreements with people who aren't clients: a temporary designer hired
 * for one project, an artist licensing designs for a campaign, a partner
 * organization, and a fund an organization's share is held in. Each prints
 * with the owner's saved signature and the other party signs it online (the
 * same kind of link clients sign contracts on).
 */

export interface AgreementField {
  key: string;
  label: string;
  hint?: string;
  type?: 'text' | 'date' | 'money' | 'pct' | 'lines' | 'email';
  /** Must be filled before the agreement is sent. */
  required?: boolean;
}

export interface AgreementKindDef {
  key: AgreementKind;
  title: string;
  /** What the other party is called in the clauses. */
  party: string;
  purpose: string;
  fields: AgreementField[];
  /** Values a new agreement starts with. */
  defaults: Record<string, string>;
}

const party = (who: string): AgreementField[] => [
  { key: 'party.name', label: `${who} (full name)`, required: true },
  { key: 'party.email', label: 'Email', type: 'email' },
  { key: 'party.phone', label: 'Phone' },
  { key: 'party.address', label: 'Address' },
];
const org = (): AgreementField[] => [
  { key: 'party.name', label: 'Organization', required: true },
  { key: 'party.rep', label: 'Signs for it (name, position)', hint: 'e.g. Ana Cruz, President', required: true },
  { key: 'party.email', label: 'Email', type: 'email' },
  { key: 'party.phone', label: 'Phone' },
];
const campaign: AgreementField = { key: 'campaign', label: 'Campaign', hint: 'e.g. the Academic Collection merchandise campaign', required: true };
const dated: AgreementField = { key: 'date', label: 'Date of the agreement', type: 'date' };
const SETTLE = 'within seven (7) days after the campaign’s settlement, once the supplier has been paid in full';

export const AGREEMENT_KINDS: Record<AgreementKind, AgreementKindDef> = {
  designer: {
    key: 'designer',
    title: 'Project-Based Designer Agreement',
    party: 'Designer',
    purpose: 'A designer who works with the studio on one project, event or design, for set dates.',
    fields: [
      ...party('Designer'),
      { key: 'project', label: 'Project, event or design', required: true },
      { key: 'scope', label: 'What they will do', type: 'lines', hint: 'One task per line.' },
      { key: 'deliverables', label: 'What they hand over', type: 'lines', hint: 'One file or design per line.' },
      { key: 'from', label: 'First day', type: 'date', required: true },
      { key: 'until', label: 'Last day', type: 'date', required: true },
      { key: 'fee', label: 'Fee (₱)', type: 'money', required: true },
      { key: 'feeBasis', label: 'The fee is', hint: 'for the whole project · per design · per day' },
      { key: 'down', label: 'Down payment (₱)', type: 'money', hint: 'Optional. Paid on signing; the rest once you approve the work.' },
      { key: 'payTerms', label: 'When the balance is paid', hint: 'Leave empty for “by the end of the Project, once the Studio approves the final work”.' },
      dated,
    ],
    defaults: { feeBasis: 'for the whole project' },
  },
  artist: {
    key: 'artist',
    title: 'Artist License Agreement',
    party: 'Artist',
    purpose: 'An artist licenses their designs for a merchandise campaign: a fixed fee plus a share on the items that carry them.',
    fields: [
      ...party('Artist'),
      { key: 'party.course', label: 'Course or organization' },
      campaign,
      { key: 'designs', label: 'Designs licensed', type: 'lines', required: true, hint: 'One design per line.' },
      { key: 'items', label: 'Merchandise' },
      { key: 'from', label: 'Selling starts', type: 'date', required: true },
      { key: 'until', label: 'Selling ends', type: 'date', required: true },
      { key: 'fee', label: 'Fixed fee (₱)', type: 'money', required: true },
      { key: 'royalty', label: 'Share of the contribution (%)', type: 'pct' },
      { key: 'royaltyOn', label: 'The share is on' },
      dated,
    ],
    defaults: { items: 'shirts, button pins and stickers', fee: '2000', royalty: '15', royaltyOn: 'every button pin and sticker sold that carries the Artist’s design' },
  },
  org: {
    key: 'org',
    title: 'Organization Partnership Agreement',
    party: 'Organization',
    purpose: 'A course or organization promotes a campaign to its members and earns a share on every item of its design.',
    fields: [
      ...org(),
      campaign,
      { key: 'course', label: 'Course or design', required: true },
      { key: 'from', label: 'Selling starts', type: 'date', required: true },
      { key: 'until', label: 'Selling ends', type: 'date', required: true },
      { key: 'perShirt', label: 'Share per shirt (₱)', type: 'money', required: true },
      { key: 'sharePct', label: 'Share of the contribution on pins and stickers (%)', type: 'pct' },
      { key: 'fund', label: 'Where its share goes', hint: 'Leave empty to pay the organization. A fund name holds it in a fund instead.' },
      dated,
    ],
    defaults: { perShirt: '14', sharePct: '20' },
  },
  fund: {
    key: 'fund',
    title: 'Fund Agreement',
    party: 'Organization',
    purpose: 'An organization’s share is held in a fund the studio keeps a ledger of, and released for an agreed purpose by a set date.',
    fields: [
      ...org(),
      { key: 'fundName', label: 'Fund name', required: true },
      campaign,
      { key: 'course', label: 'Course or design', required: true },
      { key: 'perShirt', label: 'Share per shirt (₱)', type: 'money', required: true },
      { key: 'sharePct', label: 'Share of the contribution on pins and stickers (%)', type: 'pct' },
      { key: 'purpose', label: 'What the fund is for', type: 'lines' },
      { key: 'deadline', label: 'Released by', type: 'date', required: true },
      dated,
    ],
    defaults: { fundName: 'IT Fund', perShirt: '14', sharePct: '20' },
  },
};

export const AGREEMENT_KIND_LIST = Object.values(AGREEMENT_KINDS);

export const agreementTitle = (a: Pick<Agreement, 'kind'>) => AGREEMENT_KINDS[a.kind]?.title ?? 'Agreement';

/** Who signs for the other party: the representative of an organization, else the person. */
export const partySigner = (a: Pick<Agreement, 'kind' | 'fields'>) => (a.kind === 'org' || a.kind === 'fund' ? a.fields['party.rep'] : a.fields['party.name'])?.trim() ?? '';

/** Required fields still empty. */
export function missingAgreementFields(a: Pick<Agreement, 'kind' | 'fields'>): string[] {
  const def = AGREEMENT_KINDS[a.kind];
  const miss = def.fields.filter((f) => f.required && !a.fields[f.key]?.trim()).map((f) => f.label);
  if (a.fields.from && a.fields.until && a.fields.until < a.fields.from) miss.push('A last day on or after the first day');
  return miss;
}

/** "AGR-003": one more than the highest number so far. */
export function nextAgreementNumber(existing: readonly Pick<Agreement, 'number'>[]): string {
  const n = existing.reduce((m, a) => Math.max(m, Number(/(\d+)$/.exec(a.number)?.[1] ?? 0)), 0);
  return `AGR-${String(n + 1).padStart(3, '0')}`;
}

// ----- the text -----

export interface AgreementSection {
  title: string;
  paras: string[];
  /** Printed as a list. */
  bullets?: string[];
}

export interface AgreementText {
  title: string;
  /** The opening: who the parties are. */
  parties: string[];
  recitals: string[];
  sections: AgreementSection[];
  /** Schedule A: the particulars at a glance. */
  schedule: { label: string; value: string }[];
  closing: string;
  studioSigner: string;
  partyLabel: string;
  partySigner: string;
}

const money = (v?: string) => {
  const c = parseMoney(v ?? '');
  return c == null ? '________' : peso(c);
};
/** Agreements spell the month out: “December 15, 2027”. */
const LONG = new Intl.DateTimeFormat('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });
export const longDate = (iso: string) => (iso ? LONG.format(dayStart(iso)) : '');
const date = (v?: string) => (v ? longDate(v) : '________');
const or = (v: string | undefined, fallback = '________') => (v && v.trim() ? v.trim() : fallback);
const lines = (v?: string) =>
  (v ?? '')
    .split('\n')
    .map((l) => l.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);

const BALANCE_WHEN = 'by the end of the Project, once the Studio approves the final work';
/** The designer's down payment in cents (0 = none). */
const downOf = (f: Record<string, string>) => Math.max(0, parseMoney(f.down ?? '') ?? 0);
function downText(f: Record<string, string>): string {
  const fee = parseMoney(f.fee ?? '') ?? 0;
  const down = Math.min(downOf(f), fee || Infinity);
  const when = or(f.payTerms, BALANCE_WHEN);
  return down > 0
    ? `A down payment of ${peso(down)} is paid within three (3) days of signing, and the balance${fee ? ` of ${peso(fee - down)}` : ''} ${when}. `
    : `It is paid ${when}. `;
}

function studioName(b: Pick<BusinessSettings, 'name'>) {
  const n = b.name?.trim() || 'JoshWorks';
  return /studio/i.test(n) ? n : `${n} Studio`;
}

const LAW: AgreementSection = {
  title: 'Governing Law and Disputes',
  paras: [
    'This Agreement is governed by the laws of the Republic of the Philippines. The parties will first try in good faith to settle any disagreement by talking it through. If they cannot within fifteen (15) days, the proper courts of Iloilo City have exclusive jurisdiction.',
  ],
};
const WHOLE: AgreementSection = {
  title: 'Entire Agreement and Signatures',
  paras: [
    'This Agreement, with its Schedule A, is the whole agreement between the parties on its subject and replaces any earlier understanding. Changes count only when made in writing and signed by both parties. If any part is found invalid, the rest stays in force.',
    'The parties agree to sign electronically. Under Republic Act No. 8792 (the Electronic Commerce Act of 2000), an electronic signature has the same legal effect as a handwritten one, and a signed electronic copy counts as an original.',
  ],
};
const PRIVACY = (who: string): AgreementSection => ({
  title: 'Data Privacy',
  paras: [
    `Both parties will comply with Republic Act No. 10173 (the Data Privacy Act of 2012). The ${who} will process personal data received through this Agreement (names, contact details, orders, payments) only for its purpose, keep it secure, never share or sell it, and delete or return it when the purpose ends. A suspected data breach is reported to the other party within twenty-four (24) hours.`,
  ],
});

/** The agreement as it reads, with its fields filled in. */
export function agreementText(a: Pick<Agreement, 'kind' | 'fields' | 'number'>, business: Pick<BusinessSettings, 'name' | 'address' | 'signatory'>): AgreementText {
  const f = a.fields;
  const def = AGREEMENT_KINDS[a.kind];
  const studio = studioName(business);
  const studioAddr = business.address?.trim() ? `, with its place of business at ${business.address.trim()}` : '';
  const signatory = business.signatory?.trim() || '';
  const signer = partySigner(a);
  const made = date(f.date || todayISO());
  const studioParty = `${studio.toUpperCase()}, a creative design studio${studioAddr}, represented by ${or(signatory.split(',')[0], 'its owner')} (the “Studio”);`;
  const closing = `Signed on ${made}${f.place?.trim() ? ` in ${f.place.trim()}` : ''}.`;

  if (a.kind === 'designer') {
    const scope = lines(f.scope);
    const deliver = lines(f.deliverables);
    return {
      title: def.title.toUpperCase(),
      parties: [
        `This Project-Based Designer Agreement (the “Agreement”), no. ${a.number}, is made on ${made} between:`,
        studioParty,
        `and ${or(f['party.name']).toUpperCase()}${f['party.address']?.trim() ? `, of ${f['party.address'].trim()}` : ''} (the “Designer”).`,
      ],
      recitals: [
        `The Studio needs design work for ${or(f.project)} (the “Project”), and the Designer has the skills to do it.`,
        'The parties want the Designer to work on the Project only, for a set period, as an independent contractor, on the terms below.',
      ],
      sections: [
        {
          title: 'Engagement and Scope of Work',
          paras: [`The Studio engages the Designer, and the Designer agrees, to provide design services for the Project as set out in Schedule A. Work outside Schedule A needs the Studio’s written okay and, where it adds to the Designer’s time, an agreed extra fee.`],
          ...(scope.length ? { bullets: scope } : {}),
        },
        {
          title: 'Term',
          paras: [`This Agreement runs from ${date(f.from)} to ${date(f.until)}, both days included (the “Term”). It ends by itself on the last day unless both parties extend it in writing.`],
        },
        {
          title: 'Fee and Payment',
          paras: [
            `The Studio will pay the Designer ${money(f.fee)} ${or(f.feeBasis, 'for the whole project')}. ${downText(f)}The fee covers the Designer’s time, tools and internet, and is paid to the payout account the Designer keeps in the Studio’s app.`,
            'The Designer is responsible for their own taxes and registration with the Bureau of Internal Revenue. Where the law requires, the Studio withholds tax and gives the Designer the certificate for it.',
          ],
        },
        {
          title: 'Approval and Completion',
          paras: [
            'The Project is complete when every one of its jobs is finished and the Studio’s owner has approved the final work in the app. Until then the Designer makes the revisions the Project includes. The Designer’s engagement is closed only once the work is approved and the fee is paid in full; neither party walks away from the Project before that, except as Ending the Agreement allows.',
          ],
        },
        {
          title: 'Independent Contractor',
          paras: [
            'The Designer works as an independent contractor, not as an employee. Nothing in this Agreement creates an employer–employee relationship, a partnership or an agency. The Designer decides how and where they work, meets the agreed deadlines and quality, and is not owed salary, overtime, benefits or SSS, PhilHealth or Pag-IBIG contributions by the Studio.',
          ],
        },
        {
          title: 'Access to JoshWorks Studio',
          paras: [
            `For the Term, the Studio gives the Designer a temporary login to its app. It shows only the Project’s jobs, the posts assigned to the Designer and the Designer’s own pay. Access opens on ${date(f.from)} once this Agreement is signed, and closes by itself after ${date(f.until)} or when this Agreement ends, whichever is first.`,
            'The login is for the Designer alone: it is never shared, and nothing from the app is copied beyond what the Project needs. The Studio may pause access at any time to protect its clients or its work.',
          ],
        },
        {
          title: 'Confidentiality',
          paras: [
            'Everything the Designer learns through the Project is confidential: client names and details, briefs, prices, files, drafts and unreleased designs, and how the Studio works. The Designer will not disclose it, post it or use it for anything but the Project, during the Term and for three (3) years after; client personal data stays confidential for as long as the law requires. When the Agreement ends, the Designer returns or deletes the Project’s files and keeps no copies.',
          ],
        },
        PRIVACY('Designer'),
        {
          title: 'Ownership of the Work',
          paras: [
            'Once the fee for it is paid, all work the Designer makes for the Project, drafts and final files alike, belongs to the Studio (or to the Studio’s client, under the Studio’s contract with them). The Designer assigns to the Studio all copyright and economic rights in it under Republic Act No. 8293 (the Intellectual Property Code), and will sign anything needed to confirm this.',
            'Tools, brushes, techniques and works the Designer made before the Project stay the Designer’s. Where one of them is part of a deliverable, the Designer gives the Studio and its client a permanent, royalty-free license to use it with that deliverable.',
          ],
        },
        {
          title: 'Portfolio',
          paras: ['The Designer may show the finished work in their portfolio only after the client has released it publicly and the Studio has said yes in writing, with credit to the Studio and without confidential details.'],
        },
        {
          title: 'Original Work and AI Tools',
          paras: [
            'The Designer warrants that the work is their own and does not copy or infringe anyone else’s. Fonts, photos, mockups and other assets are used only under a proper license. Generative AI tools are used only where the Studio agrees, with what was made by them disclosed, and never with confidential client material.',
          ],
        },
        {
          title: 'Deadlines, Quality and Revisions',
          paras: ['The Designer meets the deadlines set on the Project’s jobs, follows the brief and the Studio’s brand standards, and makes the revisions the Project includes at no extra fee. If a delay is coming, the Designer tells the Studio as soon as they know.'],
        },
        {
          title: 'Non-Solicitation',
          paras: [
            'During the Term and for twelve (12) months after, the Designer will not, without the Studio’s written consent, take on the Project’s client directly for similar work, or approach the Studio’s clients met through the Project to work for them directly.',
          ],
        },
        {
          title: 'Ending the Agreement',
          paras: [
            'Either party may end this Agreement early with three (3) days’ written notice (a message or email counts). The Studio may end it at once for a serious breach, such as a breach of confidentiality, copied work or misconduct. The Designer is paid for the work the Studio accepted up to the end, hands over all the Project’s files, and their access closes the same day.',
          ],
        },
        LAW,
        WHOLE,
      ],
      schedule: [
        { label: 'Project', value: or(f.project) },
        { label: 'Designer', value: [or(f['party.name']), f['party.email'], f['party.phone']].filter((x) => x && x.trim()).join(' · ') },
        { label: 'Term', value: `${date(f.from)} to ${date(f.until)}` },
        ...(f.jobs?.trim() ? [{ label: 'Jobs', value: f.jobs.trim() }] : []),
        ...(scope.length ? [{ label: 'Scope', value: scope.join('; ') }] : []),
        ...(deliver.length ? [{ label: 'Deliverables', value: deliver.join('; ') }] : []),
        { label: 'Fee', value: `${money(f.fee)} ${or(f.feeBasis, 'for the whole project')}` },
        ...(downOf(f) > 0 ? [{ label: 'Down payment', value: `${peso(downOf(f))} on signing` }] : []),
        { label: 'Balance', value: or(f.payTerms, BALANCE_WHEN) },
        { label: 'Completion', value: 'Every job finished and approved by the Studio’s owner, and the fee paid in full' },
        { label: 'App access', value: `Only the Project’s jobs and the Designer’s posts and pay, ${date(f.from)} to ${date(f.until)}` },
      ],
      closing,
      studioSigner: signatory,
      partyLabel: 'Designer',
      partySigner: signer,
    };
  }

  if (a.kind === 'artist') {
    const designs = lines(f.designs);
    const pct = or(f.royalty, '15');
    return {
      title: def.title.toUpperCase(),
      parties: [
        `This Artist License Agreement (the “Agreement”), no. ${a.number}, is made on ${made} between:`,
        studioParty,
        `and ${or(f['party.name']).toUpperCase()}${f['party.course']?.trim() ? `, of ${f['party.course'].trim()}` : ''} (the “Artist”).`,
      ],
      recitals: [
        `The Studio is running ${or(f.campaign)} (the “Campaign”) and wants to put the Artist’s designs on its merchandise.`,
        'The Artist owns the designs and is willing to license them for the Campaign on the terms below.',
      ],
      sections: [
        {
          title: 'License',
          paras: [
            `The Artist grants the Studio a non-exclusive license to reproduce, print and sell the designs listed in Schedule A (the “Designs”) on ${or(f.items, 'shirts, button pins and stickers')}, and to show them in the Campaign’s promotion, from ${date(f.from)} to ${date(f.until)}. Orders taken in that period may be produced and delivered after it. The Studio may adjust size, colour and placement for production, but will not change a Design’s content without the Artist’s okay.`,
          ],
          ...(designs.length ? { bullets: designs } : {}),
        },
        {
          title: 'Fee and Share',
          paras: [
            `The Studio will pay the Artist a fixed fee of ${money(f.fee)}, plus ${pct}% of the contribution (the selling price less the production cost) of ${or(f.royaltyOn, 'every button pin and sticker sold that carries the Artist’s design')}. In a set with several designs, the share is split evenly by design.`,
            `Both are paid ${SETTLE}, with a statement showing the items sold, their contribution and the Artist’s share. The Artist is responsible for their own taxes.`,
          ],
        },
        {
          title: 'Ownership and Credit',
          paras: ['The Artist keeps the copyright in the Designs; this Agreement licenses them and transfers nothing else. The Studio credits the Artist by name on the Campaign’s posts and product listings.'],
        },
        {
          title: 'Approval',
          paras: ['The Studio shows the Artist a proof or sample of each item before it goes on sale. The Artist replies within three (3) days; no reply counts as approval.'],
        },
        {
          title: 'The Artist’s Promise',
          paras: ['The Artist warrants that the Designs are their original work, that they have the right to license them, and that the Designs do not infringe anyone’s rights. The Artist answers for any claim that a Design copies someone else’s work.'],
        },
        PRIVACY('Artist'),
        {
          title: 'Ending the Agreement',
          paras: ['The license ends with the selling period. Either party may end it earlier for a serious breach the other does not fix within seven (7) days of written notice. Shares already earned are still paid.'],
        },
        LAW,
        WHOLE,
      ],
      schedule: [
        { label: 'Campaign', value: or(f.campaign) },
        { label: 'Artist', value: [or(f['party.name']), f['party.course'], f['party.email']].filter((x) => x && x.trim()).join(' · ') },
        { label: 'Designs', value: designs.join('; ') || '________' },
        { label: 'Merchandise', value: or(f.items, 'shirts, button pins and stickers') },
        { label: 'Selling period', value: `${date(f.from)} to ${date(f.until)}` },
        { label: 'Fixed fee', value: money(f.fee) },
        { label: 'Share', value: `${pct}% of the contribution on ${or(f.royaltyOn, 'every button pin and sticker sold that carries the Artist’s design')}` },
        { label: 'Payment', value: SETTLE },
      ],
      closing,
      studioSigner: signatory,
      partyLabel: 'Artist',
      partySigner: signer,
    };
  }

  // A partner organization, or the fund its share is held in.
  const pct = or(f.sharePct, '20');
  const isFund = a.kind === 'fund';
  const fundName = isFund ? or(f.fundName, 'the Fund') : f.fund?.trim();
  const share = `${money(f.perShirt)} for every shirt of the ${or(f.course)} design sold, whoever buys it, plus ${pct}% of the contribution (the selling price less the production cost) of every button pin and sticker of that design sold. In a set with several designs, the share is split evenly by design`;
  const orgParty = `and ${or(f['party.name']).toUpperCase()}, represented by ${or(f['party.rep'])} (the “Organization”).`;
  if (isFund) {
    const purpose = lines(f.purpose);
    return {
      title: def.title.toUpperCase(),
      parties: [`This Fund Agreement (the “Agreement”), no. ${a.number}, is made on ${made} between:`, studioParty, orgParty],
      recitals: [
        `The Organization’s share of ${or(f.campaign)} (the “Campaign”) for the ${or(f.course)} design is to be held in a fund, ${fundName} (the “Fund”), rather than paid out at once.`,
        'The parties want the Fund kept, reported and released on the terms below.',
      ],
      sections: [
        { title: 'What Goes into the Fund', paras: [`The Fund receives ${share}.`] },
        {
          title: 'The Ledger',
          paras: ['The Studio keeps a ledger of the Fund: the date, the shirts sold, the per-shirt share, the pin and sticker share, every amount released with its receipt, and the balance. The Organization may ask for a copy at any time; the Studio sends one at the Campaign’s settlement and with every release.'],
        },
        {
          title: 'Purpose and Release',
          paras: [`The Fund is used only for its agreed purpose${purpose.length ? ', listed below' : ''}. The Studio releases it on the Organization’s written request, against an official receipt or proof of use, and releases the whole balance no later than ${date(f.deadline)}.`],
          ...(purpose.length ? { bullets: purpose } : {}),
        },
        {
          title: 'Safekeeping',
          paras: ['The Fund is held apart from the Studio’s own money in its records, is not used for the Studio’s expenses, and earns no fee for the Studio. Packaging, transport and transfer fees come out of the Studio’s own share, never out of the Fund.'],
        },
        PRIVACY('Organization'),
        { title: 'Ending the Agreement', paras: ['This Agreement ends when the whole Fund has been released and both parties have signed off the final ledger. If the Organization dissolves first, the balance goes to its successor or, if none, as its adviser directs in writing.'] },
        LAW,
        WHOLE,
      ],
      schedule: [
        { label: 'Fund', value: or(fundName) },
        { label: 'Organization', value: [or(f['party.name']), f['party.rep'], f['party.email']].filter((x) => x && x.trim()).join(' · ') },
        { label: 'Campaign', value: or(f.campaign) },
        { label: 'Design', value: or(f.course) },
        { label: 'Share into the Fund', value: `${money(f.perShirt)} per shirt + ${pct}% of the pin and sticker contribution` },
        ...(purpose.length ? [{ label: 'Purpose', value: purpose.join('; ') }] : []),
        { label: 'Released by', value: date(f.deadline) },
      ],
      closing,
      studioSigner: signatory,
      partyLabel: 'Organization',
      partySigner: signer,
    };
  }
  return {
    title: def.title.toUpperCase(),
    parties: [`This Organization Partnership Agreement (the “Agreement”), no. ${a.number}, is made on ${made} between:`, studioParty, orgParty],
    recitals: [
      `The Studio is running ${or(f.campaign)} (the “Campaign”), with a design for ${or(f.course)}.`,
      'The Organization will promote the Campaign to its members, and the parties agree to share in its results on the terms below.',
    ],
    sections: [
      {
        title: 'What Each Party Does',
        paras: [
          `The Studio designs and produces the merchandise through its own supplier, takes the orders and payments through the Campaign’s official order form, checks quality, and releases the orders. The Organization promotes the Campaign to its members from ${date(f.from)} to ${date(f.until)}, shares the official order form, and helps on release days.`,
          'The Organization does not order, buy stock or collect money for the Campaign, and pays nothing in advance.',
        ],
      },
      {
        title: 'The Organization’s Share',
        paras: [
          `The Studio pays the Organization ${share}.${fundName ? ` The share goes into ${fundName}, kept under its own fund agreement.` : ''}`,
          `It is paid ${SETTLE}, with a partner statement showing the items sold and the share.`,
        ],
      },
      {
        title: 'Names and Logos',
        paras: ['Each party may use the other’s name and logo only to promote the Campaign, in the form the other approved. That permission ends with the Campaign.'],
      },
      PRIVACY('Organization'),
      {
        title: 'If a Design Doesn’t Go Ahead',
        paras: ['If the design does not reach its minimum by the end of the selling period, the Studio may cancel its run. Its buyers are refunded as the order form says, and no share is due on refunded items.'],
      },
      { title: 'Ending the Agreement', paras: ['This Agreement ends after the Campaign’s settlement. Either party may end it earlier for a serious breach the other does not fix within seven (7) days of written notice. Shares already earned are still paid.'] },
      LAW,
      WHOLE,
    ],
    schedule: [
      { label: 'Campaign', value: or(f.campaign) },
      { label: 'Organization', value: [or(f['party.name']), f['party.rep'], f['party.email']].filter((x) => x && x.trim()).join(' · ') },
      { label: 'Design', value: or(f.course) },
      { label: 'Selling period', value: `${date(f.from)} to ${date(f.until)}` },
      { label: 'Share', value: `${money(f.perShirt)} per shirt + ${pct}% of the pin and sticker contribution` },
      ...(fundName ? [{ label: 'Paid into', value: fundName }] : []),
      { label: 'Payment', value: SETTLE },
    ],
    closing,
    studioSigner: signatory,
    partyLabel: 'Organization',
    partySigner: signer,
  };
}

// ----- signing online -----

/** What the other party's page shows: the agreement as it reads, and nothing else of the studio's. */
export interface AgreementSnapshot {
  type: 'agreement';
  agreement: Agreement;
  business: Pick<BusinessSettings, 'name' | 'address' | 'email' | 'contact' | 'registration' | 'signatory' | 'signature'>;
}

export const isAgreementSnapshot = (s: unknown): s is AgreementSnapshot => !!s && typeof s === 'object' && (s as { type?: string }).type === 'agreement';

export function agreementSnapshot(a: Agreement, b: BusinessSettings): AgreementSnapshot {
  const { _sync, link, signature, signedOnline, notes, termination, ...shown } = a as Agreement & { _sync?: unknown };
  void _sync;
  void link;
  void signature;
  void signedOnline;
  void notes;
  void termination;
  return {
    type: 'agreement',
    agreement: { ...shown, notes: '' } as Agreement,
    business: { name: b.name, address: b.address, email: b.email, contact: b.contact, registration: b.registration, signatory: b.signatory, ...(a.useSignature !== false && b.signature ? { signature: b.signature } : {}) },
  };
}

/** Their signature signs it. */
export function applyAgreementResponse(a: Agreement, r: { name?: string; signature?: string; device?: string }, at: number): Agreement {
  const next: Agreement = { ...a };
  if (r.signature && r.name) {
    next.signature = r.signature;
    next.signedOnline = { name: r.name.trim().slice(0, 120), at, device: (r.device ?? '').slice(0, 300) };
    next.status = 'signed';
    next.signedAt = at;
  }
  if (a.link) next.link = { ...a.link, status: 'applied', respondedAt: at };
  return next;
}

/** The line under the other party's signature once they signed online. */
export const signedOnlineNote = (a: Pick<Agreement, 'signedOnline'>) => (a.signedOnline ? `Signed online · ${fmtDateTime(a.signedOnline.at)}` : '');

// ----- a temporary designer's dates -----

const DAY = 86_400_000;

/** From the start of the first day to the end of the last (this device's time zone). */
export function engagementWindow(e: Pick<Engagement, 'from' | 'until'>): { from: number; until: number } {
  return { from: dayStart(e.from), until: dayStart(addDays(e.until, 1)) };
}

export type EngagementState = 'unsigned' | 'upcoming' | 'open' | 'ended';

/** Past the last day it has ended (signed or not); before that it waits on the signature, then on the first day. */
export function engagementState(e: Pick<Engagement, 'from' | 'until'>, signed: boolean, now = Date.now()): EngagementState {
  const w = engagementWindow(e);
  if (now >= w.until) return 'ended';
  if (!signed) return 'unsigned';
  return now < w.from ? 'upcoming' : 'open';
}

export const ENGAGEMENT_LABEL: Record<EngagementState, string> = {
  unsigned: 'Waiting for the signed agreement',
  upcoming: 'Access opens on the first day',
  open: 'Access open',
  ended: 'Access ended',
};

/** Days left of access (the last day counts), for "3 days left". */
export function daysLeft(e: Pick<Engagement, 'from' | 'until'>, now = Date.now()): number {
  return Math.max(0, Math.ceil((engagementWindow(e).until - now) / DAY));
}

/** Signed (online or on paper), and still counted after it ends: an agreement ended early still binds what was agreed. */
export const isSigned = (a: Pick<Agreement, 'status' | 'signedAt' | 'deleted'> | null | undefined): boolean =>
  !!a && a.deleted !== 1 && !!a.signedAt && (a.status === 'signed' || a.status === 'ended');

/** A temporary designer, someone on one project between two dates. */
export const isTemporary = (m: Pick<Member, 'engagement'> | null | undefined): boolean => !!m?.engagement;

/** The fields a new designer agreement starts with, from the person and their engagement. */
export function designerAgreementFields(m: Pick<Member, 'name' | 'email'>, e: Engagement, jobNumbers: string[]): Record<string, string> {
  return {
    ...AGREEMENT_KINDS.designer.defaults,
    'party.name': m.name,
    'party.email': m.email,
    project: e.project,
    from: e.from,
    until: e.until,
    jobs: jobNumbers.join(', '),
    date: todayISO(),
  };
}

// ----- finishing a temporary designer's engagement -----

export interface FinishCheck {
  /** Jobs of the project still open, and done but not approved by the owner. */
  open: { id: string; number: string; title: string }[];
  unapproved: { id: string; number: string; title: string }[];
  /** Still owed to them (their earnings less what they've been paid). */
  owed: number;
  /** The down payment still to send (0 = none, or sent). */
  downDue: number;
  /** Nothing stands in the way of closing the engagement. */
  ok: boolean;
  /** Why not, in plain words. */
  reasons: string[];
}

/**
 * A temporary designer leaves the team only once every job of their project
 * is done and approved by the owner and they are paid in full. Someone who
 * never signed never started, so nothing holds them.
 */
export function finishCheck(o: {
  signed: boolean;
  jobs: readonly { id: string; number: string; title: string; status: string; approved: boolean; deleted?: 0 | 1 }[];
  owed: number;
  paid: number;
  fields?: Record<string, string>;
  /** Ended early: the project is no longer theirs, but the agreed amount for accepted work is still paid. */
  terminated?: boolean;
}): FinishCheck {
  const live = o.terminated ? [] : o.jobs.filter((j) => j.deleted !== 1 && j.status !== 'cancelled');
  const pick = (j: (typeof live)[number]) => ({ id: j.id, number: j.number, title: j.title });
  const open = o.signed ? live.filter((j) => j.status !== 'completed').map(pick) : [];
  const unapproved = o.signed ? live.filter((j) => j.status === 'completed' && !j.approved).map(pick) : [];
  const owed = o.signed ? Math.max(0, o.owed) : 0;
  const downDue = o.signed && o.fields && !o.terminated ? Math.max(0, downOf(o.fields) - o.paid) : 0;
  const reasons = [
    ...open.map((j) => `${j.number} isn’t done yet`),
    ...unapproved.map((j) => `${j.number} needs your approval`),
    ...(owed > 0 ? [`${peso(owed)} still to pay them`] : []),
  ];
  return { open, unapproved, owed, downDue, ok: reasons.length === 0, reasons };
}

/** The designer's fee as earned pay, once the agreement is signed (cents); ended early, what was agreed for the accepted work. */
export const agreementFee = (a: Pick<Agreement, 'fields'> & { termination?: Termination | null }) =>
  a.termination ? Math.max(0, a.termination.settled) : Math.max(0, parseMoney(a.fields.fee ?? '') ?? 0);

// ----- ending an agreement early ("Ending the Agreement") -----

export const NOTICE_DAYS = 3;

export const BREACH_LABEL: Record<NonNullable<Termination['breach']>, string> = {
  confidentiality: 'a breach of confidentiality',
  copied: 'copied or infringing work',
  misconduct: 'misconduct',
  other: 'a serious breach of this Agreement',
};

/**
 * The last day under each way of ending: three days' written notice from
 * today, or at once for a serious breach (access closes the same day, so the
 * last day is yesterday). Never after the agreement's own last day.
 */
export function terminationEndsOn(how: Termination['how'], today: string, until?: string): string {
  const ends = how === 'notice' ? addDays(today, NOTICE_DAYS) : addDays(today, -1);
  return until && until < ends ? until : ends;
}

/** The notice's text, quoting the clause it relies on. */
export function terminationText(a: Pick<Agreement, 'kind' | 'fields' | 'number'>, t: Termination, business: Pick<BusinessSettings, 'name' | 'signatory'>): { title: string; paras: string[] } {
  const studio = studioName(business);
  const what = AGREEMENT_KINDS[a.kind].title;
  const who = partySigner(a) || a.fields['party.name'] || 'the other party';
  const project = a.fields.project || a.fields.campaign || '';
  const on = longDate(t.at ? isoDate(t.at) : todayISO());
  const ground =
    t.how === 'notice'
      ? `Under the clause “Ending the Agreement”, ${studio} gives you three (3) days’ written notice. The Agreement ends at the close of ${longDate(t.endsOn)}.`
      : `Under the clause “Ending the Agreement”, ${studio} ends the Agreement at once, effective today, for ${BREACH_LABEL[t.breach ?? 'other']}.`;
  return {
    title: 'NOTICE OF TERMINATION',
    paras: [
      `Dear ${who},`,
      `This is formal notice about the ${what} no. ${a.number}${project ? ` for ${project}` : ''}.`,
      ground,
      ...(t.reason.trim() ? [`Reason: ${t.reason.trim()}`] : []),
      ...(a.kind === 'designer'
        ? [
            `For the work the Studio accepted up to the end, you will be paid ${peso(t.settled)}, which replaces the agreed fee.`,
            `Your access to the Studio’s app closes ${t.how === 'notice' ? `after ${longDate(t.endsOn)}` : 'today'}. Please hand over all of the Project’s files and delete any copies you keep, as the Agreement requires. The clauses on Confidentiality, Data Privacy, Ownership of the Work and Non-Solicitation continue to apply after it ends.`,
          ]
        : ['Shares already earned up to the end are still paid. The clauses on Data Privacy continue to apply after it ends.']),
      `Issued on ${on}.`,
    ],
  };
}
export const agreementDown = (a: Pick<Agreement, 'fields'>) => Math.min(downOf(a.fields), agreementFee(a) || Infinity);
/** The fee's earnings row id (kept apart from job payments' rows). */
export const feeEarningId = (agreementId: string) => `agr:${agreementId}`;

export const DESIGNER_ACCESS_NOTE = 'A temporary designer sees only their project’s jobs, the posts assigned to them and their own pay, between the first and last day, once they have signed the agreement.';
export const formatWindow = (e: Pick<Engagement, 'from' | 'until'>) => `${fmtIsoDate(e.from)} – ${fmtIsoDate(e.until)}`;
