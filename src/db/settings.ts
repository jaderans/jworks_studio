import { db } from './db';
import { SEEDED_AT, currentDevice, isSeeded, save } from './write';
import { DEFAULT_CADENCE } from '../domain/calendar';
import { DEFAULT_CHECKLIST } from '../domain/checklist';
import { DEFAULT_RATES } from '../domain/pricing';
import { DEFAULT_CONTRACT_SECTIONS } from '../domain/contract';
import { DEFAULT_BIR, DEFAULT_MONEY, DEFAULT_PAY_METHODS } from '../domain/money';
import { DEFAULT_RATE_CARD } from '../domain/rateCard';
import { DEFAULT_PRINT_RATES, DEFAULT_PRINT_SHOP } from '../domain/print';
import type {
  AiSettings, BirSettings, BrandVoice, BusinessSettings, CadenceSettings, ChecklistItem, ContractSection, EmailSettings, MoneySettings, PrintRates, RateCardSettings, RateSettings,
  PrintShop, SecuritySettings, SettingKey, SettingRow, StudioPayMethod,
} from './types';

/** Settings shared by every device (they sync). */

export const DEFAULT_BUSINESS: BusinessSettings = {
  name: 'JoshWorks',
  tagline: 'Creative studio · Iloilo City',
  registration: 'DTI-registered',
  address: 'Iloilo City',
  contact: '',
  email: 'jworks1505@gmail.com',
  website: 'facebook.com/artsbyjosh',
  handles: { tiktok: '@joshworks_onart', facebook: '@artsbyjosh' },
  paymentDetails: '',
  signatory: '',
  signature: '',
  channel: 'Facebook Messenger (JoshWorks page) and email',
  hours: 'Replies within 1 business day · Monday to Saturday, 9:00 AM–6:00 PM',
  delivery: 'Google Drive link sent by email or Messenger',
};

export const DEFAULT_EMAIL: EmailSettings = {
  mailerUrl: '',
  mailerKey: '',
  fromName: 'JoshWorks Studio',
  replyTo: 'jworks1505@gmail.com',
  copyTo: '',
};

/** How JoshWorks already writes its captions. */
export const DEFAULT_VOICE: BrandVoice = {
  tone: 'Warm, confident and helpful. Teaches without preaching; proud of local work and the people behind it.',
  audience: 'Business owners, student organizations and creatives in Iloilo and across the Philippines.',
  doSay: 'Open with a hook. Explain the thinking behind the work. Tell the client’s story, not just the logo. End with one clear ask: save, share, comment, or DM a keyword.',
  dontSay: 'Unexplained jargon, putting other designers down, fake urgency, “cheap”.',
  emoji: 'light',
  boldHeadline: true,
  language: 'English, with natural Filipino or Hiligaynon touches when they fit.',
  defaultCta: 'Need this for your brand? DM us “START” and we’ll send the rate sheet.',
  baseHashtags: '#JoshWorks #GraphicDesign #DesignStudio #Branding',
};

export const DEFAULT_AI: AiSettings = {
  model: 'claude-opus-5-5',
  effort: 'medium',
  webSearch: true,
  monthlyBudgetUsd: 10,
};

export interface SettingValues {
  business: BusinessSettings;
  voice: BrandVoice;
  cadence: CadenceSettings;
  checklist: ChecklistItem[];
  rates: RateSettings;
  ai: AiSettings;
  contract: ContractSection[];
  security: SecuritySettings;
  money: MoneySettings;
  bir: BirSettings;
  payMethods: StudioPayMethod[];
  email: EmailSettings;
  rateCard: RateCardSettings;
  printRates: PrintRates;
  printShop: PrintShop;
}

export const DEFAULTS: SettingValues = {
  business: DEFAULT_BUSINESS,
  voice: DEFAULT_VOICE,
  cadence: DEFAULT_CADENCE,
  checklist: DEFAULT_CHECKLIST,
  rates: DEFAULT_RATES,
  ai: DEFAULT_AI,
  contract: DEFAULT_CONTRACT_SECTIONS,
  security: { pinHash: null, pinSalt: null },
  money: DEFAULT_MONEY,
  bir: DEFAULT_BIR,
  payMethods: DEFAULT_PAY_METHODS,
  email: DEFAULT_EMAIL,
  rateCard: DEFAULT_RATE_CARD,
  printRates: DEFAULT_PRINT_RATES,
  printShop: DEFAULT_PRINT_SHOP,
};

function merge<K extends SettingKey>(key: K, value: unknown): SettingValues[K] {
  const fallback = DEFAULTS[key];
  if (value === undefined || value === null) return fallback;
  if (Array.isArray(fallback)) return (Array.isArray(value) ? value : fallback) as SettingValues[K];
  return { ...(fallback as object), ...(value as object) } as SettingValues[K];
}

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValues[K]> {
  const row = await db.settings.get(key);
  return merge(key, !row || row.deleted === 1 ? undefined : row.value);
}

/**
 * Save a setting. `seed`: a starter value (first setup, the catalog's bookkeeping) that must never
 * replace the studio's own copy on another device, so it keeps the starter date (SEEDED_AT) while
 * nobody has changed the setting for real.
 */
export async function setSetting<K extends SettingKey>(key: K, value: SettingValues[K], opts: { seed?: boolean } = {}): Promise<void> {
  const existing = await db.settings.get(key);
  if (opts.seed && (!existing || isSeeded(existing))) {
    await db.settings.put({ ...existing, id: key, value, deleted: 0, createdAt: SEEDED_AT, updatedAt: SEEDED_AT, _sync: 1, _dev: currentDevice() });
    return;
  }
  const row: SettingRow = existing ? { ...existing, value, deleted: 0 } : { id: key, value, createdAt: Date.now(), updatedAt: Date.now() };
  await save(db.settings, row);
}

/** Read a settings value synchronously from a live query result. */
export function settingValue<K extends SettingKey>(rows: readonly SettingRow[] | undefined, key: K): SettingValues[K] {
  const row = rows?.find((r) => r.id === key && r.deleted !== 1);
  return merge(key, row?.value);
}
