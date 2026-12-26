import { toCents } from '../lib/money';
import type { Audience, Deliverable, Package, ServiceKey, Syncable } from '../db/types';

/**
 * The studio catalog, from the JoshWorks Price List (October 2026, current
 * prices). Contract-set packages carry both the business and the student-org
 * price. Client-specific quotes are not here: they're added per quote.
 */

export type SeedPackage = Omit<Package, keyof Syncable>;
export type CatalogSeed = SeedPackage & { id: string };

const d = (label: string, qty: number, hours: number, role: string): Deliverable => ({ label, qty, hours, role });
const SR = 'Senior Designer';
const MID = 'Mid Designer';
const JR = 'Junior Designer';
const ADMIN = 'Admin / Coordination';
const OJT = 'Trainee / OJT';
const OWNER = 'Creative Director / Owner';

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

let order = 0;

interface Opts {
  student?: number | null;
  includes?: string;
  revisions?: number;
  turnaround?: string;
  unit?: Package['unit'];
  audience?: Audience;
  tagline?: string;
  kind?: Package['kind'];
  notes?: string;
}

function item(category: string, service: ServiceKey | '', name: string, price: number, o: Opts = {}): CatalogSeed {
  const percent = o.unit === 'percent';
  return {
    id: `cat-${slug(category)}-${slug(name)}`,
    kind: o.kind ?? 'design',
    name,
    tagline: o.tagline ?? '',
    price: percent ? Math.round(price * 100) : toCents(price),
    studentPrice: o.student ? toCents(o.student) : null,
    unit: o.unit ?? 'project',
    platforms: [],
    deliverables: [],
    includes: o.includes ? o.includes.split(/\s*;\s*/).filter(Boolean) : [],
    revisionsPerPost: 0,
    minTermMonths: 0,
    service,
    active: 1,
    sort: order++,
    notes: o.notes ?? '',
    category,
    audience: o.audience ?? (o.student ? 'any' : 'any'),
    turnaround: o.turnaround ?? '',
    revisions: o.revisions ?? 0,
  };
}

const addon = (category: string, name: string, price: number, o: Opts = {}) => item(category, '', name, price, { ...o, kind: 'addon' });
const pct = (category: string, name: string, percent: number, o: Opts = {}) => addon(category, name, percent, { ...o, unit: 'percent' });

const B = 'Branding';
const SMM = 'Social media management';
const MERCH = 'Merch';
const EVENT = 'Event & publication campaign';
const ELECT = 'Student election';
const TOUR = 'Tournament';
const YB = 'Yearbook';
const WB = 'Academic workbook';
const STORY = 'Storybook';
const ANIM = 'Animated storybook';
const BOOK = 'Accreditation booklet';
const INST = 'Institutional branding';
const WEB = 'Web design';
const MOTION = 'Motion graphics';
const MAP = 'Isometric map';
const TRAIN = 'Design training';
// November 2026 additions
const RET = 'Design retainer';
const MAKE = 'Merch production';
const PACK = 'Packaging & labels';
const ILLUS = 'Illustration & mascots';
const STAT = 'Print & stationery design';
const PRINT = 'Printing';
const KITS = 'Situation kits';
const CELEB = 'Weddings & celebrations';
const RESEARCH = 'Research & academic visuals';
const GOV = 'Government & LGU';
const DECK = 'Presentations & company profiles';
const VIDEO = 'Video';
// November 30, 2026: package tiers for the merch and print media contracts
const MERCH_PKG = 'Merch packages';
const PRINT_PKG = 'Print media packages';
// December 2026: social media ads, and the sticker, pin and print merch contract
const ADS = 'Social media ads design';
const ADS_PKG = 'Ads design packages';
const ADS_MGMT = 'Social media ads & management';
const STICK_PKG = 'Sticker & pin packages';
const STICK = 'Stickers, pins & print merch';
export const ADDONS = 'Add-ons';
export const OWNERSHIP = 'Ownership';

/** A monthly design retainer: up to a set number of designs, three months at least. */
function retainer(name: string, price: number, student: number, o: Opts, deliverables: Deliverable[]): CatalogSeed {
  return { ...item(RET, 'other', name, price, { ...o, student, unit: 'month' }), deliverables, minTermMonths: 3 };
}

/** Partner-shop printing: the internal note every such line carries. */
const PARTNER = 'Printed by a partner shop: confirm their current rate before quoting.';
/** The POS sticker printing rate card (JoshWorks Sticker Printing · Rates 2026). */
const POS_RATES = 'Same as the POS sticker printing rate card. Minimum 3 sheets.';

/** Button pins, Sticker & Pins rate card 2026: five bands by the pins of one size in the order; at least 10 of a design. */
const PIN_BANDS: [string, number[]][] = [
  ['58', [35, 32, 29, 27, 25]],
  ['44', [30, 27, 24, 22, 20]],
  ['32', [25, 22, 19, 17, 15]],
];
const PIN_BAND_NAMES = ['10–19 pcs', '20–50 pcs', '51–100 pcs', '101–250 pcs', '251+ pcs'];
const pinRows = (category: string): CatalogSeed[] =>
  PIN_BANDS.flatMap(([mm, prices]) =>
    prices.map((price, i) =>
      item(category, 'merch', `Button pins ${mm} mm (${PIN_BAND_NAMES[i]})`, price, {
        unit: 'piece',
        turnaround: i < 3 ? '2–4 days' : '3–5 days',
        includes: 'Printed insert under a clear mylar top; Metal shell, safety-pin back; Matte or glossy',
        ...(i === 0 ? { notes: 'At least 10 of each design. The band is set by every pin of one size in the order: 60 pins across four designs pay the 51–100 rate.' } : {}),
      }),
    ),
  );
/** Art prints, Sticker & Pins rate card 2026 (the most asked sizes; all nine are in Production → general printing). */
const ART_ROWS: [string, number, number, number][] = [
  ['4R (4 × 6 in)', 16, 22, 15],
  ['5R (5 × 7 in)', 22, 30, 12],
  ['A5', 32, 44, 10],
  ['A4', 55, 75, 5],
];
const artRows = (category: string): CatalogSeed[] =>
  ART_ROWS.flatMap(([size, standard, premium, min]) => [
    item(category, 'merch', `Art prints ${size}, standard`, standard, {
      unit: 'piece',
      turnaround: '2–3 days',
      includes: '250 gsm matte cardstock, non-laminated; Trimmed to size',
      notes: `At least ${min} of this size in one order, designs mixed (2 or more of each). Back to back: 2× the rate.`,
    }),
    item(category, 'merch', `Art prints ${size}, premium laminated`, premium, {
      unit: 'piece',
      turnaround: '2–3 days',
      includes: '250 gsm cardstock, laminated matte or glossy; Trimmed to size',
      notes: `At least ${min} of this size in one order. Textured stock costs about the same.`,
    }),
  ]);

export const SEED_PACKAGES: CatalogSeed[] = [
  // ----- Branding (contract set v1.0) -----
  item(B, 'branding', 'Budget Logo', 2450, { student: 1800, revisions: 2, turnaround: '7–14 days', includes: '2 logo concepts; Primary logo only; Typography selection; PNG files' }),
  item(B, 'branding', 'Essential Branding', 3500, { student: 2700, revisions: 3, turnaround: '7–14 days', includes: '3 logo concepts; Primary + secondary logo; Font selection; PNG, JPEG and PDF files' }),
  item(B, 'branding', 'Professional Branding', 5800, {
    student: 4500,
    revisions: 3,
    turnaround: '12–18 days',
    includes: 'Everything in Essential; 5-color palette; Mini brand board; Basic brand guide; Facebook + Instagram social kit',
    notes: 'Raised rate card (not yet in the contracts): ₱9,800.',
  }),
  item(B, 'branding', 'Complete Branding', 10700, {
    student: 8300,
    revisions: 3,
    turnaround: '14–21 days',
    includes: 'Everything in Professional; 2 social post templates; Simple style guide; Business card; Letterhead',
    notes: 'Raised rate card: ₱12,500.',
  }),
  item(B, 'branding', 'Premium Branding', 16500, {
    student: 12800,
    revisions: 4,
    turnaround: '21–30 days',
    includes: 'Everything in Complete; Full style guide; Up to 5 merch designs; 3 social post templates',
    notes: 'Raised rate card: ₱18,800.',
  }),
  item(B, 'branding', 'Elite Branding', 26000, {
    student: 20000,
    revisions: 5,
    turnaround: '30–40 days',
    includes: 'Everything in Premium; 5 social post templates; Certificate; PowerPoint template; Packaging; Tarpaulin; Priority support',
    notes: 'Raised rate card: ₱29,800.',
  }),
  item(B, 'branding', 'Brand + Website', 37000, { student: 30000, revisions: 6, turnaround: '30–45 days', includes: 'Premium Branding; Website up to 5 pages; Mobile-responsive; Basic SEO' }),

  // ----- Social media management (current retainers) -----
  {
    ...item(SMM, 'smm', 'Starter', 4500, { kind: 'smm', unit: 'month', revisions: 2, tagline: 'A steady, good-looking feed for a small business.' }),
    platforms: ['facebook', 'instagram'],
    deliverables: [d('Static and carousel posts', 8, 0.75, MID), d('Captions, hashtags and scheduling', 8, 0.25, ADMIN), d('Monthly mini report', 1, 1, ADMIN), d('Client check-ins', 1, 1, ADMIN)],
    includes: ['Facebook + Instagram', '8 posts a month (static and carousels)', 'Captions and hashtags written per platform', 'Scheduling at the best local times', '2 revisions per post', '1-page monthly report'],
    revisionsPerPost: 2,
    minTermMonths: 3,
  },
  {
    ...item(SMM, 'smm', 'Growth', 7500, { kind: 'smm', unit: 'month', revisions: 2, tagline: 'Adds reels, stories and replies so the page grows.' }),
    platforms: ['facebook', 'instagram'],
    deliverables: [
      d('Static and carousel posts', 10, 0.75, MID),
      d('Short reels (template-based)', 2, 1.5, MID),
      d('Stories', 4, 0.25, JR),
      d('Captions, hashtags and scheduling', 12, 0.25, ADMIN),
      d('Community replies, 15 min, 3× a week', 13, 0.25, OJT),
      d('Monthly report with next steps', 1, 1.5, ADMIN),
    ],
    includes: ['Facebook + Instagram', '12 posts a month (10 static/carousel + 2 reels)', '4 stories a month', 'Comment and message replies 3× a week', 'Monthly report with next steps', '2 revisions per post'],
    revisionsPerPost: 2,
    minTermMonths: 3,
  },
  {
    ...item(SMM, 'smm', 'Plus', 12000, { kind: 'smm', unit: 'month', revisions: 2, tagline: 'Three platforms, motion and a monthly strategy call.' }),
    platforms: ['facebook', 'instagram', 'tiktok'],
    deliverables: [
      d('Static and carousel posts', 8, 0.75, MID),
      d('Reels / TikToks (template-based)', 6, 1.25, MID),
      d('Motion graphics on 2 reels', 2, 1, MID),
      d('Stories', 8, 0.25, JR),
      d('Captions, hashtags and scheduling', 14, 0.25, ADMIN),
      d('Community replies, 15 min every weekday', 22, 0.25, OJT),
      d('Monthly analytics report', 1, 2, ADMIN),
      d('Strategy call', 1, 1, OWNER),
    ],
    includes: ['Facebook + Instagram + TikTok', '14 posts a month (8 static + 6 reels, 2 with motion)', '8 stories a month', 'Replies every weekday', 'Monthly analytics report and strategy call', '2 revisions per post'],
    revisionsPerPost: 2,
    minTermMonths: 3,
  },

  // ----- Social media ads design (design only: the client or their marketer runs the ads) -----
  // An ad is one design in the three sizes Meta and TikTok use: 4:5 or 1:1 for the feed, 9:16 for stories and reels.
  item(ADS_PKG, 'smm', 'Ads Starter', 3200, {
    student: 2400,
    revisions: 2,
    turnaround: '5–7 days',
    tagline: 'A first ad set for one offer or event.',
    includes: '4 static ads, each in 3 sizes (4:5, 1:1, 9:16); 1 A/B variant of each ad; Ad copy for 1 campaign: 3 headlines and 3 primary texts; 2 revisions per ad, not transferable between ads; Platform-ready PNG and JPEG files',
    notes: 'Items on the price list: ₱3,700.',
  }),
  item(ADS_PKG, 'smm', 'Ads Growth', 7800, {
    student: 5900,
    revisions: 2,
    turnaround: '7–10 days',
    tagline: 'Static, carousel and video ads for a launch or a sale.',
    includes: '6 static ads, each in 3 sizes; 1 carousel ad (up to 5 cards); 1 video ad up to 15 seconds (9:16 and 4:5); 1 A/B variant of each static ad; Ad copy for 2 campaigns; 2 revisions per ad, not transferable between ads; Platform-ready PNG, JPEG and MP4 files',
    notes: 'Items on the price list: ₱9,500.',
  }),
  item(ADS_PKG, 'smm', 'Ads Campaign Set', 15800, {
    student: 12000,
    revisions: 3,
    turnaround: '10–14 days',
    tagline: 'A full campaign: awareness, consideration and the sale.',
    includes: '10 static ads, each in 3 sizes; 2 carousel ads (up to 5 cards each); 3 video ads, one up to 30 seconds; 1 A/B variant of each static ad; Ad copy for 3 campaigns; 3 revisions per ad, not transferable between ads; Platform-ready PNG, JPEG and MP4 files; Editable source files (AI / PSD)',
    notes: 'Items on the price list: ₱19,900 before the source files.',
  }),
  item(ADS_PKG, 'smm', 'Full Funnel Ads Kit', 26800, {
    student: 20500,
    revisions: 3,
    turnaround: '14–21 days',
    tagline: 'Every ad a campaign needs, from first look to the follow-up.',
    includes: '16 static ads, each in 3 sizes; 4 carousel ads (up to 5 cards each); 5 video ads, two up to 30 seconds; 1 A/B variant of each static ad; Ad copy for 5 campaigns, incl. retargeting; 1-hour ad strategy call before we design; 3 revisions per ad, not transferable between ads; Platform-ready PNG, JPEG and MP4 files; Editable source files (AI / PSD)',
    notes: 'Items on the price list: ₱33,900 before the source files and the strategy call.',
  }),
  {
    ...item(ADS_PKG, 'smm', 'Ads Refresh 6: 6 new ads a month', 4200, {
      unit: 'month',
      revisions: 2,
      turnaround: 'Ads by the 5th working day of the month',
      tagline: 'Fresh ads every month, so the audience doesn’t tire of them.',
      includes: '6 new ads a month (static, or 2 statics swapped for a carousel); 1 A/B variant of each; Ad copy refreshed every month; 2 revisions per ad; Paid monthly in advance; 3 months minimum; Unused ads don’t carry over',
      notes: 'Minimum 3 months. Design only: the client or their marketer runs the ads.',
    }),
    deliverables: [d('Ad designs', 6, 1, MID), d('A/B variants', 6, 0.3, JR), d('Ad copy refresh', 1, 1, ADMIN), d('Requests and coordination', 1, 1, ADMIN)],
    minTermMonths: 3,
  },
  {
    ...item(ADS_PKG, 'smm', 'Ads Refresh 12: 12 new ads a month', 8800, {
      unit: 'month',
      revisions: 2,
      turnaround: 'Ads by the 5th working day of the month',
      tagline: 'For brands that run ads all month on several offers.',
      includes: '12 new ads a month (up to 2 can be 15-second videos, each counting as 2 ads); 1 A/B variant of each; Ad copy for 2 campaigns a month; Monthly creative review: what to keep, change or stop; 2 revisions per ad; Paid monthly in advance; 3 months minimum; Unused ads don’t carry over',
      notes: 'Minimum 3 months. Design only: the client or their marketer runs the ads.',
    }),
    deliverables: [d('Ad designs', 12, 1, MID), d('A/B variants', 12, 0.3, JR), d('Ad copy, 2 campaigns', 2, 1, ADMIN), d('Monthly creative review', 1, 1, OWNER), d('Requests and coordination', 1, 1, ADMIN)],
    minTermMonths: 3,
  },
  item(ADS, 'smm', 'Static ad: 3 sizes (4:5, 1:1, 9:16)', 600, { student: 450, unit: 'piece', revisions: 2, turnaround: '2–3 days', includes: 'One ad design; Feed and story/reels sizes; Headline, offer and button text placed; 2 revisions' }),
  item(ADS, 'smm', 'Carousel ad: up to 5 cards', 1500, { student: 1100, unit: 'piece', revisions: 2, turnaround: '3–4 days', includes: 'Up to 5 cards that read as one story; 1:1 or 4:5; 2 revisions' }),
  item(ADS, 'smm', 'Video ad: up to 15 seconds', 2200, { student: 1700, unit: 'piece', revisions: 2, turnaround: '4–5 days', includes: 'Motion from your photos and clips or our graphics; 9:16 and 4:5; On-screen captions; Music from the platform’s free library; 2 revisions' }),
  item(ADS, 'smm', 'Ad copy for one campaign', 500, { student: 400, includes: '3 headlines; 3 primary texts; The call-to-action button to pick; English, Filipino or Hiligaynon' }),
  addon(ADS, 'Video ad: each extra 15 seconds', 800, { unit: 'piece' }),
  addon(ADS, 'A/B variant of an approved ad', 200, { unit: 'piece', tagline: 'One change: the headline, photo, color or button.' }),
  addon(ADS, 'Extra size or placement for an ad', 150, { unit: 'piece', tagline: 'e.g. 1.91:1 for links, or a banner size.' }),

  // ----- Social media ads & management: content, posting, replies and paid ads, by how many accounts -----
  // Ad spend is the client's, paid straight to Meta or TikTok. Management covers up to ₱20,000 of ad spend a month, then 10% of the spend.
  {
    ...item(ADS_MGMT, 'smm', 'Ads & Management: 1 account', 11800, { kind: 'smm', unit: 'month', revisions: 2, tagline: 'One page, run for you: posts, replies and ads that bring customers.' }),
    platforms: ['facebook'],
    deliverables: [
      d('Static and carousel posts', 8, 0.75, MID),
      d('Short reels (template-based)', 2, 1.5, MID),
      d('Stories', 4, 0.25, JR),
      d('Captions, hashtags and scheduling', 10, 0.25, ADMIN),
      d('Ad designs (static and carousel)', 4, 1, MID),
      d('Ads setup, targeting and weekly tuning', 1, 4.5, SR),
      d('Community replies, 15 min, 3× a week', 13, 0.25, OJT),
      d('Monthly report: posts and ads', 1, 1.5, ADMIN),
    ],
    includes: [
      '1 account: a Facebook page or an Instagram account',
      '10 posts a month (8 static/carousel + 2 reels)',
      '4 stories a month',
      '4 ad designs a month, 1 ad campaign',
      'Ads setup, targeting and weekly tuning in Meta Ads Manager',
      'Comment and message replies 3× a week',
      'Monthly report: reach, messages, cost per result',
      'Covers up to ₱20,000 ad spend a month; above that, 10% of the spend',
      'Ad spend paid by you, straight to Meta',
      '2 revisions per post',
    ],
    revisionsPerPost: 2,
    minTermMonths: 3,
  },
  {
    ...item(ADS_MGMT, 'smm', 'Ads & Management: 2 accounts', 18500, { kind: 'smm', unit: 'month', revisions: 2, tagline: 'Facebook and Instagram together, with ads on both.' }),
    platforms: ['facebook', 'instagram'],
    deliverables: [
      d('Static and carousel posts', 8, 0.75, MID),
      d('Reels (template-based)', 4, 1.5, MID),
      d('Stories', 8, 0.25, JR),
      d('Captions, hashtags and scheduling per platform', 24, 0.2, ADMIN),
      d('Ad designs (static, carousel and 1 video)', 6, 1, MID),
      d('Ads: up to 2 campaigns, weekly tuning', 1, 6, SR),
      d('Community replies, 20 min every weekday', 22, 0.35, OJT),
      d('Monthly report: posts and ads', 1, 1.5, ADMIN),
      d('Monthly call', 1, 1, OWNER),
    ],
    includes: [
      '2 accounts: Facebook + Instagram',
      '12 posts a month on each (8 static/carousel + 4 reels)',
      '8 stories a month',
      '6 ad designs a month, up to 2 ad campaigns',
      'Ads setup, targeting and weekly tuning in Meta Ads Manager',
      'Replies every weekday',
      'Monthly report and a monthly call',
      'Covers up to ₱20,000 ad spend a month; above that, 10% of the spend',
      'Ad spend paid by you, straight to Meta',
      '2 revisions per post',
    ],
    revisionsPerPost: 2,
    minTermMonths: 3,
  },
  {
    ...item(ADS_MGMT, 'smm', 'Ads & Management: 3 accounts', 27500, { kind: 'smm', unit: 'month', revisions: 2, tagline: 'Facebook, Instagram and TikTok, with Meta and TikTok ads.' }),
    platforms: ['facebook', 'instagram', 'tiktok'],
    deliverables: [
      d('Static and carousel posts', 8, 0.75, MID),
      d('Reels / TikToks (template-based)', 8, 1.5, MID),
      d('Motion graphics on 2 reels', 2, 1, MID),
      d('Stories', 12, 0.25, JR),
      d('Captions, hashtags and scheduling per platform', 48, 0.15, ADMIN),
      d('Ad designs (incl. 2 video ads)', 8, 1, MID),
      d('Meta + TikTok ads: up to 3 campaigns, weekly tuning', 1, 9, SR),
      d('Community replies, 30 min every weekday', 22, 0.5, OJT),
      d('Monthly analytics report', 1, 2, ADMIN),
      d('Strategy call', 1, 1, OWNER),
    ],
    includes: [
      '3 accounts: Facebook + Instagram + TikTok',
      '16 posts a month (8 static/carousel + 8 reels/TikToks, 2 with motion)',
      '12 stories a month',
      '8 ad designs a month (2 of them video), up to 3 ad campaigns',
      'Meta and TikTok ads: setup, targeting and weekly tuning',
      'Replies every weekday',
      'Monthly analytics report and strategy call',
      'Covers up to ₱20,000 ad spend a month; above that, 10% of the spend',
      'Ad spend paid by you, straight to Meta and TikTok',
      '2 revisions per post',
    ],
    revisionsPerPost: 2,
    minTermMonths: 3,
  },
  {
    ...item(ADS_MGMT, 'smm', 'Ads & Management: 4 accounts', 32800, { kind: 'smm', unit: 'month', revisions: 2, tagline: 'Four accounts, more motion and up to 4 ad campaigns.' }),
    platforms: ['facebook', 'instagram', 'tiktok', 'youtube'],
    deliverables: [
      d('Static and carousel posts', 8, 0.75, MID),
      d('Reels / TikToks / Shorts (template-based)', 8, 1.5, MID),
      d('Motion graphics on 4 reels', 4, 1, MID),
      d('Stories', 16, 0.25, JR),
      d('Captions, hashtags and scheduling per platform', 64, 0.15, ADMIN),
      d('Ad designs (incl. 3 video ads)', 10, 1, MID),
      d('Meta + TikTok ads: up to 4 campaigns, weekly tuning', 1, 11, SR),
      d('Community replies, 40 min every weekday', 22, 0.65, OJT),
      d('Monthly analytics report', 1, 2.5, ADMIN),
      d('Strategy call', 1, 1, OWNER),
    ],
    includes: [
      '4 accounts: Facebook + Instagram + TikTok + one more (YouTube Shorts, LinkedIn, Threads or a second page)',
      '16 posts a month (8 static/carousel + 8 reels, 4 with motion), adapted for each account',
      '16 stories a month',
      '10 ad designs a month (3 of them video), up to 4 ad campaigns',
      'Meta and TikTok ads: setup, targeting and weekly tuning',
      'Replies every weekday',
      'Monthly analytics report and strategy call',
      'Covers up to ₱20,000 ad spend a month; above that, 10% of the spend',
      'Ad spend paid by you, straight to Meta and TikTok',
      '2 revisions per post',
    ],
    revisionsPerPost: 2,
    minTermMonths: 3,
  },
  addon(ADS_MGMT, 'Extra account (same content, adapted)', 2500, { unit: 'month', tagline: 'Another page or platform: the same posts resized and re-captioned, with replies.' }),
  addon(ADS_MGMT, 'Extra ad campaign', 1500, { unit: 'month', tagline: 'Beyond the campaigns the plan includes, with its ad designs.' }),

  // ----- Design retainer (monthly design support, no posting) -----
  retainer('Retainer Lite: 8 designs a month', 3800, 3000, {
    revisions: 2,
    turnaround: '2–3 working days a request',
    tagline: 'Steady design for a small business or org, without posting.',
    includes: 'Up to 8 designs a month (pubmats, posts, flyers, simple layouts); 2 revisions per design; One request channel; Brand kit kept on file',
    notes: 'Minimum 3 months. Unused designs don’t carry over.',
  }, [d('Designs', 8, 0.6, MID), d('Requests and coordination', 1, 1.5, ADMIN)]),
  retainer('Retainer Standard: 15 designs a month', 6800, 5400, {
    revisions: 2,
    turnaround: '2 working days a request',
    tagline: 'For pages and teams that post and print every week.',
    includes: 'Up to 15 designs a month; Resizes for 2 platforms; 2 revisions per design; Priority over one-off jobs; Monthly recap',
    notes: 'Minimum 3 months. Unused designs don’t carry over.',
  }, [d('Designs', 15, 0.6, MID), d('Resizes', 15, 0.1, JR), d('Requests and coordination', 1, 2, ADMIN)]),
  retainer('Retainer Pro: 25 designs a month', 12500, 9800, {
    revisions: 3,
    turnaround: 'Next working day a request',
    tagline: 'A design team on call, print layouts included.',
    includes: 'Up to 25 designs a month, incl. 2 print layouts (tarp, brochure or menu); Resizes for every platform; 3 revisions per design; Same-week priority; Monthly design call',
    notes: 'Minimum 3 months. Unused designs don’t carry over.',
  }, [d('Designs', 25, 0.6, MID), d('Print layouts', 2, 2, SR), d('Resizes', 25, 0.1, JR), d('Design call and coordination', 1, 3, ADMIN)]),
  addon(RET, 'Extra design beyond the monthly limit', 500, { unit: 'piece' }),
  addon(RET, 'Same-day rush request', 300, { unit: 'piece' }),
  addon(RET, 'Animated version of a design (5–10 s)', 800, { unit: 'piece' }),

  // ----- Merch packages: each tier holds everything in the one below, priced under its items -----
  item(MERCH_PKG, 'merch', 'Merch Starter', 5500, {
    revisions: 2,
    turnaround: '10–14 days',
    tagline: 'A first merch drop: apparel, drinkware and small items.',
    includes:
      '9 merch designs, 1 of each item; Shirt (front + back) and sublimation shirt (front + back); Tote bag, mug (full wrap) and hand fan; 3 stickers and 1 button pin; 2 concepts per design; 2 revision rounds per item, not transferable between items; First concepts within 5 days; Mockup of each item; Print-ready PNG + PDF files',
    notes: 'Items on the price list: ₱6,050.',
  }),
  item(MERCH_PKG, 'merch', 'Merch Essentials', 9800, {
    revisions: 2,
    turnaround: '14–21 days',
    tagline: 'A full merch line for an org, event or shop.',
    includes:
      '20 merch designs, 1 of each item; Everything in Merch Starter; Polo shirt, hoodie, tumbler, cap and umbrella; Mousepad and 2 keychains; 5 stickers and 2 button pins in all; 2 concepts per design; 2 revision rounds per item, not transferable between items; First concepts within 7 days; Mockup of each item; Print-ready vector PDF sized to your printer’s specs',
    notes: 'Items on the price list: ₱10,650.',
  }),
  item(MERCH_PKG, 'merch', 'Merch Signature', 16500, {
    revisions: 3,
    turnaround: '21–30 days',
    tagline: 'Jackets, everyday items and a launch set.',
    includes:
      '41 merch designs, 1 of each item; Everything in Merch Essentials; Varsity jacket, windbreaker and notebook cover; Sports towel, desk mat and water bottle; 5 photocards; Merch launch set: poster, story and profile frame; 10 stickers, 3 button pins and 3 keychains in all; 3 concepts per apparel design, 2 for the rest; 3 revision rounds per item, not transferable between items; First concepts within 10 days; Mockup of each item + 1 team mockup; Print spec sheet: colors, sizes and placement',
    notes: 'Items on the price list: ₱17,800.',
  }),
  item(MERCH_PKG, 'merch', 'Merch Full Collection', 25000, {
    revisions: 3,
    turnaround: '30–40 days',
    tagline: 'Every piece, a launch campaign and the source files.',
    includes:
      '52 merch designs, 1 of each item; Everything in Merch Signature; Jersey team set (name, number and logo); Phone case, zipper pouch and throw pillow; 3 bookmarks, pennant flag and wristband; Merch launch campaign: 5 graphics; 3 concepts per apparel design, 2 for the rest; 3 revision rounds per item, not transferable between items, + 1 extra round for the whole set; First concepts within 14 days; Mockup of each item + 1 team mockup; Editable source files (AI / PSD); Merch style sheet: colors, fonts and placement',
    notes: 'Items on the price list: ₱22,400, ₱26,900 with the source files.',
  }),

  // ----- Sticker & pin packages: design and printing together, for the Stickers, Pins & Print Merch Agreement -----
  item(STICK_PKG, 'stickers', 'Sticker Starter', 1400, {
    revisions: 2,
    turnaround: '7–10 days',
    tagline: 'Your first sticker sheets, designed and printed.',
    includes: '2 small sticker designs; 15 A4 sticker sheets, premium matte or glossy, die cut; Layout on the sheets to fit the most; 2 revisions per design, not transferable between designs; A printed proof photo before the run',
    notes: 'Items on the price list: ₱1,530 (15 sheets at 5% off the sheet price: ₱76 a sheet + ₱10 die cut).',
  }),
  item(STICK_PKG, 'stickers', 'Sticker & Pin Pack', 3200, {
    revisions: 2,
    turnaround: '7–10 days',
    tagline: 'Stickers and button pins from the same designs.',
    includes: '3 detailed designs, each usable as a sticker and a pin; 20 A4 sticker sheets, premium matte or glossy, die cut; 30 button pins, 58 mm; 2 revisions per design, not transferable between designs; A printed proof photo before the run',
    notes: 'Items on the price list: ₱3,300 (20 sheets at 10% off the sheet price, pins at the 20–50 rate).',
  }),
  item(STICK_PKG, 'stickers', 'Org Merch Kit', 6000, {
    revisions: 2,
    turnaround: '10–14 days',
    tagline: 'For an org’s fair, recruitment or anniversary.',
    includes: '5 detailed designs for stickers and pins; 30 A4 sticker sheets, premium matte or glossy, die cut; 50 button pins, 58 mm; 1 bookmark design and 100 bookmarks, 2 × 6 in; 2 revisions per design, not transferable between designs; A printed proof photo before the run',
    notes: 'Items on the price list: ₱6,390 (30 sheets at 15% off the sheet price, pins at the 20–50 rate).',
  }),
  item(STICK_PKG, 'stickers', 'Merch Booth Kit', 9900, {
    revisions: 2,
    turnaround: '14–21 days',
    tagline: 'Stock for a booth or a fan event, packed and ready to sell.',
    includes: '10 detailed designs for stickers and pins; 50 A4 sticker sheets, premium matte or glossy, die cut; 100 button pins, 58 mm (51–100 rate); 100 photocards and 100 bookmarks, with 1 design each; 50 packs: backing card + sleeve; 2 revisions per design, not transferable between designs; A printed proof photo before the run',
    notes: 'Items on the price list: ₱11,470 (50 sheets at 25% off the sheet price, pins at the 51–100 rate).',
  }),
  // Design: a pin design costs the same as a sticker design (the sticker illustration rate card).
  item(STICK, 'stickers', 'Sticker or pin design: small / simple', 130, { unit: 'piece', includes: 'One subject, flat colors, little or no lettering' }),
  item(STICK, 'stickers', 'Sticker or pin design: detailed', 250, { unit: 'piece', includes: 'Full illustration with shading, props or lettering' }),
  item(STICK, 'stickers', 'Sticker or pin designs: 2 (small)', 240),
  item(STICK, 'stickers', 'Sticker or pin designs: 5 (small)', 600),
  item(STICK, 'stickers', 'Sticker or pin designs: 10 (small)', 1150),
  item(STICK, 'stickers', 'Sticker or pin designs: 2 (detailed)', 450),
  item(STICK, 'stickers', 'Sticker or pin designs: 5 (detailed)', 1100),
  item(STICK, 'stickers', 'Sticker or pin designs: 10 (detailed)', 2000),
  item(STICK, 'other', 'Business card design (2 sides)', 600, { student: 450, revisions: 2, turnaround: '2–3 days' }),
  item(STICK, 'other', 'Bookmark design', 150, { revisions: 2, turnaround: '2–3 days' }),
  item(STICK, 'other', 'Photocard design', 120, { revisions: 2, turnaround: '2–3 days' }),
  item(STICK, 'other', 'Postcard or greeting card design', 300, { revisions: 2, turnaround: '2–3 days' }),
  item(STICK, 'other', 'Thank-you card, insert or hang tag design', 200, { revisions: 2, turnaround: '2–3 days' }),
  // Printing, from Production's price lists.
  item(STICK, 'stickers', 'Sticker sheet A4: premium matte or glossy', 80, { unit: 'piece', turnaround: '4–7 days', includes: 'One A4 sheet; Kiss cut', notes: 'Sticker rate card: ₱50–₱100 a sheet by material. Minimum 3 sheets; 5% off the sheet price from 15 sheets, up to 25% from 50; cuts stay full price.' }),
  addon(STICK, 'Die cut (per A4 sheet)', 10, { unit: 'piece' }),
  addon(STICK, 'Peel-off cut (per A4 sheet)', 17, { unit: 'piece' }),
  ...pinRows(STICK),
  ...artRows(STICK),
  item(STICK, 'other', 'Business cards, full color', 7.5, { unit: 'piece', turnaround: '1–3 days', notes: 'Both sides +₱2.50; laminated +₱2.50.' }),
  item(STICK, 'other', 'Bookmarks 2 × 6 in', 12, { unit: 'piece', turnaround: '1–3 days', notes: 'Laminated +₱5; tassel or ribbon +₱5.' }),
  item(STICK, 'other', 'Photocards 2.1 × 3.4 in', 10, { unit: 'piece', turnaround: '1–3 days', notes: 'Both sides +₱5; laminated +₱5.' }),
  item(STICK, 'other', 'Postcards 4 × 6 in', 15, { unit: 'piece', turnaround: '1–3 days', notes: 'Both sides +₱5.' }),
  item(STICK, 'other', 'Thank-you cards and inserts 3.5 × 2 in', 5, { unit: 'piece', turnaround: '1–3 days' }),
  item(STICK, 'other', 'Hang tags 2 × 3.5 in, with a hole', 8, { unit: 'piece', turnaround: '1–3 days', notes: 'String or twine +₱2.' }),
  addon(STICK, 'Packing: clear sleeve', 5, { unit: 'piece' }),
  addon(STICK, 'Packing: backing card + sleeve', 12, { unit: 'piece' }),

  // ----- Merch, shirt and print design (design fees; printing quoted separately) -----
  // Sticker design rates match the POS sticker illustration rate card (November 2026: ₱130 simple, ₱250 detailed).
  item(MERCH, 'stickers', 'Sticker: small / simple', 130, { unit: 'piece' }),
  item(MERCH, 'stickers', 'Sticker: detailed', 250, { unit: 'piece' }),
  item(MERCH, 'stickers', 'Stickers: 2 designs (small)', 240),
  item(MERCH, 'stickers', 'Stickers: 2 designs (detailed)', 450),
  item(MERCH, 'stickers', 'Stickers: 5 designs (small)', 600),
  item(MERCH, 'stickers', 'Stickers: 5 designs (detailed)', 1100),
  item(MERCH, 'stickers', 'Stickers: 10 designs (small)', 1150),
  item(MERCH, 'stickers', 'Stickers: 10 designs (detailed)', 2000),
  item(MERCH, 'merch', 'ID lanyard (org-themed / custom pattern)', 500, { unit: 'piece' }),
  item(MERCH, 'merch', 'Button pin: simple', 130, { unit: 'piece' }),
  item(MERCH, 'merch', 'Button pin: detailed illustration', 250, { unit: 'piece' }),
  item(MERCH, 'merch', 'Shirt: minimal (chest / pocket)', 200, { unit: 'piece' }),
  item(MERCH, 'merch', 'Shirt: full front OR back', 900, { unit: 'piece' }),
  item(MERCH, 'merch', 'Shirt: detailed front + back', 1500, { unit: 'piece' }),
  item(MERCH, 'merch', 'Shirt: bundle of 3', 2500),
  item(MERCH, 'merch', 'Shirt: bundle of 5', 3800),
  item(MERCH, 'merch', 'Shirt: sublimation front + back', 2000, { unit: 'piece' }),
  item(MERCH, 'merch', 'Polo shirt: simple (logo + name)', 500, { unit: 'piece' }),
  item(MERCH, 'merch', 'Polo shirt: front & back', 800, { unit: 'piece' }),
  item(MERCH, 'merch', 'Polo shirt: full custom', 1200, { unit: 'piece' }),
  item(MERCH, 'merch', 'Tote bag: simple front', 200, { unit: 'piece' }),
  item(MERCH, 'merch', 'Tote bag: full graphic', 700, { unit: 'piece' }),
  item(MERCH, 'merch', 'Tote bags: set of 3', 1800),
  item(MERCH, 'merch', 'Hoodie: front + back', 650, { unit: 'piece' }),
  item(MERCH, 'merch', 'Hoodie: full custom', 1000, { unit: 'piece' }),
  item(MERCH, 'merch', 'Windbreaker: full layout', 1500, { unit: 'piece' }),
  item(MERCH, 'merch', 'Varsity jacket: front + back patches', 900, { unit: 'piece' }),
  item(MERCH, 'merch', 'Varsity jacket: full custom', 1300, { unit: 'piece' }),
  item(MERCH, 'merch', 'Jersey: single (shirt + shorts)', 1500, { unit: 'piece' }),
  item(MERCH, 'merch', 'Jersey: full team set (name, number, logo)', 2000),
  item(MERCH, 'merch', 'Cap: embroidery-style front', 350, { unit: 'piece' }),
  item(MERCH, 'merch', 'Cap: full custom', 600, { unit: 'piece' }),
  item(MERCH, 'merch', 'Mug: simple logo / text', 250, { unit: 'piece' }),
  item(MERCH, 'merch', 'Mug: full wrap illustration', 500, { unit: 'piece' }),
  item(MERCH, 'merch', 'Mugs: set of 3', 1200),
  item(MERCH, 'merch', 'Tumbler: minimal / name', 300, { unit: 'piece' }),
  item(MERCH, 'merch', 'Tumbler: full wrap', 600, { unit: 'piece' }),
  item(MERCH, 'merch', 'Tumblers: set of 3', 1500),
  item(MERCH, 'merch', 'Keychain: simple icon / logo', 100, { unit: 'piece' }),
  item(MERCH, 'merch', 'Keychain: character / detailed', 200, { unit: 'piece' }),
  item(MERCH, 'merch', 'Keychains: set of 3', 500),
  item(MERCH, 'merch', 'Keychains: set of 5', 800),
  item(MERCH, 'merch', 'Notebook: simple cover', 250, { unit: 'piece' }),
  item(MERCH, 'merch', 'Notebook: full custom cover', 500, { unit: 'piece' }),
  item(MERCH, 'merch', 'Notebooks: set of 3 covers', 1200),
  // Event & fan items
  item(MERCH, 'merch', 'Hand fan (pamaypay)', 350, { unit: 'piece' }),
  item(MERCH, 'merch', 'Umbrella', 600, { unit: 'piece' }),
  item(MERCH, 'merch', 'Sports towel', 400, { unit: 'piece' }),
  item(MERCH, 'merch', 'Rubber wristband', 150, { unit: 'piece' }),
  item(MERCH, 'merch', 'Pennant flag', 300, { unit: 'piece' }),
  item(MERCH, 'merch', 'Photocards: set of 5', 600),
  // Desk & everyday
  item(MERCH, 'merch', 'Mousepad', 350, { unit: 'piece' }),
  item(MERCH, 'merch', 'Desk mat', 600, { unit: 'piece' }),
  item(MERCH, 'merch', 'Phone case', 400, { unit: 'piece' }),
  item(MERCH, 'merch', 'Bookmarks: set of 3', 300),
  item(MERCH, 'merch', 'Zipper pouch', 350, { unit: 'piece' }),
  item(MERCH, 'merch', 'Throw pillow', 400, { unit: 'piece' }),
  item(MERCH, 'merch', 'Water bottle', 300, { unit: 'piece' }),
  item(MERCH, 'merch', 'Tarpaulin: standard event', 800, { unit: 'piece' }),
  item(MERCH, 'merch', 'Tarpaulin: large / detailed', 1500, { unit: 'piece' }),
  item(MERCH, 'merch', 'Event poster / pubmat', 300, { unit: 'piece' }),
  item(MERCH, 'merch', 'Event set (poster + story + profile frame)', 700),
  item(MERCH, 'merch', 'Full campaign set (5 graphics)', 1400),
  addon(MERCH, 'ID card template (matches the lanyard)', 150),
  addon(MERCH, 'Mockup', 150),
  addon(MERCH, 'Team mockup', 200),
  addon(MERCH, 'Tarpaulin rush (within 24 hours)', 200),

  // ----- Merch production (made by JoshWorks or its partners; per piece, by quantity; design is separate) -----
  ...pinRows(MAKE),
  item(MAKE, 'stickers', 'Sticker sheet A4: standard matte or glossy vinyl', 60, { unit: 'piece', turnaround: '4–7 days', includes: 'Waterproof vinyl; Kiss cut; About 15 stickers of 2 × 2 in a sheet', notes: POS_RATES }),
  item(MAKE, 'stickers', 'Sticker sheet A4: premium matte or glossy vinyl', 80, { unit: 'piece', turnaround: '4–7 days', includes: 'Thicker premium vinyl; Kiss cut', notes: POS_RATES }),
  item(MAKE, 'stickers', 'Sticker sheet A4: satin, glitter or prismatic', 85, { unit: 'piece', turnaround: '4–7 days', includes: 'Premium finish; Kiss cut', notes: POS_RATES }),
  item(MAKE, 'stickers', 'Sticker sheet A4: holo rainbow or broken glass', 90, { unit: 'piece', turnaround: '4–7 days', includes: 'Holographic finish; Kiss cut', notes: POS_RATES }),
  item(MAKE, 'stickers', 'Sticker sheet A4: holo stars, hearts or sparkle', 95, { unit: 'piece', turnaround: '4–7 days', includes: 'Holographic pattern; Kiss cut', notes: POS_RATES }),
  item(MAKE, 'stickers', 'Sticker sheet A4: transparent (clear)', 100, { unit: 'piece', turnaround: '4–7 days', includes: 'Clear vinyl; Kiss cut', notes: POS_RATES }),
  addon(MAKE, 'Die cut (per A4 sheet)', 10, { unit: 'piece', notes: POS_RATES }),
  addon(MAKE, 'Peel-off sheet cut: kiss + die (per A4 sheet)', 17, { unit: 'piece', notes: POS_RATES }),
  item(MAKE, 'merch', 'Ref magnets 2 × 3 in (50+ pcs)', 30, { unit: 'piece', turnaround: '5–7 days', includes: 'Full-color print; Flexible magnet' }),
  item(MAKE, 'merch', 'Bookmarks 2 × 6 in, laminated (50+ pcs)', 18, { unit: 'piece', turnaround: '3–5 days', includes: 'Full color, both sides; Matte or glossy laminate' }),
  item(MAKE, 'merch', 'Postcards 4 × 6 in (20+ pcs)', 25, { unit: 'piece', turnaround: '3–5 days', includes: 'Full color on 300 gsm card' }),
  ...artRows(MAKE),
  addon(MAKE, 'Pin back upgrade: magnet, keychain, mirror or bottle opener', 15, { unit: 'piece' }),
  addon(MAKE, 'Individual packing: backing card + sleeve (from)', 12, { unit: 'piece', notes: 'POS rate card: small ₱11–14, medium ₱13–16, large ₱16–19; full packs ₱17–27.' }),
  addon(MAKE, 'Physical sample before the full run (from)', 200),

  // ----- Packaging & labels (design; label printing is under Printing) -----
  item(PACK, 'packaging', 'Product label: one design', 1800, { revisions: 2, turnaround: '5–7 days', includes: '2 concepts; One label size; Room for your required label details; Print-ready PDF' }),
  item(PACK, 'packaging', 'Product labels: up to 3 variants', 3200, { revisions: 2, turnaround: '7–10 days', includes: 'One master design; 3 flavors, scents or sizes; Print-ready PDFs' }),
  item(PACK, 'packaging', 'Bottle or jar wrap label', 2200, { revisions: 2, turnaround: '5–7 days', includes: 'Wrap-around layout; Front, side and back panels; Print-ready PDF' }),
  item(PACK, 'packaging', 'Pouch or sachet (front + back)', 3500, { revisions: 3, turnaround: '7–10 days', includes: 'Front and back; On the printer’s dieline; 3D mockup' }),
  item(PACK, 'packaging', 'Box packaging with dieline (one box)', 4500, { revisions: 3, turnaround: '10–14 days', includes: 'Every panel; Dieline set-up; 3D mockup; Print-ready PDF' }),
  item(PACK, 'packaging', 'Packaging line: up to 5 products', 12800, { revisions: 3, turnaround: '14–21 days', includes: 'Label system for 5 products; One box or pouch; Mockups; Print-ready dielines' }),
  item(PACK, 'packaging', 'Hang tag + thank-you card', 1200, { revisions: 2, turnaround: '3–5 days', includes: 'Both pieces, front and back; Print-ready PDF' }),
  item(PACK, 'packaging', 'Sticker seal or packaging sticker', 600, { revisions: 2, turnaround: '2–4 days', includes: 'Round or custom shape; Print-ready file' }),
  item(PACK, 'packaging', 'Paper bag or tissue print', 1200, { revisions: 2, turnaround: '3–5 days', includes: 'Repeat pattern or logo layout; Print-ready file' }),
  addon(PACK, 'Nutrition facts table layout', 500),
  addon(PACK, 'Dieline set-up or adjustment', 800),
  addon(PACK, '3D packaging mockup', 500, { unit: 'piece' }),

  // ----- Illustration & mascots -----
  item(ILLUS, 'illustration', 'Spot illustration: simple', 800, { student: 600, revisions: 2, turnaround: '3–5 days', includes: 'One subject; Flat colors; Transparent PNG' }),
  item(ILLUS, 'illustration', 'Spot illustration: detailed', 1500, { student: 1100, revisions: 2, turnaround: '4–6 days', includes: 'One subject with shading and texture; Transparent PNG' }),
  item(ILLUS, 'illustration', 'Full illustration with background', 2800, { student: 2200, revisions: 3, turnaround: '7–10 days', includes: 'Characters in a full scene; Print size up to A3; PNG + PDF' }),
  item(ILLUS, 'illustration', 'Portrait: 1 person or pet', 1200, { student: 900, revisions: 2, turnaround: '4–6 days', includes: 'From your photo; Simple background; PNG' }),
  item(ILLUS, 'illustration', 'Chibi or sticker-style character', 600, { student: 450, revisions: 2, turnaround: '3–5 days', includes: 'One character; Transparent PNG' }),
  item(ILLUS, 'illustration', 'Character design: one character', 2500, { student: 1900, revisions: 3, turnaround: '5–7 days', includes: '2 concept sketches; Front view; Color palette' }),
  item(ILLUS, 'illustration', 'Mascot design: character + 3 poses', 5500, { student: 4200, revisions: 3, turnaround: '10–14 days', includes: 'Mascot design; 3 poses; Name lettering; PNG + PDF' }),
  item(ILLUS, 'illustration', 'Mascot kit: character sheet, 6 expressions, 3 poses', 9800, { student: 7500, revisions: 4, turnaround: '14–21 days', includes: 'Front, side and back views; 6 expressions; 3 poses; Usage guide' }),
  item(ILLUS, 'illustration', 'Comic strip or illustrated post (up to 4 panels)', 2200, { student: 1700, revisions: 2, turnaround: '5–7 days', includes: 'Script polish; Up to 4 panels; Lettering' }),
  addon(ILLUS, 'Extra person or pet in a portrait', 600),
  addon(ILLUS, 'Extra pose', 800),
  addon(ILLUS, 'Extra expression', 300),
  addon(ILLUS, 'Turnaround sheet (front, side, back)', 1500),
  pct(ILLUS, 'Commercial-use license (products for sale, ads, packaging)', 25, { tagline: 'Personal use is included; this adds commercial use.' }),

  // ----- Print media packages: each tier holds everything in the one below, priced under its items -----
  item(PRINT_PKG, 'other', 'Print Starter', 2800, {
    student: 2100,
    revisions: 2,
    turnaround: '5–7 days',
    tagline: 'The first pieces a business or event needs.',
    includes:
      '3 print designs; Poster or flyer; Bifold brochure (4 panels); Business card (2 sides); 2 concepts per design; 2 revision rounds per item, not transferable between items; First concepts within 3 days; Print-ready PDF with bleed + PNG for sharing',
    notes: 'Items on the price list: ₱3,200 (student ₱2,450).',
  }),
  item(PRINT_PKG, 'other', 'Business Print Kit', 6200, {
    student: 4800,
    revisions: 2,
    turnaround: '7–10 days',
    tagline: 'Marketing print for a shop, office or org.',
    includes:
      '6 print designs; Poster and flyer (2 layouts); Trifold brochure (6 panels); Business card (2 sides); 1-page menu or price list; Certificate (one layout); 2 concepts per design; 2 revision rounds per item, not transferable between items; First concepts within 5 days; Print-ready PDF with bleed + PNG for sharing',
    notes: 'Items on the price list: ₱6,800 (student ₱5,500).',
  }),
  item(PRINT_PKG, 'other', 'Storefront & Menu Kit', 11800, {
    student: 9000,
    revisions: 2,
    turnaround: '10–14 days',
    tagline: 'Menus, menu boards and counter pieces for a shop or café.',
    includes:
      '10 print designs; Everything in the Business Print Kit, with a menu of up to 4 pages; Menu board (wall or counter), ready to print on sintra board; Digital menu screen (TV); Price tags or hang tags; Loyalty or gift card; 3 concepts for menus and menu boards, 2 for the rest; 2 revision rounds per item, not transferable between items; First concepts within 7 days; Mockups of the menu and menu board; Print-ready PDF with bleed',
    notes: 'Items on the price list: ₱13,700 (student ₱12,300).',
  }),
  item(PRINT_PKG, 'other', 'Full Print Collection', 19800, {
    student: 15000,
    revisions: 3,
    turnaround: '14–21 days',
    tagline: 'Every printed piece, with source files and print coordination.',
    includes:
      '16 print designs; Everything in the Storefront & Menu Kit; Letterhead and envelope; Presentation folder (with pocket); 12-month calendar; 8-page catalog or booklet; 5 matching social media graphics; 3 concepts per design; 3 revision rounds per item, not transferable between items; First concepts within 10 days; Editable source files (AI / INDD); Print coordination: business cards, flyers, posters, menu boards and stickers printed by us at our printing prices, and files checked for your printer for the rest',
    notes: 'Items on the price list: ₱24,800, ₱29,760 with the source files (student ₱20,700).',
  }),

  // ----- Print & stationery design -----
  item(STAT, 'other', 'Business card (2 sides)', 600, { student: 450, revisions: 2, turnaround: '2–3 days' }),
  item(STAT, 'other', 'Letterhead + envelope', 900, { student: 700, revisions: 2, turnaround: '3–4 days' }),
  item(STAT, 'other', 'Certificate (one layout)', 600, { student: 450, revisions: 2, turnaround: '2–3 days' }),
  item(STAT, 'other', 'Flyer or poster (A4 / A5)', 800, { student: 600, revisions: 2, turnaround: '3–4 days' }),
  item(STAT, 'other', 'Bifold brochure (4 panels)', 1800, { student: 1400, revisions: 2, turnaround: '4–6 days' }),
  item(STAT, 'other', 'Trifold brochure (6 panels)', 2500, { student: 1900, revisions: 3, turnaround: '5–7 days' }),
  // Posters & flyers (November 30, 2026)
  item(STAT, 'other', 'Poster series (3 matching posters)', 2000, { student: 1500, revisions: 2, turnaround: '4–6 days', includes: '3 posters in one look; A4 to A2; Print-ready PDF' }),
  item(STAT, 'other', 'Leaflet or 1-page handout', 700, { student: 550, revisions: 2, turnaround: '2–4 days' }),
  item(STAT, 'other', 'Rack card (4 × 9 in)', 600, { student: 450, revisions: 2, turnaround: '2–3 days' }),
  item(STAT, 'other', 'Door hanger', 600, { student: 450, revisions: 2, turnaround: '2–3 days' }),
  item(STAT, 'other', 'Postcard (2 sides)', 500, { student: 400, revisions: 2, turnaround: '2–3 days' }),
  // Booklets & publications
  item(STAT, 'other', 'Catalog or booklet (8 pages)', 4000, { student: 3000, revisions: 3, turnaround: '7–10 days', includes: 'Cover and 7 inside pages; Photos and text placed; Print-ready PDF' }),
  addon(STAT, 'Extra catalog or booklet page', 400, { unit: 'piece', student: 300 }),
  item(STAT, 'other', 'Lookbook (up to 12 pages)', 3500, { student: 2700, revisions: 3, turnaround: '7–10 days', includes: 'Cover and inside pages; Product or outfit photos placed; Print-ready PDF' }),
  item(STAT, 'other', 'Presentation folder (with pocket)', 1200, { student: 900, revisions: 2, turnaround: '3–5 days', includes: 'Outside and inside layout; Printer’s dieline' }),
  item(STAT, 'other', 'Notepad', 500, { student: 400, revisions: 2, turnaround: '2–3 days' }),
  item(STAT, 'other', 'Invitation card', 800, { student: 600, revisions: 2, turnaround: '3–4 days' }),
  // Menus, food & retail
  item(STAT, 'other', 'Menu: 1 page', 1500, { revisions: 2, turnaround: '3–5 days', includes: 'Layout of your dishes and prices; Print-ready PDF' }),
  item(STAT, 'other', 'Menu: up to 4 pages', 3500, { revisions: 3, turnaround: '5–7 days', includes: 'Cover and inside pages; Photos placed; Print-ready PDF' }),
  item(STAT, 'other', 'Menu board (wall or counter)', 2500, { revisions: 2, turnaround: '3–5 days', includes: 'Large-format layout; Ready for sintra or tarpaulin' }),
  item(STAT, 'other', 'Digital menu screen (TV)', 1500, { revisions: 2, turnaround: '3–5 days', includes: 'Sized for your TV, landscape or portrait; PNG for a USB or player' }),
  item(STAT, 'other', 'Price tags or hang tags', 400, { revisions: 2, turnaround: '2–3 days', includes: 'Front and back; Hole and cut line' }),
  // Signage & large format
  item(STAT, 'other', 'Signage or storefront', 3000, { revisions: 2, turnaround: '4–6 days', includes: 'Shop sign layout; Mockup on your storefront photo' }),
  item(STAT, 'other', 'Roll-up banner or standee', 1800, { student: 1400, revisions: 2, turnaround: '2–4 days' }),
  item(STAT, 'other', 'Social media graphics: set of 5', 1500, { student: 1100, revisions: 2, turnaround: '3–5 days' }),
  item(STAT, 'other', 'Book cover (front, spine, back)', 4500, { student: 3500, revisions: 3, turnaround: '7–10 days' }),
  item(STAT, 'other', 'Album or single cover art', 2500, { student: 1900, revisions: 3, turnaround: '5–7 days' }),
  item(STAT, 'other', 'Calendar (12 months)', 3500, { student: 2700, revisions: 2, turnaround: '7–10 days' }),
  item(STAT, 'other', 'Resume / CV', 800, { student: 600, revisions: 2, turnaround: '2–3 days' }),
  item(STAT, 'other', 'Gift certificate or loyalty card', 500, { student: 400, revisions: 2, turnaround: '2–3 days' }),
  item(STAT, 'other', 'Photo retouching (per photo)', 150, { unit: 'piece', includes: 'Color, skin and blemish clean-up' }),
  item(STAT, 'other', 'Background removal (per photo)', 60, { unit: 'piece' }),

  // ----- Printing (sticker labels from the POS rate card; the rest by partner shops) -----
  item(PRINT, 'stickers', 'Sticker labels A4: label paper, matte or glossy (food labels)', 60, { unit: 'piece', turnaround: '4–7 days', includes: 'One A4 sheet; Kiss cut', notes: POS_RATES }),
  item(PRINT, 'stickers', 'Sticker labels A4: waterproof vinyl', 80, { unit: 'piece', turnaround: '4–7 days', includes: 'One A4 sheet; Kiss cut', notes: POS_RATES }),
  item(PRINT, 'stickers', 'Sticker labels A4: kraft paper (no white ink)', 50, { unit: 'piece', turnaround: '4–7 days', includes: 'One A4 sheet; Kiss cut', notes: POS_RATES }),
  item(PRINT, 'stickers', 'Sticker labels A4: transparent (clear)', 100, { unit: 'piece', turnaround: '4–7 days', includes: 'One A4 sheet; Kiss cut', notes: POS_RATES }),
  addon(PRINT, 'Die-cut labels (per A4 sheet)', 10, { unit: 'piece', notes: POS_RATES }),
  item(PRINT, 'other', 'Photo paper print A4, glossy', 50, { unit: 'piece', turnaround: '1–2 days', notes: POS_RATES }),
  item(PRINT, 'other', 'Sintra board menu board, 3 mm', 120, { unit: 'sqft', turnaround: '2–4 days', includes: 'Printed sticker on 3 mm sintra; Laminated; Cut to size', notes: PARTNER }),
  item(PRINT, 'other', 'Business cards, matte, 2 sides (min. 100)', 4.5, { unit: 'piece', turnaround: '2–3 days', notes: PARTNER }),
  item(PRINT, 'other', 'Business cards, laminated or textured (min. 100)', 6.5, { unit: 'piece', turnaround: '3–4 days', notes: PARTNER }),
  item(PRINT, 'other', 'Flyers A5, full color (min. 100)', 8, { unit: 'piece', turnaround: '2–3 days', notes: PARTNER }),
  item(PRINT, 'other', 'Flyers A4, full color (min. 50)', 15, { unit: 'piece', turnaround: '2–3 days', notes: PARTNER }),
  item(PRINT, 'other', 'Posters A3, full color', 45, { unit: 'piece', turnaround: '1–2 days', notes: PARTNER }),
  item(PRINT, 'other', 'Certificates on specialty paper', 25, { unit: 'piece', turnaround: '1–2 days', notes: PARTNER }),
  item(PRINT, 'other', 'Menus A4, laminated', 60, { unit: 'piece', turnaround: '1–2 days', notes: PARTNER }),
  addon(PRINT, 'Delivery or installation in Iloilo City (from)', 300),

  // ----- Event & publication campaign -----
  item(EVENT, 'other', 'Digital Campaign Starter', 20800, { student: 16000, revisions: 2, turnaround: '14–18 days', includes: '12 publication materials; 4 flyers / posters; 6-page newsletter; FB cover + DP frame' }),
  item(EVENT, 'other', 'Digital Campaign Expansion', 25800, { student: 20000, revisions: 3, turnaround: '18–24 days', includes: '15 publication materials; 5 flyers; 8-page newsletter; Basic template system' }),
  item(EVENT, 'other', 'Full Digital Media System', 30800, { student: 24000, revisions: 4, turnaround: '24–30 days', includes: '18 publication materials; 6 flyers; 10-page newsletter; Template kit; Mini brand guide' }),
  item(EVENT, 'other', 'Premium Media Campaign', 40800, { student: 32000, revisions: 5, turnaround: '30–40 days', includes: '22 publication materials; 8 flyers; 12-page newsletter; Full layout system; Editable Canva workspace' }),

  // ----- Situation kits (bundles for one moment, about 15% under the items one by one) -----
  item(KITS, 'other', 'Grand Opening Kit', 5500, { revisions: 2, turnaround: '7–10 days', tagline: 'A new shop, café or branch opening.', includes: 'Opening pubmat + 3 countdown posts; Tarpaulin design; FB cover + profile frame; Standee design; 1-page menu or price list' }),
  item(KITS, 'other', 'Food Stall Starter Kit', 6800, { revisions: 2, turnaround: '10–14 days', tagline: 'Everything a new food stall or kiosk needs.', includes: 'Budget logo (2 concepts); Menu board design; Product label or sticker seal; Tarpaulin design; FB page kit (cover, profile, 3 posts)' }),
  item(KITS, 'other', 'Bazaar & Pop-up Vendor Kit', 3800, { revisions: 2, turnaround: '5–7 days', tagline: 'For a booth at a bazaar, art market or pop-up.', includes: 'Booth banner or tarpaulin design; Price list or menu board; QR payment standee; Business card; Sticker seal; 3 promo posts' }),
  item(KITS, 'other', 'Product Launch Kit', 6500, { revisions: 2, turnaround: '7–10 days', tagline: 'Launching a new product or menu item.', includes: 'Launch pubmat + 4 teaser posts; 2 product mockups; Flyer; Standee design; 3 story templates' }),
  item(KITS, 'other', 'Clinic & Small Office Kit', 5800, { revisions: 2, turnaround: '7–10 days', tagline: 'Clinics, law and accounting offices, small practices.', includes: 'Signage design; Business card; Letterhead; Appointment or loyalty card; FB cover' }),
  item(KITS, 'other', 'Corporate Christmas Kit', 4800, { revisions: 2, turnaround: '5–7 days', tagline: 'The office party and client giveaways.', includes: 'Greeting card (print + digital); Giveaway tags + sticker seal; Party tarpaulin; Program; Raffle tickets; 3 holiday posts' }),
  item(KITS, 'other', 'Org Week & Foundation Day Kit', 4500, { student: 3500, revisions: 2, turnaround: '7–10 days', tagline: 'A school or org’s week-long celebration.', includes: 'Event logo; 5 pubmats; Tarpaulin; Shirt design (front + back); Certificate; ID + lanyard template' }),
  item(KITS, 'other', 'Intramurals & Sports Fest Kit', 6800, { student: 5200, revisions: 2, turnaround: '10–14 days', tagline: 'School intramurals and company sports fests.', includes: 'Event logo; Up to 4 team logos; Jersey template in 4 colorways; Tarpaulin; Bracket graphic; Certificate' }),
  item(KITS, 'other', 'Recognition & Graduation Kit', 3800, { student: 2900, revisions: 2, turnaround: '7–10 days', tagline: 'Recognition day, moving up and graduation.', includes: 'Program (up to 8 pages); Certificate; Stage backdrop; Invitation; Congratulations post template' }),
  item(KITS, 'other', 'Seminar & Webinar Kit', 2500, { student: 1900, revisions: 2, turnaround: '3–5 days', tagline: 'A talk, training or webinar.', includes: 'Pubmat; Speaker cards (up to 3); Certificate; Virtual background; Countdown post' }),
  item(KITS, 'other', 'Fun Run & Charity Event Kit', 5500, { student: 4200, revisions: 2, turnaround: '7–10 days', tagline: 'Fun runs, walks and fundraisers.', includes: 'Event logo; Race bib design; Finisher shirt design; Medal design; Tarpaulin + route map; 3 pubmats' }),
  item(KITS, 'other', 'Fiesta & Festival Kit', 9800, { revisions: 3, turnaround: '14–21 days', tagline: 'Town and barangay fiestas, Dinagyang and local festivals.', includes: 'Festival logo; 8 pubmats; Tarpaulin + streamer; Shirt design; Stage backdrop; Program' }),

  // ----- Weddings & celebrations -----
  item(CELEB, 'other', 'Digital invitation (e-vite)', 1500, { revisions: 2, turnaround: '3–5 days', includes: 'Custom design; Post and story sizes; RSVP details' }),
  item(CELEB, 'other', 'Animated e-vite (30–45 s video)', 3500, { revisions: 2, turnaround: '5–7 days', includes: 'Motion invitation; Music; Vertical and square versions' }),
  item(CELEB, 'other', 'Wedding monogram', 1500, { revisions: 3, turnaround: '3–5 days', includes: '2 concepts; Color and one-color versions' }),
  item(CELEB, 'other', 'Invitation suite: invitation, RSVP and details card', 4500, { revisions: 3, turnaround: '7–10 days', includes: 'Custom layout; Entourage page; Print-ready files' }),
  item(CELEB, 'other', 'Wedding stationery set', 9800, { revisions: 3, turnaround: '14–21 days', includes: 'Invitation suite; Monogram; Welcome sign; Seating chart; Program; Menu card; Souvenir tag' }),
  item(CELEB, 'other', 'Debut package', 4500, { revisions: 3, turnaround: '7–10 days', includes: 'Invitation; 18 roses and 18 candles list; Welcome sign; Program; Souvenir tag' }),
  item(CELEB, 'other', 'Christening or birthday package', 2500, { revisions: 2, turnaround: '5–7 days', includes: 'Invitation; Tarpaulin or backdrop; Welcome sign; Souvenir tag' }),
  item(CELEB, 'other', 'Welcome sign or seating chart (per design)', 900, { revisions: 2, turnaround: '3–5 days' }),
  item(CELEB, 'other', 'Souvenir tags or thank-you cards', 500, { revisions: 2, turnaround: '2–3 days' }),
  item(CELEB, 'other', 'LED wall or screen backdrop', 1500, { revisions: 2, turnaround: '3–5 days', includes: 'Still or looping backdrop; Sized for the venue screen' }),
  addon(CELEB, 'Printed invitations 5 × 7 in, textured cardstock (from)', 45, { unit: 'piece', notes: PARTNER }),
  addon(CELEB, 'Envelope with wax seal', 35, { unit: 'piece' }),
  addon(CELEB, 'Vellum overlay', 20, { unit: 'piece' }),
  addon(CELEB, 'Guest name on each invitation', 10, { unit: 'piece' }),

  // ----- Student election campaign -----
  item(ELECT, 'other', 'Standard Candidate Campaign', 4800, { audience: 'student', revisions: 2, turnaround: '4–6 days', includes: 'Campaign logo; Basic branding; Profile + cover; DP frame; 6 posts (template only)' }),
  item(ELECT, 'other', 'Partylist Campaign Kit', 8800, { audience: 'student', revisions: 4, turnaround: '7–14 days', includes: 'Up to 10 candidates; 10 posts; DP frame; Cover; Branding' }),
  item(ELECT, 'other', 'Full Campaign System', 12800, { audience: 'student', revisions: 5, turnaround: '14–21 days', includes: 'Up to 20 candidates; Full campaign branding; Individual + party DP frames' }),

  // ----- Tournament / sports event -----
  item(TOUR, 'other', 'Tournament Brand Kit', 15800, { revisions: 3, turnaround: '1–1.5 weeks', includes: '3 logo concepts; Logo variations; Colors and type; Guidelines; 5 social templates' }),
  item(TOUR, 'other', 'Complete Tournament Package', 29800, { revisions: 3, turnaround: '2–3 weeks', includes: 'Brand Kit; Registration and officials uniforms; Tarpaulin; Medal; Entrance arch; Certificate' }),
  item(TOUR, 'other', 'Complete Tournament Package (loaded)', 38800, { revisions: 3, turnaround: '2.5–3.5 weeks', includes: 'Complete package; Poster; Bracket graphic; Accreditation IDs + lanyard; Stage backdrop' }),
  addon(TOUR, 'Accreditation IDs + lanyard', 2500),
  addon(TOUR, 'Certificate', 1500),
  addon(TOUR, 'Poster', 1500),
  addon(TOUR, 'Bracket & schedule', 2000),
  addon(TOUR, 'Stage backdrop', 3500),
  addon(TOUR, 'Jersey (per design)', 1500, { unit: 'piece' }),
  addon(TOUR, 'Standee', 1200),
  addon(TOUR, 'Wayfinding set', 2500),
  addon(TOUR, 'Animated event logo', 5000),
  addon(TOUR, 'Live-stream overlays', 6000),
  addon(TOUR, 'Hype video', 4000),
  addon(TOUR, 'Souvenir program (from)', 8000),
  addon(TOUR, 'Sponsorship deck', 5000),

  // ----- Yearbook -----
  item(YB, 'other', 'Basic Yearbook Template', 15800, { revisions: 2, turnaround: '14–18 days', includes: 'Illustrated cover (1 concept); 8 interior templates; Editable InDesign file' }),
  item(YB, 'other', 'Standard Yearbook Template', 20800, { revisions: 3, turnaround: '18–24 days', includes: 'Illustrated cover (2 concepts); 10 templates; Master pages; Asset folder' }),
  item(YB, 'other', 'Premium Yearbook Template', 28800, { revisions: 4, turnaround: '24–30 days', includes: 'Custom cover (2 concepts); 12 templates; Grid + type system; Basic style guide' }),
  item(YB, 'other', 'Signature Yearbook Template', 40800, { revisions: 5, turnaround: '30–40 days', includes: 'Premium cover (3 concepts); 14 templates; Editable cover art; Yearbook brand guide; Ready for future batches' }),

  // ----- Research & academic visuals (design of the client's own content) -----
  item(RESEARCH, 'other', 'Research poster (A1 to 3 × 4 ft)', 1800, { student: 1200, revisions: 2, turnaround: '3–5 days', includes: 'Layout of your final content; Charts and figures placed; School logos; Print-ready PDF' }),
  item(RESEARCH, 'other', 'Conference poster + 1-page handout', 2500, { student: 1800, revisions: 2, turnaround: '4–6 days', includes: 'Poster and matching handout; Print-ready PDFs' }),
  item(RESEARCH, 'other', 'Infographic: one page', 1500, { student: 1000, revisions: 2, turnaround: '3–5 days', includes: 'Your findings as a visual summary; PNG + PDF' }),
  item(RESEARCH, 'other', 'Graphical abstract', 900, { student: 650, revisions: 2, turnaround: '2–3 days', includes: 'Journal-ready size; PNG + TIFF' }),
  item(RESEARCH, 'other', 'Defense or presentation slides (up to 20)', 2500, { student: 1800, revisions: 2, turnaround: '4–6 days', includes: 'Slide master; Up to 20 slides; Charts redrawn; PPTX + PDF' }),
  item(RESEARCH, 'other', 'Chart or figure redraw', 250, { student: 180, unit: 'piece', turnaround: '1–2 days' }),
  item(RESEARCH, 'other', 'Thesis cover or title page', 500, { student: 350, revisions: 2, turnaround: '1–2 days' }),
  item(RESEARCH, 'other', 'Colloquium program or abstract booklet (up to 16 pages)', 4500, { student: 3500, revisions: 2, turnaround: '7–10 days', includes: 'Cover; Program; Abstracts laid out; Print-ready PDF' }),
  // Academic commissions (catalog version 3): brochures, other slides, reviewers, capstone logos and a defense kit.
  item(RESEARCH, 'other', 'Research or thesis brochure (trifold)', 2500, { student: 1700, revisions: 2, turnaround: '4–6 days', includes: 'Six panels of your study; Charts and photos placed; QR code to the full paper; Print-ready PDF' }),
  item(RESEARCH, 'other', 'Proposal or title defense slides (up to 12)', 1800, { student: 1200, revisions: 2, turnaround: '3–5 days', includes: 'Slide master; Up to 12 slides; Charts redrawn; PPTX + PDF' }),
  item(RESEARCH, 'other', 'Class report slides (up to 15)', 1200, { student: 800, revisions: 2, turnaround: '2–3 days', includes: 'Designed from your outline; Up to 15 slides; Icons and simple charts; PPTX + PDF' }),
  item(RESEARCH, 'other', 'Lecture slides for teachers (up to 30)', 3500, { revisions: 2, turnaround: '5–7 days', includes: 'Lesson slide template; Up to 30 slides; Diagrams redrawn; PowerPoint or Google Slides' }),
  item(RESEARCH, 'other', 'Slide template for a class, org or department', 1800, { student: 1200, revisions: 2, turnaround: '3–5 days', includes: 'Master + 8 layouts; Your school or org colors; PowerPoint, Google Slides or Canva' }),
  item(RESEARCH, 'other', 'Reviewer or handout layout (up to 10 pages)', 1500, { student: 1000, revisions: 2, turnaround: '3–5 days', includes: 'Clean layout of your notes; Headings, tables and diagrams; Print-ready PDF' }),
  item(RESEARCH, 'other', 'Capstone or thesis project logo', 1200, { student: 800, revisions: 2, turnaround: '3–5 days', includes: '2 concepts; For your system, app or study; PNG + SVG' }),
  item(RESEARCH, 'other', 'Thesis Defense Kit: slides, poster and brochure', 5800, {
    student: 3900,
    revisions: 2,
    turnaround: '7–10 days',
    tagline: 'One look across everything for the defense.',
    includes: 'Defense slides (up to 20); Research poster (A1 to 3 × 4 ft); Trifold research brochure',
  }),
  addon(RESEARCH, 'Extra slide', 100, { unit: 'piece' }),

  // ----- Academic workbook -----
  item(WB, 'other', 'Essential Workbook', 28000, { revisions: 2, turnaround: '3–4 weeks', includes: 'Logo design (2 concepts); Basic branding system; 30–40 page workbook layout; Cover + inside pages; Graphic illustrations; Teaching guide (answer key); Print-ready PDF' }),
  item(WB, 'other', 'Standard Educational', 38000, { revisions: 3, turnaround: '5–6 weeks', includes: 'Logo design (3 concepts); Full academic branding system; 40–50 page layout; Section dividers; Print-ready + digital PDF; Editable source files' }),
  item(WB, 'other', 'Premium Educational', 48000, { revisions: 4, turnaround: '7–9 weeks', includes: 'Standard + animated logo; Custom icon set; 50–70 pages; Illustration set; Interactive PDF; Style guide; Printer coordination' }),

  // ----- Storybooks -----
  item(STORY, 'illustration', 'Mini Storybook (5–6 pages)', 5500, { revisions: 2, notes: 'Minimalist style: ₱3,500.' }),
  item(STORY, 'illustration', 'Standard Storybook (8–12 pages)', 10800, { revisions: 3, notes: 'Minimalist style: ₱6,800.' }),
  item(STORY, 'illustration', 'Premium Storybook (16–24 pages)', 18800, { revisions: 4, notes: 'Minimalist style: ₱12,800.' }),
  item(STORY, 'illustration', 'Signature Storybook (24–32+ pages)', 32800, { revisions: 5, notes: 'Minimalist style: ₱22,800.' }),
  item(STORY, 'illustration', 'Mini Storybook, minimalist', 3500, { revisions: 2 }),
  item(STORY, 'illustration', 'Standard Storybook, minimalist', 6800, { revisions: 3 }),
  item(STORY, 'illustration', 'Premium Storybook, minimalist', 12800, { revisions: 4 }),
  item(STORY, 'illustration', 'Signature Storybook, minimalist', 22800, { revisions: 5 }),
  addon(STORY, 'Extra 2-page spread', 1000, { notes: 'Minimalist: ₱700.' }),
  addon(STORY, 'Extra character', 700, { notes: 'Minimalist: ₱500.' }),
  addon(STORY, 'Extra illustration', 500, { notes: 'Minimalist: ₱350.' }),
  addon(STORY, 'E-commerce cover', 1200),
  addon(STORY, 'Interactive PDF', 2000),
  addon(STORY, 'Read-along video', 3500),
  addon(STORY, 'Book trailer', 4500),
  addon(STORY, 'Printer coordination', 2000),

  item(ANIM, 'motion', 'Mini Animated Storybook (5–7 min)', 12800, { student: 9800, revisions: 2, turnaround: '2–3 weeks' }),
  item(ANIM, 'motion', 'Standard Animated Storybook (7–10 min)', 22800, { student: 17800, revisions: 3, turnaround: '3–5 weeks' }),
  item(ANIM, 'motion', 'Premium Animated Storybook (10–15 min)', 38800, { student: 30800, revisions: 4, turnaround: '5–8 weeks' }),
  item(ANIM, 'motion', 'Signature Animated Storybook (15+ min)', 58800, { student: 46800, revisions: 5, turnaround: '8–12 weeks' }),
  addon(ANIM, 'Extra minute', 1800),
  addon(ANIM, 'Extra subtitle language', 1000),
  addon(ANIM, 'Lip-sync upgrade (from)', 3000),
  addon(ANIM, 'Teaser cut', 3500),
  addon(ANIM, 'Vertical 9:16 version', 2500),

  // ----- Accreditation booklet -----
  item(BOOK, 'other', 'Essential Booklet (20–24 pages)', 18000, { revisions: 2, turnaround: '2–3 weeks', includes: 'Layout system; Covers; Section dividers; Spot illustrations; Simple tables; InDesign file' }),
  item(BOOK, 'other', 'Standard Booklet (24–28 pages)', 26000, { revisions: 3, turnaround: '3–5 weeks', includes: 'Themed dividers; Custom spot illustrations; Icon set; Infographics; InDesign file' }),
  item(BOOK, 'other', 'Premium Booklet (28–30 pages)', 36000, { revisions: 4, turnaround: '5–7 weeks', includes: 'Feature illustrations; Advanced data visuals; Illustrated cover; Photo styling; Mini style guide; InDesign file' }),
  item(BOOK, 'other', 'Signature Booklet (30+ pages)', 50000, { revisions: 5, turnaround: '7–10 weeks', includes: 'Full visual system; Custom cover + endpapers; Data-visualization suite; Style guide; Printer coordination; InDesign file' }),
  addon(BOOK, 'Extra 2-page spread', 1200),
  addon(BOOK, 'Feature illustration', 1500),
  addon(BOOK, 'Spot illustration / icon', 500),
  addon(BOOK, 'Infographic set', 2000),
  addon(BOOK, 'Photo retouching (per 10 photos)', 1500),
  addon(BOOK, 'Clickable PDF', 2500),

  // ----- Institutional branding (universities and offices) -----
  item(INST, 'branding', 'Institutional Professional Branding', 12800, { revisions: 3, turnaround: '12–18 days', includes: '3 concepts; Primary + secondary logo; Palette; Mini brand board; Basic guide; Social kit' }),
  item(INST, 'branding', 'Institutional Complete Branding', 16800, { revisions: 3, turnaround: '14–21 days', includes: 'Professional + 2 templates; Simple style guide; Business card; Letterhead' }),
  item(INST, 'branding', 'Institutional Premium Branding', 24800, { revisions: 4, turnaround: '21–30 days', includes: 'Professional + full style guide; Up to 5 merch designs; 3 templates' }),
  item(INST, 'branding', 'Institutional Elite Branding', 38800, { revisions: 5, turnaround: '30–40 days', includes: 'Premium + 5 templates; Certificate; PowerPoint; Packaging; Tarpaulin; Priority support' }),

  // ----- Government & LGU (paid after delivery, inspection and acceptance) -----
  item(GOV, 'other', 'IEC material: flyer or brochure', 1800, { revisions: 3, turnaround: '5–7 days', includes: 'Layout of your approved text; English, Filipino or Hiligaynon; Print-ready PDF' }),
  item(GOV, 'other', 'IEC set: brochure, poster and 3 social cards', 5500, { revisions: 3, turnaround: '7–10 days', includes: 'Matching set; Office seal and required logos; Print and web files' }),
  item(GOV, 'other', 'Streamers and tarpaulins (3 sizes)', 1800, { revisions: 2, turnaround: '3–5 days', includes: 'One design in 3 sizes; Print-ready files' }),
  item(GOV, 'other', 'Program or event branding kit', 12800, { revisions: 3, turnaround: '14–21 days', includes: 'Event logo; 5 pubmats; Tarpaulin; Stage backdrop; Certificate; ID' }),
  item(GOV, 'other', 'Citizen’s Charter layout', 3500, { revisions: 3, turnaround: '5–7 days', tagline: 'Under the Ease of Doing Business Act (RA 11032).', includes: 'Services, steps and fees from your approved text; Large-format print file' }),
  item(GOV, 'illustration', 'Tourism or town map (illustrated)', 8500, { revisions: 3, turnaround: '21–30 days', includes: 'Landmarks and attractions; Roads and barangays; Legend; Print + web versions' }),
  item(GOV, 'other', 'Annual or accomplishment report (up to 24 pages)', 18000, { revisions: 3, turnaround: '21–30 days', includes: 'Layout and infographics; Photos placed; Print-ready + web PDF' }),
  item(GOV, 'other', 'Signage and wayfinding set (up to 10 signs)', 9800, { revisions: 3, turnaround: '14–21 days', includes: 'Sign system; Directional and room signs; Install-ready files' }),
  item(GOV, 'other', 'Announcement cards for social media (set of 10)', 3500, { revisions: 2, turnaround: '5–7 days', includes: '10 cards on one template; Editable Canva copy' }),
  item(GOV, 'other', 'Infographic report (one page)', 1800, { revisions: 2, turnaround: '3–5 days' }),
  addon(GOV, 'Same material in another language', 500, { unit: 'piece', tagline: 'Translated text supplied by the office.' }),

  // ----- Presentations & company profiles -----
  item(DECK, 'other', 'Presentation template (master + 10 layouts)', 3500, { revisions: 2, turnaround: '5–7 days', includes: 'Slide master; 10 layouts; Icon and chart styles; PowerPoint or Google Slides' }),
  item(DECK, 'other', 'Pitch deck (up to 12 slides)', 5500, { revisions: 3, turnaround: '7–10 days', includes: 'Story outline; Up to 12 designed slides; Charts; PDF + editable file' }),
  item(DECK, 'other', 'Pitch deck (up to 20 slides)', 8500, { revisions: 3, turnaround: '10–14 days', includes: 'Story outline; Up to 20 designed slides; Charts; PDF + editable file' }),
  item(DECK, 'other', 'Company profile (up to 8 pages)', 6500, { revisions: 3, turnaround: '7–10 days', includes: 'Cover; About, services, clients and contact pages; Print + web PDF' }),
  item(DECK, 'other', 'Company profile (up to 16 pages)', 11500, { revisions: 3, turnaround: '14–21 days', includes: 'Everything in 8 pages; Case studies; Infographics; Print + web PDF' }),
  item(DECK, 'other', 'Capability statement or one-pager', 1800, { revisions: 2, turnaround: '3–5 days' }),
  item(DECK, 'other', 'Product catalog (up to 12 pages)', 7500, { revisions: 3, turnaround: '10–14 days', includes: 'Product grid system; Photos placed; Price pages; Print + web PDF' }),
  addon(DECK, 'Extra slide or page', 350, { unit: 'piece' }),
  addon(DECK, 'Copywriting (per slide or page, from)', 300, { unit: 'piece' }),
  addon(DECK, 'Custom icon set (10 icons)', 1500),
  addon(DECK, 'Chart or data visual', 300, { unit: 'piece' }),

  // ----- Web design -----
  item(WEB, 'web', 'Landing Page (one-pager)', 9000, { revisions: 2, turnaround: '7–12 days', includes: 'Up to 5 sections; Mobile-responsive; Contact form; Basic SEO' }),
  item(WEB, 'web', 'Starter Website', 16000, { revisions: 3, turnaround: '12–18 days', includes: 'Up to 3 pages; Custom layout; Contact form; Google Maps; Basic SEO' }),
  item(WEB, 'web', 'Business Website', 26000, { revisions: 4, turnaround: '18–25 days', includes: 'Up to 5 pages; Inquiry forms; SEO setup; Maps + social links' }),
  item(WEB, 'web', 'Professional Website', 42000, { revisions: 5, turnaround: '25–35 days', includes: 'Up to 8 pages; Blog / CMS; Interactive elements; Analytics' }),
  item(WEB, 'web', 'E-Commerce / Online Store', 58000, { revisions: 5, turnaround: '35–50 days', includes: 'Up to 30 products; Cart + checkout; GCash / PayMongo / card; Order dashboard' }),
  addon(WEB, 'Extra page', 2500, { unit: 'piece' }),
  addon(WEB, 'Copywriting (per page, from)', 800, { unit: 'piece' }),
  addon(WEB, '10 more product uploads', 1500),
  addon(WEB, 'Website maintenance (from)', 2500, { unit: 'month' }),

  // ----- Motion graphics -----
  item(MOTION, 'motion', 'Starter Motion', 2500, { revisions: 2, includes: '2–3 seconds; Basic logo animation; MP4 1080p' }),
  item(MOTION, 'motion', 'Essential Motion', 3500, { revisions: 2, includes: '2–3 seconds; Concept + storyboard; Transparent MOV' }),
  item(MOTION, 'motion', 'Professional Motion', 5500, { revisions: 3, includes: '3–5 seconds; Custom illustrations; Motion type; Social versions' }),
  item(MOTION, 'motion', 'Brand Story Motion', 7500, { revisions: 4, includes: '5–6 seconds; Up to 3 concepts; 1080p + 4K' }),
  item(MOTION, 'motion', 'Signature Motion', 10000, { revisions: 5, includes: '6–8 seconds; Premium illustration + sound; Intro & outro versions' }),
  item(MOTION, 'motion', 'Motion Branding Suite', 15000, { revisions: 5, includes: 'Intro (5–8 sec); Outro; Logo reveal; Title card; End card; Lower thirds' }),
  addon(MOTION, 'Extra scene', 800),
  addon(MOTION, 'Extra illustration', 750),
  addon(MOTION, 'Extra aspect ratio', 750),
  addon(MOTION, 'Extra storyboard frame', 250),

  // ----- Video (edited from the client's footage and photos) -----
  item(VIDEO, 'motion', 'Short-form reel edit (up to 60 s)', 1200, { student: 900, revisions: 2, turnaround: '2–3 days', includes: 'From your footage; Captions; Music; Vertical 9:16' }),
  item(VIDEO, 'motion', 'Reels pack: 4 edits', 4200, { student: 3200, revisions: 2, turnaround: '5–7 days', includes: '4 reels up to 60 s; Captions; Music; Cover frames' }),
  item(VIDEO, 'motion', 'Event highlights video (2–3 min)', 4500, { student: 3500, revisions: 2, turnaround: '5–7 days', includes: 'From your footage; Music; Titles; 16:9 + 9:16 cut' }),
  item(VIDEO, 'motion', 'AVP / audio-visual presentation (3–5 min)', 6500, { student: 5000, revisions: 3, turnaround: '7–10 days', includes: 'Script polish; Motion titles; Music; Voiceover placed' }),
  item(VIDEO, 'motion', 'Promotional or corporate video (1–2 min)', 9800, { revisions: 3, turnaround: '10–14 days', includes: 'Editing; Motion graphics; Music; Subtitles' }),
  item(VIDEO, 'motion', 'Testimonial or interview edit (up to 3 min)', 3500, { student: 2700, revisions: 2, turnaround: '4–6 days', includes: 'Cuts; Lower thirds; Subtitles; Music' }),
  item(VIDEO, 'motion', 'Tribute or photo montage (up to 5 min)', 2500, { student: 1900, revisions: 2, turnaround: '4–6 days', includes: 'From your photos and clips; Music; Titles' }),
  item(VIDEO, 'motion', 'YouTube video edit (up to 10 min)', 3800, { student: 2900, revisions: 2, turnaround: '4–6 days', includes: 'Cuts; Titles; Music; Thumbnail' }),
  addon(VIDEO, 'Subtitles (per video, up to 5 min)', 500),
  addon(VIDEO, 'Extra minute of edited video', 800, { unit: 'piece' }),
  addon(VIDEO, 'Color grading', 800),
  addon(VIDEO, 'Voiceover (per minute)', 600, { unit: 'piece' }),
  addon(VIDEO, 'Video thumbnail', 300, { unit: 'piece' }),

  // ----- Isometric maps -----
  item(MAP, 'illustration', 'Key Landmarks Map', 1800, { revisions: 2, turnaround: '7–10 days', includes: 'Selected buildings (up to 6); Roads and greenery; 1 custom character; Labels' }),
  item(MAP, 'illustration', 'Complete Campus / Area Map', 2800, { revisions: 3, turnaround: '14–18 days', includes: 'Every building in the area; Full grounds detail; Full labels; Legend; Large-format ready', notes: 'Bigger areas: medium ₱4,500 · large campus ₱6,500+.' }),
  addon(MAP, 'Extra character', 400),
  addon(MAP, 'Extra building', 200),
  addon(MAP, 'Animated version', 1500),
  addon(MAP, 'Extra size / orientation', 500),

  // ----- Design training -----
  item(TRAIN, 'other', 'Essential Design Training', 9000, { unit: 'participant', turnaround: '3 days · 21 hours', includes: 'Illustrator + InDesign fundamentals; Hands-on exercises; Certificate' }),
  item(TRAIN, 'other', 'Professional Design Workflow Training', 12500, { unit: 'participant', turnaround: '4 days · 28 hours', includes: 'Essential + real project exercises; Branding & layout workflow; Print prep; Critiques' }),

  // ----- Standard add-ons (every contract) -----
  pct(ADDONS, 'Extra revision round', 15, { tagline: 'Per round beyond what is included.' }),
  pct(ADDONS, 'Editable source files (AI / PSD / SVG / INDD)', 20),
  pct(ADDONS, 'Rush (3–5 day turnaround)', 25),
  addon(ADDONS, 'Brand mascot design', 3000),
  addon(ADDONS, '5 extra social media templates', 1500),
  addon(ADDONS, 'PowerPoint / presentation template', 3000),
  addon(ADDONS, 'Advanced logo animation', 5000),
  addon(ADDONS, '3D logo', 2500),
  addon(ADDONS, 'Tarpaulin / banner design', 1200),
  addon(ADDONS, 'Extra static post (SMM)', 450, { unit: 'piece' }),
  addon(ADDONS, 'Extra reel (SMM)', 1000, { unit: 'piece' }),
  addon(ADDONS, 'Ads management (SMM)', 5000, { unit: 'month', tagline: 'Ad budget is paid by the client, directly to Meta. Covers up to ₱20,000 ad spend a month.' }),

  // ----- Ownership and buy-out (on the full package price, before discounts) -----
  pct(OWNERSHIP, 'Full IP ownership transfer', 35),
  pct(OWNERSHIP, 'NDA / no portfolio display', 15, { notes: 'Or a flat ₱2,000–3,000 on small projects.' }),
  pct(OWNERSHIP, 'Full buy-out (source files + IP + NDA)', 60),
];

/**
 * Current catalog version; bump when SEED_PACKAGES changes in a way devices should pick up.
 * 1 = the October 2026 price list and the 13 v1.0 contract templates.
 * 2 = November 2026: twelve new sections (retainer, merch production, packaging, illustration, stationery,
 *     printing, situation kits, celebrations, research, government, presentations, video), 8 more
 *     templates, and the sticker design prices of the POS rate card.
 * 3 = academic commissions: brochures, report, proposal and lecture slides, slide templates, reviewers,
 *     capstone logos and a thesis defense kit; the research template becomes Academic & Thesis Visuals.
 * 4 = November 2026 sticker illustration prices: ₱130 simple and ₱250 detailed a design, sets saving the same.
 * 5 = November 30, 2026: merch packages (4 tiers), event & fan and desk & everyday merch, print media
 *     packages (4 tiers), posters, booklets, food & retail and large-format items, higher large-format
 *     design prices, and the Print Media Design Agreement.
 * 6 = December 2026: social media ads design (4 packages, 2 monthly refresh plans, single ads), ads &
 *     management plans by account (1 to 4), sticker & pin packages and print merch, ads management
 *     ₱5,000 a month, a pin design priced like a sticker design, and three agreements for them.
 * 7 = December 2026: what the studio doesn't make or offer is retired (tarpaulin, signage, acrylic, banner
 *     and PVC ID printing; table tent, placemat, shelf talker, window decal, wayfinding, billboard, mural
 *     and vehicle wrap design; enamel pins, acrylic, ID laces, shirts, totes, mugs, tumblers, notebooks and
 *     patches made to order), and the print media packages hold only what the studio designs and prints.
 * 8 = December 2026: button pins made to order match the sticker & pin contract (from 10 pins at ₱35, ₱30
 *     and ₱25; ₱25, ₱20 and ₱15 each from 100), and the 25 mm size is retired.
 * 9 = December 2026, the Sticker & Pins rate card 2026: button pins in five bands by the pins of one size
 *     (₱35 → ₱25 for 58 mm), art prints by size and stock, waterproof vinyl labels ₱80, the sheet discount
 *     at 5–25% off the sheet price, and the sticker & pin package totals worked out again.
 */
export const CATALOG_VERSION = 9;

/**
 * Prices changed by a catalog version. A device takes the new price only where the old one is still in
 * place, so edits stay. `field` is the price that changes (the business price unless it says student).
 */
export const PRICE_CHANGES: { version: number; id: string; field?: 'price' | 'studentPrice'; from: number; to: number }[] = [
  { version: 2, id: 'cat-merch-sticker-detailed', from: toCents(250), to: toCents(220) },
  { version: 2, id: 'cat-merch-stickers-2-designs-detailed', from: toCents(450), to: toCents(390) },
  { version: 2, id: 'cat-merch-stickers-5-designs-detailed', from: toCents(1100), to: toCents(950) },
  { version: 2, id: 'cat-merch-stickers-10-designs-detailed', from: toCents(2000), to: toCents(1700) },
  ...([
    ['sticker-small-simple', 100, 130], ['stickers-2-designs-small', 180, 240], ['stickers-5-designs-small', 450, 600], ['stickers-10-designs-small', 850, 1150],
    ['sticker-detailed', 220, 250], ['stickers-2-designs-detailed', 390, 450], ['stickers-5-designs-detailed', 950, 1100], ['stickers-10-designs-detailed', 1700, 2000],
  ] as const).map(([id, from, to]) => ({ version: 4, id: `cat-merch-${id}`, from: toCents(from), to: toCents(to) })),
  // Version 5: large-format design costs more.
  ...([
    ['print-and-stationery-design-menu-board-wall-or-counter', 1800, 2500],
    ['print-and-stationery-design-signage-or-storefront', 2000, 3000],
    ['print-and-stationery-design-roll-up-banner-or-standee', 1200, 1800],
    ['merch-tarpaulin-standard-event', 500, 800],
    ['merch-tarpaulin-large-detailed', 900, 1500],
    ['add-ons-tarpaulin-banner-design', 800, 1200],
  ] as const).map(([id, from, to]) => ({ version: 5, id: `cat-${id}`, from: toCents(from), to: toCents(to) })),
  { version: 5, id: 'cat-print-and-stationery-design-roll-up-banner-or-standee', field: 'studentPrice', from: toCents(900), to: toCents(1400) },
  // Version 6: ads management covers more work; a pin design costs the same as a sticker design.
  { version: 6, id: 'cat-add-ons-ads-management-smm', from: toCents(2500), to: toCents(5000) },
  { version: 6, id: 'cat-merch-button-pin-simple', from: toCents(100), to: toCents(130) },
  // Version 8: button pins made to order at the studio's own bulk prices, as in the sticker & pin contract.
  ...([
    ['58', 28, 25],
    ['44', 22, 20],
    ['32', 18, 15],
  ] as const).map(([mm, from, to]) => ({ version: 8, id: `cat-merch-production-button-pins-${mm}-mm-100-pcs`, from: toCents(from), to: toCents(to) })),
  // Version 9: waterproof vinyl labels at the rate card's ₱80.
  { version: 9, id: 'cat-printing-sticker-labels-a4-waterproof-vinyl', from: toCents(60), to: toCents(80) },
];

/** The id an item of the price list gets from its section and name. */
const idOf = (category: string, name: string) => `cat-${slug(category)}-${slug(name)}`;

/** Items a catalog version takes off the price list: archived on devices that have them (old quotes still open), whatever was edited. */
export const RETIRED: { version: number; ids: string[] }[] = [
  {
    version: 7,
    ids: [
      ...[
        'Tarpaulin, 13 oz',
        'Sintra board signage, 5 mm',
        'Acrylic sign with print (from)',
        'Roll-up banner 2 × 5 ft (print + stand)',
        'X-banner 2 × 5 ft (print + stand)',
        'PVC ID cards, 2 sides',
      ].map((n) => idOf(PRINT, n)),
      ...[
        'Table tent',
        'Placemat',
        'Shelf talker or wobbler',
        'Window decal',
        'Wayfinding sign set (5 signs)',
        'Billboard',
        'Wall mural or wall graphics',
        'Vehicle wrap',
      ].map((n) => idOf(STAT, n)),
      ...[
        'Enamel pins, soft enamel up to 1.25 in (50–99 pcs)',
        'Enamel pins, soft enamel up to 1.25 in (100+ pcs)',
        'Acrylic keychains 2 in, double-sided (20–49 pcs)',
        'Acrylic keychains 2 in, double-sided (50+ pcs)',
        'Acrylic shaker keychains (20+ pcs)',
        'Acrylic standees 4–5 in (10+ pcs)',
        'ID laces, full-color sublimation (50–99 pcs)',
        'ID laces, full-color sublimation (100+ pcs)',
        'Shirts + DTF print, front (12–49 pcs)',
        'Shirts + DTF print, front and back (12–49 pcs)',
        'Shirts + DTF print, front (50+ pcs)',
        'Full sublimation shirts, dri-fit (12+ pcs)',
        'Shirt size 2XL and up',
        'Canvas tote bags + print (20+ pcs)',
        'Sublimation mugs 11 oz, full wrap (12+ pcs)',
        'Tumblers with print, 20 oz (12+ pcs)',
        'Notebooks A5 with custom cover (20+ pcs)',
        'Embroidered patches up to 3 in (50+ pcs)',
      ].map((n) => idOf(MAKE, n)),
    ],
  },
  {
    version: 8,
    ids: ['Button pins 58 mm (20–99 pcs)', 'Button pins 44 mm (20–99 pcs)', 'Button pins 32 mm (20–99 pcs)', 'Button pins 25 mm (20–99 pcs)', 'Button pins 25 mm (100+ pcs)'].map((n) => idOf(MAKE, n)),
  },
  {
    // The pin rows of two price bands give way to the rate card's five; the two art print rows to its sizes and stocks.
    version: 9,
    ids: [
      ...['58', '44', '32'].flatMap((mm) => [`Button pin ${mm} mm (min. 10)`, `Button pin ${mm} mm, bulk (100 or more)`]).map((n) => idOf(STICK, n)),
      ...['58', '44', '32'].flatMap((mm) => [`Button pins ${mm} mm (10–99 pcs)`, `Button pins ${mm} mm (100+ pcs)`]).map((n) => idOf(MAKE, n)),
      ...['Art prints A5', 'Art prints A4'].map((n) => idOf(MAKE, n)),
    ],
  },
];

/** The print media packages as versions 5 and 6 shipped them, with tarpaulins, signage and roll-up banners. */
const PRINT_PKG_V6: Record<string, { tagline?: string; includes: string; notes: string }> = {
  'Business Print Kit': {
    includes:
      '6 print designs; Poster and flyer (2 layouts); Trifold brochure (6 panels); Business card (2 sides); 1-page menu or price list; Roll-up banner or standee; 2 concepts per design; 2 revision rounds per item, not transferable between items; First concepts within 5 days; Print-ready PDF with bleed + PNG for sharing',
    notes: 'Items on the price list: ₱8,000 (student ₱6,450).',
  },
  'Storefront & Menu Kit': {
    tagline: 'Menus, signage and large format for a storefront.',
    includes:
      '10 print designs; Everything in the Business Print Kit, with a menu of up to 4 pages; Menu board (wall or counter); Storefront signage; Tarpaulin or banner; Loyalty or gift card; 3 concepts for menus and signage, 2 for the rest; 2 revision rounds per item, not transferable between items; First concepts within 7 days; Mockups on your storefront photos; Print-ready PDF with bleed',
    notes: 'Items on the price list: ₱17,200 since the large-format raise. Check this price.',
  },
  'Full Print Collection': {
    includes:
      '16 print designs; Everything in the Storefront & Menu Kit; Letterhead and envelope; Certificate; 12-month calendar; 8-page catalog or booklet; 5 matching social media graphics; 3 concepts per design; 3 revision rounds per item, not transferable between items; First concepts within 10 days; Editable source files (AI / INDD); Print coordination with our partner shop: quotes and proof checks',
    notes: 'Items on the price list: ₱27,700, ₱33,200 with the source files, since the large-format raise. Check this price.',
  },
};

/**
 * What a package says (contents, line, notes) changed by a catalog version: a device takes the new text
 * only where the old one is still in place, so the studio's own wording stays.
 */
export const PACKAGE_CHANGES: { version: number; id: string; field: 'includes' | 'tagline' | 'notes' | 'turnaround'; from: string | string[]; to: string | string[] }[] = [
  ...Object.entries(PRINT_PKG_V6).flatMap(([name, old]) => {
    const now = SEED_PACKAGES.find((p) => p.id === idOf(PRINT_PKG, name))!;
    return [
      { version: 7, id: now.id, field: 'includes' as const, from: old.includes.split(/\s*;\s*/).filter(Boolean), to: now.includes },
      { version: 7, id: now.id, field: 'notes' as const, from: old.notes, to: now.notes },
      ...(old.tagline ? [{ version: 7, id: now.id, field: 'tagline' as const, from: old.tagline, to: now.tagline }] : []),
    ];
  }),
  // Version 8: bulk button pins are ready as fast as in the sticker & pin contract.
  ...['58', '44', '32'].map((mm) => ({ version: 8, id: idOf(MAKE, `Button pins ${mm} mm (100+ pcs)`), field: 'turnaround' as const, from: '5–7 working days', to: '3–5 days' })),
  // Version 9: the sticker & pin packages and the sheet note at the rate card's discounts and pin bands.
  ...(
    [
      ['Sticker Starter', 'notes', 'Items on the price list: ₱1,522.50 (15 sheets with the 5% volume discount).'],
      ['Sticker & Pin Pack', 'notes', 'Items on the price list: ₱3,442 (20 sheets with the 6% volume discount).'],
      ['Org Merch Kit', 'notes', 'Items on the price list: ₱6,684 (30 sheets with the 8% volume discount).'],
      ['Merch Booth Kit', 'notes', 'Items on the price list: ₱11,395 (50 sheets with the 15% volume discount, pins at the bulk price).'],
    ] as const
  ).map(([name, field, from]) => {
    const now = SEED_PACKAGES.find((p) => p.id === idOf(STICK_PKG, name))!;
    return { version: 9, id: now.id, field, from, to: now[field] };
  }),
  (() => {
    const now = SEED_PACKAGES.find((p) => p.id === idOf(STICK_PKG, 'Merch Booth Kit'))!;
    return { version: 9, id: now.id, field: 'includes' as const, from: now.includes.map((x) => x.replace('(51–100 rate)', '(bulk price)')), to: now.includes };
  })(),
  (() => {
    const now = SEED_PACKAGES.find((p) => p.id === idOf(STICK, 'Sticker sheet A4: premium matte or glossy'))!;
    return { version: 9, id: now.id, field: 'notes' as const, from: 'Sticker rate card: ₱50–₱100 a sheet by material. Minimum 3 sheets; 5% off from 15 sheets, up to 15% from 50.', to: now.notes };
  })(),
];

/** Categories in price-list order. */
export const CATEGORIES = [...new Set(SEED_PACKAGES.map((p) => p.category as string))];

/** The introductory offer for the first SMM clients. */
export const FOUNDING_OFFER = { pct: 10, months: 3, label: 'Founding client: 10% off the first 3 months (in exchange for a testimonial and a case study)' };

export interface DiscountCode {
  code: string;
  pct: number;
  label: string;
}

export const DISCOUNT_CODES: DiscountCode[] = [{ code: 'REPYOURORG15', pct: 15, label: 'REP YOUR ORG: 15% off for the first 15 student orgs' }];

export const UNIT_LABEL: Record<Package['unit'], string> = {
  month: '/ month',
  project: '/ project',
  piece: '/ piece',
  hour: '/ hour',
  percent: '',
  participant: '/ participant',
  sqft: '/ sq ft',
};

/** The price for a client: the student price for student orgs, when there is one. */
export const priceFor = (p: Pick<Package, 'price' | 'studentPrice'>, audience: 'business' | 'student'): number =>
  audience === 'student' && p.studentPrice ? p.studentPrice : p.price;
