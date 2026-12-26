import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { alive, db } from '../src/db/db';
import { ensureDevice } from '../src/db/local';
import { setActor, setWriterDevice } from '../src/db/write';
import { getSetting, setSetting } from '../src/db/settings';
import { runSetup } from '../src/services/setup';
import { catalogStatus, loadCatalog } from '../src/services/catalog';
import { PACKAGE_CHANGES, PRICE_CHANGES, RETIRED } from '../src/domain/packages';
import { TEMPLATE_CHANGES } from '../src/domain/contractTemplates';
import { questionsOf } from '../src/domain/questionnaire';
import { toCents } from '../src/lib/money';
import type { ContractTemplate, Package } from '../src/db/types';
import { applyReschedule, createPost, decideApproval, deletePost, movePost, previewReschedule, requestApproval, saveIdea, scheduleIdea, setStatus } from '../src/services/content';
import { launchCampaign, blankCampaign, updateCampaign } from '../src/services/campaigns';
import { newContract, newProposal, saveClient, savePackage } from '../src/services/clients';
import { deleteTemplate, discardTemplatePrices, newTemplateContract, suggestTemplate } from '../src/services/documents';
import { exportAll, mergeBackup, parseBackup } from '../src/services/backup';
import { applyPlanner, previewPlanner, type PlannerOptions } from '../src/services/importPlanner';
import { CAMPAIGN_TEMPLATES, planTemplatePosts } from '../src/domain/campaignTemplates';
import { readXlsx } from '../src/domain/xlsx';
import { parsePlanner } from '../src/domain/planner';
import { DEFAULT_CADENCE } from '../src/domain/calendar';
import { addDays } from '../src/lib/time';

beforeEach(async () => {
  await db.delete();
  await db.open();
  const d = await ensureDevice();
  setWriterDevice(d.deviceId);
});

async function setup() {
  const ownerId = await runSetup({ businessName: 'JoshWorks', ownerName: 'Joshua', ownerRole: 'Brand, Logo & Shirt Design', pin: '', deviceName: 'Laptop', seedPackages: true });
  setActor(ownerId);
  return ownerId;
}

describe('setup', () => {
  it('creates the owner, starter packages and caption blocks', async () => {
    await setup();
    const members = alive(await db.members.toArray());
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ name: 'Joshua', appRole: 'owner' });
    expect(members[0].skills).toEqual(expect.arrayContaining(['branding', 'merch']));
    const pkgs = alive(await db.packages.toArray());
    expect(pkgs.filter((p) => p.kind === 'smm').sort((a, b) => a.sort - b.sort).map((p) => p.name)).toEqual(['Starter', 'Growth', 'Plus', 'Ads & Management: 1 account', 'Ads & Management: 2 accounts', 'Ads & Management: 3 accounts', 'Ads & Management: 4 accounts']);
    expect(alive(await db.contractTemplates.toArray()).length).toBeGreaterThanOrEqual(13);
    expect((await db.snippets.count()) > 0).toBe(true);
    expect((await getSetting('business')).name).toBe('JoshWorks');
  });
});

describe('posts', () => {
  it('runs a post from idea to approved to posted, with an audit trail', async () => {
    const owner = await setup();
    const p = await createPost({ title: 'Logo Types Explained', date: '2026-11-02', themeKey: 'mon-edu', assignees: [owner] });
    expect(p.time).toBe('19:00');
    expect(p.platforms).toEqual(DEFAULT_CADENCE.platforms);
    await requestApproval(p.id, 'Slides 1–8 done');
    expect((await db.posts.get(p.id))?.status).toBe('review');
    await decideApproval(p.id, true);
    const approved = await db.posts.get(p.id);
    expect(approved?.status).toBe('ready');
    expect(approved?.approval.state).toBe('approved');
    await setStatus(p.id, 'posted');
    expect((await db.posts.get(p.id))?.postedAt).toBeTypeOf('number');
    const comments = alive(await db.comments.where('postId').equals(p.id).toArray()).sort((a, b) => a.at - b.at);
    expect(comments.map((c) => c.kind)).toEqual(['request', 'approval']);
    const audit = (await db.audit.toArray()).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(['create', 'review', 'approve', 'status']));
  });

  it('moves a post and picks up the new day’s theme when it had none', async () => {
    await setup();
    const p = await createPost({ title: 'Untitled', date: null });
    await movePost(p.id, '2026-11-06');
    expect(await db.posts.get(p.id)).toMatchObject({ date: '2026-11-06', themeKey: 'fri-behind' });
  });

  it('schedules an idea and frees it again when the post is deleted', async () => {
    await setup();
    const idea = await saveIdea({ kind: 'idea', title: 'Vector vs Raster', category: 'Educational (Mon)' });
    const post = await scheduleIdea(idea.id, '2026-11-09');
    expect((await db.ideas.get(idea.id))?.status).toBe('scheduled');
    expect(post?.themeKey).toBe('mon-edu');
    await deletePost(post!.id);
    expect((await db.ideas.get(idea.id))?.status).toBe('idea');
  });

  it('reschedules around days that already have a post', async () => {
    await setup();
    await createPost({ title: 'Already there', date: '2026-11-09', themeKey: 'mon-edu' });
    const late = await createPost({ title: 'Late Monday post', date: '2026-07-13', themeKey: 'mon-edu' });
    const res = await previewReschedule([late.id], '2026-11-09');
    expect(res.placed[0].date).toBe('2026-11-16');
    await applyReschedule(res);
    expect((await db.posts.get(late.id))?.date).toBe('2026-11-16');
  });
});

describe('campaigns', () => {
  it('launches a template as a campaign, a funnel and posts on working days', async () => {
    await setup();
    const t = CAMPAIGN_TEMPLATES.find((x) => x.id === 'smm-launch')!;
    const rows = planTemplatePosts(t, '2026-11-02', DEFAULT_CADENCE).map((r) => ({ ...r, include: true, assignees: [] }));
    const c = await launchCampaign({ ...blankCampaign(), name: t.name, startDate: '2026-11-02', endDate: rows[rows.length - 1].date, ctaKeyword: 'SOCIAL', offer: t.offer }, rows, t.funnelTemplateId);
    const posts = alive(await db.posts.where('campaignId').equals(c.id).toArray());
    expect(posts).toHaveLength(t.posts.length);
    expect(posts.every((p) => p.funnelStage)).toBe(true);
    expect(posts.filter((p) => p.funnelStage === 'action').every((p) => p.cta === 'DM “SOCIAL”')).toBe(true);
    const funnel = await db.funnels.get(c.funnelId as string);
    expect(funnel?.stages).toHaveLength(5);
    expect(funnel?.stages.find((s) => s.key === 'action')?.offer).toBe(t.offer);
  });

  it('edits a campaign: new dates and color, and its unposted posts move with the start', async () => {
    await setup();
    const t = CAMPAIGN_TEMPLATES.find((x) => x.id === 'smm-launch')!;
    const rows = planTemplatePosts(t, '2026-11-02', DEFAULT_CADENCE).map((r) => ({ ...r, include: true, assignees: [] }));
    const c = await launchCampaign({ ...blankCampaign(), name: t.name, startDate: '2026-11-02', endDate: rows[rows.length - 1].date }, rows, t.funnelTemplateId);
    const before = alive(await db.posts.where('campaignId').equals(c.id).toArray());
    await db.posts.update(before[0].id, { status: 'posted' });
    const { moved } = await updateCampaign({ ...c, startDate: '2026-11-09', endDate: '2026-12-20', color: '#7B61FF' }, true);
    expect(moved).toBe(before.length - 1);
    const saved = await db.campaigns.get(c.id);
    expect(saved).toMatchObject({ startDate: '2026-11-09', endDate: '2026-12-20', color: '#7B61FF' });
    const after = new Map(alive(await db.posts.where('campaignId').equals(c.id).toArray()).map((p) => [p.id, p.date]));
    expect(after.get(before[0].id)).toBe(before[0].date);
    expect(after.get(before[1].id)).toBe(addDays(before[1].date as string, 7));
    // An end before the start is saved as the start.
    await updateCampaign({ ...(saved as typeof c), endDate: '2026-11-01' }, false);
    expect((await db.campaigns.get(c.id))?.endDate).toBe('2026-11-09');
  });
});

describe('video series campaign', () => {
  it('puts the ten videos on the calendar at 7:00 PM from the week of Nov 16', async () => {
    await setup();
    const t = CAMPAIGN_TEMPLATES.find((x) => x.id === 'video-series')!;
    const rows = planTemplatePosts(t, '2026-11-16', DEFAULT_CADENCE).map((r) => ({ ...r, include: true, assignees: [] }));
    const c = await launchCampaign({ ...blankCampaign(), name: t.name, startDate: '2026-11-16', endDate: rows[rows.length - 1].date, ctaKeyword: t.ctaKeyword, offer: t.offer }, rows, t.funnelTemplateId);
    const posts = alive(await db.posts.where('campaignId').equals(c.id).toArray()).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    expect(posts).toHaveLength(10);
    expect(posts.every((p) => p.time === '19:00' && p.format === 'Reel')).toBe(true);
    expect(posts[0]).toMatchObject({ date: '2026-11-16', title: 'Vector fisheye text in 10 seconds' });
  });
});

describe('clients, proposals and contracts', () => {
  it('numbers proposals and fills a contract from the client and package', async () => {
    await setup();
    const starter = alive(await db.packages.toArray()).find((p) => p.name === 'Starter')!;
    const client = await saveClient({ name: 'Kape Ilonggo', contactName: 'Ana', location: 'Jaro, Iloilo City', packageId: starter.id, startDate: '2026-11-02' });
    const p1 = await newProposal({ clientId: client.id, clientName: client.name });
    const p2 = await newProposal();
    expect(p1.number).toMatch(/^P-\d{4}-001$/);
    expect(p2.number).toMatch(/^P-\d{4}-002$/);
    const c = await newContract({ clientId: client.id, packageId: starter.id });
    expect(c.number).toMatch(/^C-\d{4}-001$/);
    expect(c.fields['client.name']).toBe('Kape Ilonggo');
    expect(c.fields.fee).toBe('₱4,500 a month');
    expect(c.fields['studio.signatory']).toContain('Joshua');
    expect(c.sections.length).toBeGreaterThanOrEqual(11);
  });
});

describe('contract templates: their own prices, and deleting one', () => {
  it('keeps contracts working after their template is deleted, and archives its own prices', async () => {
    await setup();
    const tpl = alive(await db.contractTemplates.toArray())[0];
    const own = await savePackage({ name: 'Cafe starter', kind: 'design', price: 500000, category: 'Cafe packages', templateId: tpl.id });
    expect(own.templateId).toBe(tpl.id);
    const c = await newTemplateContract({ templateId: tpl.id });
    const { contracts } = await deleteTemplate(tpl.id);
    expect(contracts).toBe(1);
    expect((await db.contractTemplates.get(tpl.id))?.deleted).toBe(1);
    expect((await db.packages.get(own.id))?.active).toBe(0);
    // The contract still finds its template: deleted records stay readable.
    expect((await db.contractTemplates.get(c.templateId!))?.name).toBe(tpl.name);
  });

  it('archives the prices made for a template that was never saved', async () => {
    await setup();
    const kept = alive(await db.contractTemplates.toArray())[0];
    const draft = await savePackage({ name: 'Menu board', kind: 'design', price: 150000, category: 'Cafe packages', templateId: 'tpl-never-saved' });
    const mine = await savePackage({ name: 'Logo', kind: 'design', price: 300000, category: 'Mine', templateId: kept.id });
    await discardTemplatePrices('tpl-never-saved');
    await discardTemplatePrices(kept.id);
    expect((await db.packages.get(draft.id))?.active).toBe(0);
    expect((await db.packages.get(mine.id))?.active).toBe(1);
  });
});

describe('catalog versions', () => {
  const NEW_SECTIONS = ['Design retainer', 'Merch production', 'Packaging & labels', 'Illustration & mascots', 'Print & stationery design', 'Printing', 'Situation kits', 'Weddings & celebrations', 'Research & academic visuals', 'Government & LGU', 'Presentations & company profiles', 'Video'];

  it('brings a device on the October 2026 list up to date, keeping what the studio edited', async () => {
    await setup();
    // Turn this device back into one that loaded version 1.
    const fresh = alive(await db.packages.toArray()).filter((p) => NEW_SECTIONS.includes(p.category ?? ''));
    await db.packages.bulkDelete(fresh.map((p) => p.id));
    const newTemplates = alive(await db.contractTemplates.toArray()).filter((t) => t.sort >= 13);
    await db.contractTemplates.bulkDelete(newTemplates.map((t) => t.id));
    // Each item at its version 1 prices (an item can change in more than one version, and its student price too).
    const ids = [...new Set(PRICE_CHANGES.map((c) => c.id))];
    const first = (id: string, field: 'price' | 'studentPrice') => PRICE_CHANGES.find((c) => c.id === id && (c.field ?? 'price') === field);
    for (const id of ids) await db.packages.update(id, { price: first(id, 'price')!.from, ...(first(id, 'studentPrice') ? { studentPrice: first(id, 'studentPrice')!.from } : {}) });
    const edited = PRICE_CHANGES.find((c) => c.version === 4 && c.id === 'cat-merch-sticker-small-simple')!;
    await db.packages.update(edited.id, { price: toCents(300) });
    const motion = (await db.contractTemplates.get('tpl-motion'))!;
    await db.contractTemplates.put({ ...motion, ...Object.fromEntries(TEMPLATE_CHANGES.filter((c) => c.id === 'tpl-motion').map((c) => [c.field, c.from])) });
    const someone = alive(await db.packages.toArray())[0];
    await db.packages.put({ ...someone, id: 'seed-pkg-kept', active: 1 });
    await setSetting('money', { ...(await getSetting('money')), catalogVersion: 1 });
    expect(await catalogStatus()).toEqual({ version: 1, needs: true });

    const r = await loadCatalog();
    // Items in the new sections come back fresh, at their new prices, so only the older items are repriced.
    // Rows a later version retired aren't on the device.
    const retired = new Set(RETIRED.flatMap((x) => x.ids));
    const repriced = PRICE_CHANGES.filter((c) => c.id !== edited.id && !fresh.some((f) => f.id === c.id) && !retired.has(c.id));
    expect(r).toMatchObject({ added: fresh.length, templates: newTemplates.length, archived: 0, repriced: repriced.length, updated: 1 });
    expect(newTemplates.map((t) => t.id)).toContain('tpl-print-media');
    expect((await db.packages.get(edited.id))?.price).toBe(toCents(300));
    // ₱250 → ₱220 in version 2, then ₱250 again in version 4; every other item ends at its newest price.
    expect((await db.packages.get('cat-merch-sticker-detailed'))?.price).toBe(toCents(250));
    for (const c of PRICE_CHANGES.filter((x) => x.id !== edited.id && !retired.has(x.id))) {
      const field = c.field ?? 'price';
      expect((await db.packages.get(c.id))?.[field], `${c.id} ${field}`).toBe(PRICE_CHANGES.filter((x) => x.id === c.id && (x.field ?? 'price') === field).at(-1)!.to);
    }
    expect((await db.contractTemplates.get('tpl-motion'))?.categories).toContain('Video');
    expect((await db.packages.get('seed-pkg-kept'))?.active).toBe(1);
    expect((await catalogStatus()).needs).toBe(false);
    // Loading again changes nothing.
    expect(await loadCatalog()).toMatchObject({ added: 0, templates: 0, repriced: 0, updated: 0 });
  });

  it('adds the academic commissions to a device on the November list, keeping what the studio edited', async () => {
    await setup();
    const academic = [
      'Research or thesis brochure (trifold)', 'Proposal or title defense slides (up to 12)', 'Class report slides (up to 15)', 'Lecture slides for teachers (up to 30)',
      'Slide template for a class, org or department', 'Reviewer or handout layout (up to 10 pages)', 'Capstone or thesis project logo', 'Thesis Defense Kit: slides, poster and brochure',
    ];
    const fresh = alive(await db.packages.toArray()).filter((p) => academic.includes(p.name));
    expect(fresh).toHaveLength(academic.length);
    await db.packages.bulkDelete(fresh.map((p) => p.id));
    // The research template as version 2 shipped it, with the studio's own tagline, and its terms
    // back from the cloud with their fields in another order (still unedited).
    const research = (await db.contractTemplates.get('tpl-research'))!;
    const v2 = Object.fromEntries(TEMPLATE_CHANGES.filter((c) => c.version === 3 && c.id === 'tpl-research').map((c) => [c.field, c.from])) as Partial<ContractTemplate>;
    const reordered = v2.sections!.map(({ body, id, on, title }) => ({ body, id, on, title }));
    await db.contractTemplates.put({ ...research, ...v2, sections: reordered, tagline: 'Our own tagline' });
    await setSetting('money', { ...(await getSetting('money')), catalogVersion: 2 });
    expect((await catalogStatus()).needs).toBe(true);

    const r = await loadCatalog();
    expect(r).toMatchObject({ added: academic.length, templates: 0, repriced: 0, updated: 1 });
    const after = (await db.contractTemplates.get('tpl-research'))!;
    expect(after.name).toBe('Academic & Thesis Visuals Agreement');
    expect(after.tagline).toBe('Our own tagline');
    expect(questionsOf(after.brief).find((q) => q.q === 'What do you need?')).toMatchObject({ kind: 'choice' });
    expect(after.brief.join('\n')).toContain('Report/Class slides');
    expect(after.sections.find((s) => s.id === 'timeline')?.body).toContain('package turnaround');
  });

  it('suggests the right template, and government contracts start with no down payment', async () => {
    await setup();
    const tpls = alive(await db.contractTemplates.toArray());
    expect(suggestTemplate(tpls, { government: true, jobType: 'Branding' })?.id).toBe('tpl-government');
    expect(suggestTemplate(tpls, { jobType: 'Merch' })?.id).toBe('tpl-merch');
    expect(suggestTemplate(tpls, { jobType: 'Branding', student: true })?.id).toBe('tpl-branding-student');
    expect(suggestTemplate(tpls, { jobType: 'Campaign' })?.id).toBe('tpl-event-business');
    expect(suggestTemplate(tpls, { jobType: 'Video Editing' })?.id).toBe('tpl-motion');
    expect(suggestTemplate(tpls, { jobType: 'Academic', student: true })?.id).toBe('tpl-research');
    expect((await newTemplateContract({ templateId: 'tpl-government' })).downPct).toBe(0);
    expect((await newTemplateContract({ templateId: 'tpl-branding-business' })).downPct).toBe((await getSetting('money')).downPct);
  });
});

describe('backups', () => {
  it('exports and merges without duplicating anything', async () => {
    await setup();
    await createPost({ title: 'One', date: '2026-11-02' });
    const file = parseBackup(JSON.stringify(await exportAll()));
    const before = await db.posts.count();
    const s = await mergeBackup(file);
    expect(s.added).toBe(0);
    expect(await db.posts.count()).toBe(before);
  });
});

const REAL = 'Jworks Previous Campaigns/JoshWorks_Content_Planner_Jun15-Nov_2026 (1).xlsx';

describe.skipIf(!existsSync(REAL))('importing the real planner', () => {
  const opts: PlannerOptions = { skipThroughRow: 19, restartOn: '2026-11-02', team: true, themes: true, scripts: true, ideas: true, concepts: true, metrics: true, snippets: true, breaks: false, replaceOld: true };

  it('brings in the team, the rescheduled posts, scripts, ideas and results — once', async () => {
    await setup();
    const parsed = parsePlanner(readXlsx(new Uint8Array(readFileSync(REAL))));
    const preview = await previewPlanner(parsed, opts);
    const sum = await applyPlanner(parsed, opts, preview);
    expect(sum.posts).toBe(61);
    expect(sum.backlog).toBe(3);
    expect(sum.members).toBe(4);
    const members = alive(await db.members.toArray());
    expect(members.map((m) => m.name).sort()).toEqual(['CJ', 'Harvey', 'Joshua', 'Kaye', 'Renz']);
    expect(members.find((m) => m.name === 'Joshua')?.appRole).toBe('owner');
    const posts = alive(await db.posts.toArray());
    expect(posts.every((p) => !p.date || p.date >= '2026-11-02')).toBe(true);
    expect(posts.some((p) => /DTI/i.test(p.title))).toBe(false);
    const typography = posts.find((p) => p.title.startsWith('Typography 101'))!;
    // Mon, Nov 2 is All Souls' Day, so it opens the week on the Wednesday flex day.
    expect(typography).toMatchObject({ date: '2026-11-04', status: 'ready', themeKey: 'mon-edu' });
    expect(typography.assetLink).toContain('drive.google.com');
    const rebrand = posts.find((p) => p.title === '5 Signs Your Brand Needs a Rebrand')!;
    const script = await db.ideas.get(rebrand.ideaId as string);
    expect(script?.slides).toHaveLength(7);
    const kayeId = members.find((m) => m.name === 'Kaye')!.id;
    const joshId = members.find((m) => m.name === 'Joshua')!.id;
    expect(posts.find((p) => p.title.startsWith('WHAT IF #4'))?.assignees.sort()).toEqual([joshId, kayeId].sort());
    expect((await getSetting('cadence')).resumeOn).toBe('2026-11-02');
    expect(sum.metrics).toBe(7);
    expect(sum.scripts).toBe(3);

    const again = await applyPlanner(parsed, opts, await previewPlanner(parsed, opts));
    expect(again.posts + again.backlog).toBe(0);
    expect(again.alreadyThere).toBeGreaterThan(100);
    expect(alive(await db.posts.toArray())).toHaveLength(64);
  });
});

describe('catalog version 4', () => {
  it('gives a device on version 3 the November 2026 sticker illustration prices, keeping edited ones', async () => {
    await setup();
    const v4 = PRICE_CHANGES.filter((c) => c.version === 4);
    for (const c of v4) await db.packages.update(c.id, { price: c.from });
    await db.packages.update('cat-merch-stickers-10-designs-small', { price: toCents(800) });
    await setSetting('money', { ...(await getSetting('money')), catalogVersion: 3 });
    const r = await loadCatalog();
    expect(r.repriced).toBe(v4.length - 1);
    expect((await db.packages.get('cat-merch-sticker-small-simple'))?.price).toBe(toCents(130));
    expect((await db.packages.get('cat-merch-sticker-detailed'))?.price).toBe(toCents(250));
    expect((await db.packages.get('cat-merch-stickers-5-designs-small'))?.price).toBe(toCents(600));
    expect((await db.packages.get('cat-merch-stickers-10-designs-small'))?.price).toBe(toCents(800));
  });
});

describe('catalog version 5', () => {
  it('adds merch and print media packages, the Print Media contract and large-format prices to a device on version 4, keeping edits', async () => {
    await setup();
    const NEW = ['Merch packages', 'Print media packages'];
    const added = alive(await db.packages.toArray()).filter(
      (p) => NEW.includes(p.category ?? '') || ['Hand fan (pamaypay)', 'Water bottle', 'Digital menu screen (TV)', 'Lookbook (up to 12 pages)', 'Extra catalog or booklet page'].includes(p.name),
    );
    await db.packages.bulkDelete(added.map((p) => p.id));
    await db.contractTemplates.delete('tpl-print-media');
    const v5 = PRICE_CHANGES.filter((c) => c.version === 5);
    for (const c of v5) await db.packages.update(c.id, c.field === 'studentPrice' ? { studentPrice: c.from } : { price: c.from });
    // The studio set its own signage price; it stays.
    await db.packages.update('cat-print-and-stationery-design-signage-or-storefront', { price: toCents(2200) });
    // The merch contract as version 4 shipped it, with the studio's own questionnaire.
    const merch = (await db.contractTemplates.get('tpl-merch'))!;
    const v4 = Object.fromEntries(TEMPLATE_CHANGES.filter((c) => c.version === 5 && c.id === 'tpl-merch').map((c) => [c.field, c.from])) as Partial<ContractTemplate>;
    await db.contractTemplates.put({ ...merch, ...v4, brief: ['Our own question?'] });
    await setSetting('money', { ...(await getSetting('money')), catalogVersion: 4 });
    expect((await catalogStatus()).needs).toBe(true);

    const r = await loadCatalog();
    expect(r).toMatchObject({ added: added.length, templates: 1, repriced: v5.length - 1, updated: 1 });
    expect((await db.packages.get('cat-print-and-stationery-design-signage-or-storefront'))?.price).toBe(toCents(2200));
    expect(await db.packages.get('cat-print-and-stationery-design-roll-up-banner-or-standee')).toMatchObject({ price: toCents(1800), studentPrice: toCents(1400) });
    expect((await db.packages.get('cat-merch-tarpaulin-large-detailed'))?.price).toBe(toCents(1500));
    const after = (await db.contractTemplates.get('tpl-merch'))!;
    expect(after.categories).toEqual(['Merch packages', 'Merch', 'Add-ons', 'Ownership']);
    expect(after.phases[0].text).toContain('merch package');
    expect(after.sections.find((s) => s.id === 'revisions')?.body).toContain('counted per item');
    expect(after.brief).toEqual(['Our own question?']);
    expect((await db.contractTemplates.get('tpl-print-media'))?.name).toBe('Print Media Design Agreement');
    expect(suggestTemplate(alive(await db.contractTemplates.toArray()), { jobType: 'Print Media' })?.id).toBe('tpl-print-media');
    expect(await loadCatalog()).toMatchObject({ added: 0, templates: 0, repriced: 0, updated: 0 });
  });
});

describe('catalog version 6', () => {
  it('adds the ads and sticker & pin packages and their three contracts to a device on version 5, keeping edits', async () => {
    await setup();
    const NEW = ['Ads design packages', 'Social media ads design', 'Social media ads & management', 'Sticker & pin packages', 'Stickers, pins & print merch'];
    const added = alive(await db.packages.toArray()).filter((p) => NEW.includes(p.category ?? ''));
    await db.packages.bulkDelete(added.map((p) => p.id));
    await db.contractTemplates.bulkDelete(['tpl-ads-design', 'tpl-ads-management', 'tpl-sticker-pins']);
    // Version 5 prices; the studio set its own pin design price, which stays.
    await db.packages.update('cat-add-ons-ads-management-smm', { price: toCents(2500) });
    await db.packages.update('cat-merch-button-pin-simple', { price: toCents(120) });
    await setSetting('money', { ...(await getSetting('money')), catalogVersion: 5 });
    expect((await catalogStatus()).needs).toBe(true);

    const r = await loadCatalog();
    expect(r).toMatchObject({ added: added.length, templates: 3, repriced: 1 });
    expect((await db.packages.get('cat-add-ons-ads-management-smm'))?.price).toBe(toCents(5000));
    expect((await db.packages.get('cat-merch-button-pin-simple'))?.price).toBe(toCents(120));
    const tpls = alive(await db.contractTemplates.toArray());
    expect(suggestTemplate(tpls, { jobType: 'Social Media Ads' })?.id).toBe('tpl-ads-design');
    expect(suggestTemplate(tpls, { jobType: 'Sticker Printing', student: true })?.id).toBe('tpl-sticker-pins');
    expect(await loadCatalog()).toMatchObject({ added: 0, templates: 0, repriced: 0, updated: 0 });
  });
});

describe('catalog version 7', () => {
  it('archives what the studio doesn’t make, and updates the print packages and two contracts where unedited, on a device on version 6', async () => {
    await setup();
    // Version 6 had the retired items; one the studio deleted, one it gave its own note.
    const base = (await db.packages.get('cat-printing-posters-a3-full-color'))!;
    const ids = RETIRED.find((r) => r.version === 7)!.ids;
    await db.packages.bulkPut(ids.map((id, i) => ({ ...base, id, name: id, active: 1 as const, deleted: i === 0 ? (1 as const) : (0 as const), notes: i === 1 ? 'Our partner in Jaro' : '' })));
    // The print packages as version 6 shipped them; the studio rewrote the Full Print Collection's contents.
    for (const c of PACKAGE_CHANGES.filter((x) => x.version === 7)) await db.packages.put({ ...(await db.packages.get(c.id))!, [c.field]: c.from } as Package);
    const full = 'cat-print-media-packages-full-print-collection';
    await db.packages.update(full, { includes: ['Our own list'] });
    // Both contracts as version 6 shipped them; the studio wrote its own merch order questionnaire.
    for (const id of ['tpl-print-media', 'tpl-merch-production']) {
      const t = (await db.contractTemplates.get(id))!;
      const v6 = Object.fromEntries(TEMPLATE_CHANGES.filter((c) => c.version === 7 && c.id === id).map((c) => [c.field, c.from])) as Partial<ContractTemplate>;
      await db.contractTemplates.put({ ...t, ...v6, ...(id === 'tpl-merch-production' ? { brief: ['Our own question?'] } : {}) });
    }
    await setSetting('money', { ...(await getSetting('money')), catalogVersion: 6 });
    expect((await catalogStatus()).needs).toBe(true);

    const r = await loadCatalog();
    expect(r).toEqual({ added: 0, templates: 0, archived: ids.length - 1, repriced: 0, updated: 2, revised: 3 });
    const items = await db.packages.bulkGet(ids);
    expect(items.filter((p) => p?.active === 1 && p.deleted !== 1)).toEqual([]);
    expect(items[0]).toMatchObject({ deleted: 1, active: 1 });
    expect(items[1]?.notes).toBe('Our partner in Jaro');
    expect(items[2]?.notes).toMatch(/^Archived: the studio doesn’t make or offer this anymore/);
    const kit = (await db.packages.get('cat-print-media-packages-storefront-and-menu-kit'))!;
    expect(kit.tagline).toBe('Menus, menu boards and counter pieces for a shop or café.');
    expect(kit.includes).toContain('Digital menu screen (TV)');
    expect(kit.notes).toBe('Items on the price list: ₱13,700 (student ₱12,300).');
    expect(await db.packages.get(full)).toMatchObject({ includes: ['Our own list'], notes: 'Items on the price list: ₱24,800, ₱29,760 with the source files (student ₱20,700).' });
    expect((await db.packages.get('cat-print-media-packages-business-print-kit'))?.includes).toContain('Certificate (one layout)');
    const print = (await db.contractTemplates.get('tpl-print-media'))!;
    expect(print.tagline).toBe('Posters, brochures, menus, menu boards & stationery');
    expect(JSON.stringify(print.brief)).not.toMatch(/Billboard|Vehicle wrap/);
    expect(print.sections.find((x) => x.id === 'files')?.body).toMatch(/doesn’t print tarpaulins/);
    const merch = (await db.contractTemplates.get('tpl-merch-production'))!;
    expect(merch.covers).not.toMatch(/enamel|ID laces/);
    expect(merch.sections.find((x) => x.id === 'timeline')?.body).not.toMatch(/partner factories/);
    expect(merch.brief).toEqual(['Our own question?']);
    expect(await loadCatalog()).toEqual({ added: 0, templates: 0, archived: 0, repriced: 0, updated: 0, revised: 0 });
  });
});

describe('catalog version 9', () => {
  it('gives a device on version 8 the rate card’s pin bands, art prints and terms, keeping what the studio edited', async () => {
    await setup();
    const BAND = /Button pins (58|44|32) mm \(|Art prints (4R|5R|A5|A4)/;
    const fresh = alive(await db.packages.toArray()).filter((p) => BAND.test(p.name));
    expect(fresh).toHaveLength(2 * (15 + 8));
    const base = fresh[0];
    await db.packages.bulkDelete(fresh.map((p) => p.id));
    // Version 8's two-band pin rows and art prints; the studio priced the 58 mm sticker pin at ₱36.
    const old = RETIRED.find((r) => r.version === 9)!.ids;
    await db.packages.bulkPut(old.map((x) => ({ ...base, id: x, name: x, price: x.includes('stickers-pins') && x.includes('58-mm-min') ? toCents(36) : base.price })));
    await db.packages.update('cat-printing-sticker-labels-a4-waterproof-vinyl', { price: toCents(60) });
    for (const c of PACKAGE_CHANGES.filter((x) => x.version === 9)) await db.packages.put({ ...(await db.packages.get(c.id))!, [c.field]: c.from } as Package);
    // The sticker contract as version 8 had it; the studio rewrote its agreement.
    const t = (await db.contractTemplates.get('tpl-sticker-pins'))!;
    const v8 = Object.fromEntries(TEMPLATE_CHANGES.filter((x) => x.version === 9).map((x) => [x.field, x.from])) as Partial<ContractTemplate>;
    await db.contractTemplates.put({ ...t, ...v8, holdDays: undefined, agreement: ['Our own agreement'] });
    await setSetting('money', { ...(await getSetting('money')), catalogVersion: 8 });

    const r = await loadCatalog();
    expect(r).toEqual({ added: fresh.length, templates: 0, archived: old.length, repriced: 1, updated: 1, revised: 5 });
    expect((await db.packages.bulkGet(old)).every((p) => p?.active === 0)).toBe(true);
    expect((await db.packages.get('cat-stickers-pins-and-print-merch-button-pins-58-mm-51-100-pcs'))?.price).toBe(toCents(29));
    expect((await db.packages.get('cat-printing-sticker-labels-a4-waterproof-vinyl'))?.price).toBe(toCents(80));
    expect((await db.packages.get('cat-sticker-and-pin-packages-merch-booth-kit'))).toMatchObject({ notes: expect.stringMatching(/₱11,470/), includes: expect.arrayContaining(['100 button pins, 58 mm (51–100 rate)']) });
    const after = (await db.contractTemplates.get('tpl-sticker-pins'))!;
    expect(after.sections.find((x) => x.id === 'payment')?.body).toMatch(/251 and up ₱25/);
    expect(after).toMatchObject({ holdDays: 30, agreement: ['Our own agreement'] });
    // Contracts made from it now hold their prices 30 days.
    const c = await newTemplateContract({ templateId: 'tpl-sticker-pins' });
    expect(c.fields.validUntil).toBe(addDays(c.fields.date, 30));
    expect(await loadCatalog()).toEqual({ added: 0, templates: 0, archived: 0, repriced: 0, updated: 0, revised: 0 });
  });
});

describe('starter records never beat the studio’s own', () => {
  it('setup and the catalog date their defaults before any real edit, and a real edit takes a real date', async () => {
    const { SEEDED_AT, isSeeded } = await import('../src/db/write');
    const { isNewer } = await import('../src/services/backup');
    await setup();
    const logo = (await db.packages.get('cat-branding-budget-logo'))!;
    const tpl = (await db.contractTemplates.toArray())[0];
    const business = (await db.settings.get('business'))!;
    const money = (await db.settings.get('money'))!;
    for (const r of [logo, tpl, business, money]) {
      expect(r.updatedAt).toBe(SEEDED_AT);
      expect(r._sync).toBe(1);
    }
    expect((await db.snippets.toArray()).every(isSeeded)).toBe(true);
    // The studio's own copy from another device, edited any time, wins over these defaults.
    const theirs = { ...logo, price: toCents(2999), updatedAt: Date.UTC(2026, 9, 21), _dev: 'laptop' };
    expect(isNewer(theirs, logo)).toBe(true);
    expect(isNewer(logo, theirs)).toBe(false);
    // A real edit on this device is dated now, and a later catalog bookkeeping write keeps it real.
    await setSetting('business', { ...(await getSetting('business')), name: 'JoshWorks Iloilo' });
    expect((await db.settings.get('business'))!.updatedAt).toBeGreaterThan(SEEDED_AT);
    await setSetting('money', { ...(await getSetting('money')), downPct: 40 });
    await loadCatalog();
    const after = (await db.settings.get('money'))!;
    expect(after.updatedAt).toBeGreaterThan(SEEDED_AT);
    expect((after.value as { downPct: number }).downPct).toBe(40);
  });
});
