import { addDays, daysFrom } from '../lib/time';
import type { Audience, Milestone, Package, ProposalItem } from '../db/types';

/**
 * The schedule side of a contract: when it should finish (from the package
 * turnaround), the milestones along the way (one per phase) and what the
 * client receives (the chosen packages' "includes").
 */

/** "7–14 days" → 14, "2–3 weeks" → 21, "1 month" → 30, "10 business days" → 14. Null when there's no number. */
export function turnaroundDays(text: string | undefined): number | null {
  if (!text) return null;
  const m = text.match(/(\d+)(?:\s*[–—-]\s*(\d+))?\s*(business\s+days?|working\s+days?|days?|weeks?|months?)/i);
  if (!m) return null;
  const n = Number(m[2] ?? m[1]);
  const unit = m[3].toLowerCase();
  if (unit.startsWith('week')) return n * 7;
  if (unit.startsWith('month')) return n * 30;
  if (unit.startsWith('business') || unit.startsWith('working')) return Math.ceil((n * 7) / 5);
  return n;
}

/** Rush service promises 3–5 days. */
export const RUSH_DAYS = 5;

/** The rush add-on on the price list (+25% of the package). */
export const RUSH_ID = 'cat-add-ons-rush-3-5-day-turnaround';
export const RUSH_LABEL = 'Rush (3–5 day turnaround)';
/** A contract's rush line, also after its name was edited (e.g. "Rush (1–2 week turnaround)"). */
export const isRushLine = (i: Pick<ProposalItem, 'packageId' | 'label' | 'unit'>) => i.packageId === RUSH_ID || (i.unit === 'percent' && /^rush\b/i.test(i.label.trim()));

/** The longest turnaround among the chosen packages (add-ons don't count). */
export function projectDays(items: readonly ProposalItem[], packages: readonly Package[], rush = false): number | null {
  const byId = new Map(packages.map((p) => [p.id, p]));
  const days = items
    .map((i) => (i.packageId ? byId.get(i.packageId) : undefined))
    .filter((p): p is Package => !!p && p.kind !== 'addon')
    .map((p) => turnaroundDays(p.turnaround))
    .filter((d): d is number => d !== null);
  // The rush line's own wording sets its speed: "Rush (1–2 week turnaround)" is 14 days.
  const rushLine = items.find(isRushLine);
  const rushDays = (rushLine && turnaroundDays(rushLine.label)) || RUSH_DAYS;
  if (!days.length) return rush ? rushDays : null;
  const longest = Math.max(...days);
  return rush ? Math.min(longest, rushDays) : longest;
}

export function completionDate(start: string, items: readonly ProposalItem[], packages: readonly Package[], rush = false): string {
  const days = projectDays(items, packages, rush);
  return start && days ? addDays(start, days) : '';
}

/**
 * A short "what you receive" for a phase, from its title. `payAfter` is for
 * contracts paid after delivery (no down payment): the files go out for
 * inspection and acceptance first.
 */
export function phaseReceives(title: string, opts: { payAfter?: boolean } = {}): string {
  const last = opts.payAfter ? 'for inspection and acceptance' : 'after full payment';
  if (/brief|discovery|onboarding|planning|assessment|selection|content review|strategy|consult/i.test(title)) return 'Kick-off: questionnaire answered and brief confirmed';
  if (/order|quote/i.test(title)) return 'Order confirmed: items, quantities and price';
  if (/storyboard/i.test(title)) return 'Storyboard to approve';
  if (/sketch/i.test(title)) return 'Sketches to approve';
  if (/proof/i.test(title)) return 'Digital proof to approve';
  if (/production run/i.test(title)) return 'Pieces in production';
  if (/quality|packing/i.test(title)) return 'Pieces checked, counted and packed';
  if (/outline|structure/i.test(title)) return 'Outline to approve';
  if (/request/i.test(title)) return 'Your requests, through the agreed channel';
  if (/calendar/i.test(title)) return 'The month’s content plan to approve';
  if (/tuning|optimi[sz]/i.test(title)) return 'Ads checked and tuned every week';
  if (/report/i.test(title)) return 'Monthly report and next steps';
  if (/line art|color/i.test(title)) return 'Artwork to review';
  if (/concept|direction|design|layout|production|cover|template/i.test(title)) return 'Designs to review';
  if (/revision|refine|review|critique/i.test(title)) return 'Revised designs (within your revision rounds)';
  if (/recap/i.test(title)) return 'Monthly recap of the work';
  if (/pickup/i.test(title)) return `Finished pieces, ${last}`;
  if (/final|handoff|hand-off|delivery|launch|certification|render|print/i.test(title)) return `Final files, ${last}`;
  return '';
}

/** One milestone per phase, dated evenly between start and finish (undated when either is missing). */
export function planMilestones(phases: readonly { title: string }[], start: string, end: string, opts: { payAfter?: boolean } = {}): Milestone[] {
  const span = start && end ? Math.max(0, daysFrom(start, end)) : 0;
  return phases.map((ph, i) => ({
    title: ph.title,
    date: start && end ? (i === phases.length - 1 ? end : addDays(start, Math.round(((i + 1) * span) / phases.length))) : '',
    what: phaseReceives(ph.title, opts),
  }));
}

/** What the client receives: the chosen packages' contents, then any extra lines by name. */
export function deliverablesOf(items: readonly ProposalItem[], packages: readonly Package[]): string[] {
  const byId = new Map(packages.map((p) => [p.id, p]));
  const out: string[] = [];
  for (const i of items) {
    const p = i.packageId ? byId.get(i.packageId) : undefined;
    if (i.unit === 'percent') continue;
    const add = p && p.kind !== 'addon' && p.includes.length ? p.includes : [i.qty > 1 ? `${i.label} × ${i.qty}` : i.label];
    for (const x of add) if (!out.includes(x)) out.push(x);
  }
  return out;
}

/**
 * Which prices a contract uses: its own choice ("Rates" in the editor), else the
 * template's audience, else the client's kind (for universal templates).
 */
export function contractAudience(choice: string | undefined, template: Audience, client: 'business' | 'student'): 'business' | 'student' {
  if (choice === 'business' || choice === 'student') return choice;
  if (template === 'business' || template === 'student') return template;
  return client;
}
