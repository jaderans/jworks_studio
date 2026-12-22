import { DEFAULT_PRINT_SHOP, fromPrice } from './print';
import { peso, type Cents } from '../lib/money';
import type { BusinessSettings, EmailCampaign, EmailResults, PrintRates, PrintShop } from '../db/types';

/**
 * Email campaigns: cold or warm emails sent to a list (student organizations,
 * cafés, offices) from a mail-merge tool such as Mailmeteor. Studio keeps the
 * email, the list, how it was sent and the results the tool reports, and works
 * out the rates the same way Mailmeteor does: opens, clicks, replies and
 * unsubscribes out of the emails sent; failures out of everyone on the list.
 */

export const EMPTY_RESULTS: EmailResults = { sent: 0, opens: 0, clicks: 0, replies: 0, unsubscribes: 0, failures: 0 };

export const EMAIL_TOOLS = ['Mailmeteor', 'Gmail mail merge', 'Yet Another Mail Merge', 'Brevo', 'Mailchimp', 'Other'] as const;

export function blankEmail(fields: Partial<EmailCampaign> = {}): EmailCampaign {
  return {
    subject: '',
    body: '',
    mergeField: 'Organizations',
    listName: '',
    listUrl: '',
    recipients: 0,
    tool: 'Mailmeteor',
    throttleSec: 300,
    tracking: false,
    unsubscribe: false,
    attachment: '',
    results: EMPTY_RESULTS,
    resultsAt: null,
    ...fields,
  };
}

/** Percent with one decimal, as Mailmeteor shows it: 2 of 467 → 0.4. */
const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 1000) / 10 : 0);

export interface EmailRates {
  opens: number;
  clicks: number;
  replies: number;
  unsubscribes: number;
  failures: number;
  /** Emails that reached someone (sent). */
  delivered: number;
}

export function emailRates(e: Pick<EmailCampaign, 'results' | 'recipients'>): EmailRates {
  const r = e.results;
  const listed = Math.max(e.recipients, r.sent + r.failures);
  return {
    opens: pct(r.opens, r.sent),
    clicks: pct(r.clicks, r.sent),
    replies: pct(r.replies, r.sent),
    unsubscribes: pct(r.unsubscribes, r.sent),
    failures: pct(r.failures, listed),
    delivered: r.sent,
  };
}

/** What to do next, from the numbers and the settings it was sent with. */
export function emailTips(e: EmailCampaign): string[] {
  const r = e.results;
  const rates = emailRates(e);
  const out: string[] = [];
  if (!r.sent) return ['Copy the numbers from the sending tool’s campaign page once it has sent, and Studio works out the rates.'];
  if (!e.tracking) out.push('Tracking was off, so opens and clicks are mostly not counted. Replies are the number to watch; turn tracking on next time to see who opened.');
  if (rates.failures >= 3) out.push(`${rates.failures}% of the list failed (${r.failures} of ${Math.max(e.recipients, r.sent + r.failures)}). Clean the list before the next send: fix typos, drop old and role addresses (info@, admin@) and bounced ones.`);
  if (r.replies === 0) out.push('No replies yet. Send a short follow-up 3 to 5 days later to everyone who didn’t answer; most replies come from the follow-up.');
  else if (rates.replies < 1) out.push(`${r.replies} repl${r.replies === 1 ? 'y' : 'ies'} (${rates.replies}%). Answer them today, then follow up with the rest: a short second email usually doubles the replies.`);
  else out.push(`${rates.replies}% replied, a good rate for a cold email. Answer every reply the same day and log the inquiries as leads.`);
  if (!e.unsubscribe) out.push('There was no unsubscribe link. Keep the “reply no thanks” line at the bottom so people can opt out, which also keeps the studio Gmail out of spam.');
  if (e.throttleSec !== null && e.throttleSec < 60 && r.sent > 100) out.push('Space the emails at least a minute apart; sending fast from Gmail gets you flagged as spam.');
  if (r.unsubscribes > 0 && rates.unsubscribes >= 1) out.push(`${rates.unsubscribes}% unsubscribed. Make the next email shorter and more specific to who gets it.`);
  return out;
}

/** {{ Organizations }} → a sample value, to preview the email. */
export const fillMerge = (text: string, field: string, value: string) =>
  text.replace(new RegExp(`\\{\\{\\s*${field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'gi'), value);

// ----- ready-made emails -----

export interface EmailTemplateCtx {
  business: BusinessSettings;
  rates: PrintRates;
  shop: PrintShop;
  /** Who signs it; the studio's signatory when left out. */
  sender?: string;
}

export interface EmailTemplate {
  id: string;
  name: string;
  /** When to use it. */
  use: string;
  mergeField: string;
  attachment: string;
  build: (ctx: EmailTemplateCtx) => { subject: string; body: string };
}

function prices(ctx: EmailTemplateCtx) {
  const shop = ctx.shop.products.length ? ctx.shop : DEFAULT_PRINT_SHOP;
  const product = (key: string) => shop.products.find((p) => p.key === key);
  const from = (key: string, fallback: Cents) => {
    const p = product(key);
    return peso(p && p.sizes.length ? fromPrice(p) : fallback);
  };
  const option = (key: string, opt: string, size: string, fallback: Cents) => {
    const v = product(key)?.options.find((o) => o.key === opt)?.prices[size];
    return peso(typeof v === 'number' ? v : fallback);
  };
  const r = ctx.rates;
  return {
    sheet: peso(Math.min(...r.materials.map((m) => m.price))),
    pack: peso(Math.min(...r.packs.map((x) => x.small))),
    art: peso(Math.min(...r.illustration.tiers.map((x) => x.price))),
    stickerDays: `${r.leadDays.min}–${r.leadDays.max}`,
    printDays: `${shop.leadDays.min}–${shop.leadDays.max}`,
    menu: from('menu-boards', 15000),
    stand: option('menu-boards', 'sintra-stand', 'a4', 10000),
    qr: from('qr-standees', 6000),
    cards: from('business-cards', 750),
    tags: from('name-tags', 300),
    certs: from('certificates', 2500),
  };
}

function signoff(ctx: EmailTemplateCtx) {
  const b = ctx.business;
  const who = (ctx.sender ?? b.signatory?.split(',')[0] ?? '').trim();
  const studio = b.name || 'JoshWorks';
  const reach = [b.contact, b.handles?.facebook ? `facebook.com/${b.handles.facebook.replace(/^@/, '')}` : '', b.website].filter(Boolean).join(' · ');
  return [who, studio, reach].filter(Boolean).join('\n');
}

const OPT_OUT = 'If you’d rather not get emails from us, just reply “no thanks” and we won’t email you again.';
const intro = (ctx: EmailTemplateCtx) => {
  const who = (ctx.sender ?? ctx.business.signatory?.split(',')[0] ?? '').trim();
  const studio = ctx.business.name || 'JoshWorks';
  return who ? `I’m ${who} from ${studio}, a design and print studio in Iloilo City.` : `We’re ${studio}, a design and print studio in Iloilo City.`;
};

export const EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: 'stickers-orgs',
    name: 'Stickers for organizations',
    use: 'Student orgs and clubs: logo stickers, event giveaways, merch and fundraising packs.',
    mergeField: 'Organizations',
    attachment: 'Printing price list (PDF)',
    build: (ctx) => {
      const p = prices(ctx);
      return {
        subject: 'Stickers for {{ Organizations }}?',
        body: [
          'Hi {{ Organizations }},',
          '',
          `${intro(ctx)} We make custom stickers for student organizations: logo stickers, event giveaways, merch for your members and fundraising packs you can sell.`,
          '',
          `• Sticker sheets from ${p.sheet} per A4 sheet, full color and cut to shape`,
          '• Matte, glossy, holo, glitter or transparent; kiss cut, die cut or peel-off',
          `• Packed and ready to sell, from ${p.pack} a pack`,
          `• No design yet? Sticker illustration from ${p.art} a design`,
          '',
          `They’re ready in ${p.stickerDays} working days after you approve the proof. Pick up in Iloilo City, or we ship by courier.`,
          '',
          'Our price list is attached. Reply with your logo or idea and how many you need, and we’ll send a free quote and a proof.',
          '',
          'Thank you,',
          signoff(ctx),
          '',
          OPT_OUT,
        ].join('\n'),
      };
    },
  },
  {
    id: 'printing-business',
    name: 'Printing for businesses',
    use: 'Cafés, food stalls, shops and offices: menu boards, QR standees, business cards and labels.',
    mergeField: 'Business',
    attachment: 'Printing price list (PDF)',
    build: (ctx) => {
      const p = prices(ctx);
      return {
        subject: 'Menu boards and QR standees for {{ Business }}',
        body: [
          'Hi {{ Business }},',
          '',
          `${intro(ctx)} We print the things a counter needs, designed to match your brand:`,
          '',
          `• Menu boards from ${p.menu}, full color and laminated; add ${p.stand} to have it on sintra board with a stand`,
          `• QR standees for GCash, Maya, your menu or your page, from ${p.qr}`,
          `• Business cards from ${p.cards} each, with lamination and both-sides options`,
          `• Product labels and stickers from ${p.sheet} per A4 sheet`,
          '',
          `Most orders are ready in ${p.printDays} working days after you approve the proof. Pick up in Iloilo City, or we deliver by courier.`,
          '',
          'Our price list is attached. Send us your menu, logo or QR code and we’ll reply with a free quote and a proof. Need the layout done too? We can design it.',
          '',
          'Thank you,',
          signoff(ctx),
          '',
          OPT_OUT,
        ].join('\n'),
      };
    },
  },
  {
    id: 'events',
    name: 'Events and the new semester',
    use: 'Orgs and schools before an event, orientation or a new semester: name tags, IDs, certificates and stickers.',
    mergeField: 'Organizations',
    attachment: 'Printing price list (PDF)',
    build: (ctx) => {
      const p = prices(ctx);
      return {
        subject: 'Name tags, certificates and stickers for {{ Organizations }}’s next event',
        body: [
          'Hi {{ Organizations }},',
          '',
          `${intro(ctx)} If you have an event, an orientation or a general assembly coming up, we can print what you need in one go:`,
          '',
          `• Name tags and ID inserts from ${p.tags} each, laminated or with a clear holder and lanyard`,
          `• Certificates from ${p.certs} each`,
          `• Event stickers and giveaways from ${p.sheet} per A4 sheet`,
          '• Layout and design if you don’t have the files yet',
          '',
          `Printing is ready in ${p.printDays} working days after you approve the proof (stickers ${p.stickerDays}). Tell us your event date and we’ll plan around it.`,
          '',
          'Our price list is attached. Reply with what you need and how many, and we’ll send a free quote.',
          '',
          'Thank you,',
          signoff(ctx),
          '',
          OPT_OUT,
        ].join('\n'),
      };
    },
  },
  {
    id: 'follow-up',
    name: 'Follow-up (no reply yet)',
    use: 'Three to five days after the first email, to everyone who didn’t reply. Most replies come from this one.',
    mergeField: 'Organizations',
    attachment: '',
    build: (ctx) => {
      const p = prices(ctx);
      return {
        subject: 'Following up: stickers and printing for {{ Organizations }}',
        body: [
          'Hi {{ Organizations }},',
          '',
          'Just following up on my email last week about custom stickers and printing for your organization.',
          '',
          `If you have an event, a fundraiser or merch coming up, we can quote it within the day: sticker sheets start at ${p.sheet} per A4, and name tags at ${p.tags} each. Reply with what you need, even just an idea, and we’ll take it from there.`,
          '',
          'Thank you,',
          signoff(ctx),
          '',
          OPT_OUT,
        ].join('\n'),
      };
    },
  },
];
