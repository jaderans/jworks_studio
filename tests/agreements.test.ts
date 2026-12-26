import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { alive, db } from '../src/db/db';
import { ensureDevice } from '../src/db/local';
import { setActor, setWriterDevice } from '../src/db/write';
import { runSetup } from '../src/services/setup';
import { newJob, approveJob, saveProgress } from '../src/services/jobs';
import { recomputeEarnings, savePayout } from '../src/services/money';
import { deleteMember, saveMember, setMemberActive } from '../src/services/team';
import {
  agreementSigned, designerAgreementFor, finishEngagement, leaveCheck, markSignedOnPaper, newAgreement, pauseAccess, saveAgreement, terminateAgreement,
} from '../src/services/agreements';
import {
  AGREEMENT_KINDS, agreementSnapshot, agreementText, applyAgreementResponse, engagementState, engagementWindow, feeEarningId, isAgreementSnapshot, missingAgreementFields,
  nextAgreementNumber, terminationEndsOn, terminationText,
} from '../src/domain/agreements';
import { isApproved } from '../src/domain/jobs';
import { addDays, dayStart, todayISO } from '../src/lib/time';
import type { BusinessSettings, Engagement, Member } from '../src/db/types';

beforeEach(async () => {
  await db.delete();
  await db.open();
  const d = await ensureDevice();
  setWriterDevice(d.deviceId);
});

const business = { name: 'JoshWorks', address: 'Iloilo City', signatory: 'Sam Santos, Head Designer', signature: 'data:image/png;base64,AAAA' } as BusinessSettings;

async function temp(fields: Partial<Engagement> = {}) {
  const ownerId = await runSetup({ businessName: 'JoshWorks', ownerName: 'Owner', ownerRole: 'Head Designer', pin: '', deviceName: 'Laptop', seedPackages: false });
  setActor(ownerId);
  const job = await newJob({ title: 'Event shirt', clientName: 'Org' });
  const today = todayISO();
  const m = await saveMember({ name: 'Temp Designer', email: 'temp@example.com', appRole: 'manager', engagement: { project: 'Academic shirts', from: today, until: addDays(today, 9), jobIds: [job.id], agreementId: null, ...fields } });
  return { ownerId, job, m };
}

describe('the agreement text', () => {
  it('fills every kind from its fields, with Schedule A and the parties', () => {
    for (const k of Object.values(AGREEMENT_KINDS)) {
      const t = agreementText({ kind: k.key, number: 'AGR-001', fields: { ...k.defaults, 'party.name': 'Ana Cruz', 'party.rep': 'Ana Cruz, President', project: 'Shirts', campaign: 'the Academic Collection', course: 'IS', designs: 'Wave\nCircuit', from: '2027-01-18', until: '2027-01-31', fee: '2000', deadline: '2027-12-15' } }, business);
      expect(t.title).toBe(k.title.toUpperCase());
      expect(t.sections.length).toBeGreaterThan(4);
      expect(t.sections.map((s) => s.title)).toContain('Governing Law and Disputes');
      expect(t.schedule.length).toBeGreaterThan(3);
      expect(t.parties.join(' ')).toContain('JOSHWORKS STUDIO');
      expect(JSON.stringify(t)).not.toContain('{{');
    }
  });

  it('a designer agreement states the down payment, the balance on approval, and that they stay until approved and paid', () => {
    const t = agreementText({ kind: 'designer', number: 'AGR-002', fields: { 'party.name': 'Kim', project: 'Merch', from: '2027-01-04', until: '2027-01-15', fee: '6000', down: '2000', feeBasis: 'for the whole project' } }, business);
    const fee = t.sections.find((s) => s.title === 'Fee and Payment')!.paras[0];
    expect(fee).toContain('₱6,000');
    expect(fee).toContain('down payment of ₱2,000');
    expect(fee).toContain('balance of ₱4,000');
    expect(fee).toContain('once the Studio approves the final work');
    expect(t.sections.find((s) => s.title === 'Approval and Completion')!.paras[0]).toContain('closed only once the work is approved and the fee is paid in full');
    expect(t.sections.map((s) => s.title)).toEqual(expect.arrayContaining(['Independent Contractor', 'Access to JoshWorks Studio', 'Confidentiality', 'Data Privacy', 'Ownership of the Work', 'Non-Solicitation', 'Ending the Agreement']));
    expect(t.schedule.find((r) => r.label === 'Down payment')?.value).toBe('₱2,000 on signing');
  });

  it('artist and organization shares match the campaign plan', () => {
    const artist = agreementText({ kind: 'artist', number: 'AGR-003', fields: { ...AGREEMENT_KINDS.artist.defaults, 'party.name': 'Lee', campaign: 'the Academic Collection', designs: 'Wave', from: '2027-01-18', until: '2027-01-31' } }, business);
    expect(artist.sections.find((s) => s.title === 'Fee and Share')!.paras[0]).toContain('₱2,000, plus 15% of the contribution');
    const org = agreementText({ kind: 'org', number: 'AGR-004', fields: { ...AGREEMENT_KINDS.org.defaults, 'party.name': 'IS Society', 'party.rep': 'Rep, President', campaign: 'the campaign', course: 'IS', fund: 'the IT Fund' } }, business);
    expect(org.sections.find((s) => s.title === 'The Organization’s Share')!.paras[0]).toContain('₱14 for every shirt of the IS design');
    expect(org.sections.find((s) => s.title === 'The Organization’s Share')!.paras[0]).toContain('20% of the contribution');
    expect(org.sections.find((s) => s.title === 'The Organization’s Share')!.paras[0]).toContain('the IT Fund');
    const fund = agreementText({ kind: 'fund', number: 'AGR-005', fields: { ...AGREEMENT_KINDS.fund.defaults, 'party.name': 'IT Society', 'party.rep': 'Rep', campaign: 'c', course: 'IT', deadline: '2027-12-15' } }, business);
    expect(fund.sections.find((s) => s.title === 'Purpose and Release')!.paras[0]).toContain('December 15, 2027');
  });

  it('numbers agreements and lists what is missing', () => {
    expect(nextAgreementNumber([])).toBe('AGR-001');
    expect(nextAgreementNumber([{ number: 'AGR-009' }, { number: 'AGR-002' }])).toBe('AGR-010');
    expect(missingAgreementFields({ kind: 'designer', fields: { from: '2027-01-10', until: '2027-01-02' } })).toEqual(
      expect.arrayContaining(['Designer (full name)', 'Project, event or design', 'Fee (₱)', 'A last day on or after the first day']),
    );
  });

  it('the signing link carries only the agreement and the studio’s name and signature', () => {
    const a = { id: 'a1', number: 'AGR-001', kind: 'designer', memberId: 'm1', status: 'sent', fields: { fee: '5000' }, useSignature: true, signedAt: null, notes: 'private', createdAt: 1, updatedAt: 1, link: { token: 't', kind: 'sign', status: 'open', url: 'u', createdAt: 1, expiresAt: 2 } } as const;
    const snap = agreementSnapshot(a as never, { ...business, paymentDetails: 'BPI 1234', email: 'x@y.z' } as BusinessSettings);
    expect(isAgreementSnapshot(snap)).toBe(true);
    expect(JSON.stringify(snap)).not.toContain('private');
    expect(JSON.stringify(snap)).not.toContain('BPI 1234');
    expect(snap.agreement.link).toBeUndefined();
    expect(snap.business.signature).toBe(business.signature);
    const signed = applyAgreementResponse(a as never, { name: 'Kim Reyes', signature: 'data:image/png;base64,BBBB', device: 'phone' }, 1000);
    expect(signed.status).toBe('signed');
    expect(signed.signedAt).toBe(1000);
    expect(signed.signedOnline?.name).toBe('Kim Reyes');
    expect(signed.link?.status).toBe('applied');
  });
});

describe('a temporary designer’s dates', () => {
  it('opens on the first day once signed, and ends after the last day either way', () => {
    const e = { from: '2027-01-04', until: '2027-01-15' };
    const w = engagementWindow(e);
    expect(w.until - w.from).toBe(12 * 86_400_000);
    expect(engagementState(e, false, dayStart('2027-01-05'))).toBe('unsigned');
    expect(engagementState(e, true, dayStart('2027-01-03'))).toBe('upcoming');
    expect(engagementState(e, true, dayStart('2027-01-15') + 3_600_000)).toBe('open');
    expect(engagementState(e, true, dayStart('2027-01-16'))).toBe('ended');
    expect(engagementState(e, false, dayStart('2027-01-16'))).toBe('ended');
  });

  it('a temporary designer is always a designer, and saving makes their agreement draft from the engagement', async () => {
    const { m, job } = await temp();
    expect(m.appRole).toBe('designer');
    const a = await designerAgreementFor(m);
    expect(a.kind).toBe('designer');
    expect(a.memberId).toBe(m.id);
    expect(a.fields.project).toBe('Academic shirts');
    expect(a.fields.jobs).toContain(job.number);
    const again = await designerAgreementFor((await db.members.get(m.id)) as Member);
    expect(again.id).toBe(a.id);
    expect((await db.members.get(m.id))?.engagement?.agreementId).toBe(a.id);
  });
});

describe('a temporary designer leaves the team only once approved and paid', () => {
  it('blocks leaving until every job is done and approved and the fee is paid', async () => {
    const { m, job } = await temp();
    let a = await designerAgreementFor(m);
    // Not signed: they never started, so nothing holds them.
    expect((await leaveCheck((await db.members.get(m.id)) as Member))?.ok).toBe(true);
    a = await saveAgreement({ ...a, fields: { ...a.fields, fee: '5000', down: '1000' } });
    a = await markSignedOnPaper(a);
    expect(await agreementSigned((await db.members.get(m.id)) as Member)).toBe(true);
    // The signed fee is their earned pay, on the project's job, and job payments never remove it.
    const fee = await db.earnings.get(feeEarningId(a.id));
    expect(fee?.amount).toBe(500_000);
    expect(fee?.jobId).toBe(job.id);
    await recomputeEarnings([job.id]);
    expect((await db.earnings.get(feeEarningId(a.id)))?.deleted).not.toBe(1);

    const me = () => db.members.get(m.id) as Promise<Member>;
    let c = (await leaveCheck(await me()))!;
    expect(c.ok).toBe(false);
    expect(c.reasons).toEqual([`${job.number} isn’t done yet`, '₱5,000 still to pay them']);
    expect(c.downDue).toBe(100_000);
    await expect(setMemberActive(m.id, false)).rejects.toThrow(/can’t leave the team yet/);
    await expect(deleteMember(m.id)).rejects.toThrow(/can’t leave the team yet/);
    await expect(finishEngagement(await me())).rejects.toThrow(/isn’t done yet/);

    await savePayout({ memberId: m.id, amount: 100_000 });
    await saveProgress(job.id, { status: 'completed' });
    c = (await leaveCheck(await me()))!;
    expect(c.downDue).toBe(0);
    expect(c.reasons).toEqual([`${job.number} needs your approval`, '₱4,000 still to pay them']);

    await approveJob(job.id, null);
    const j = await db.jobs.get(job.id);
    const p = await db.jobProgress.get(job.id);
    expect(isApproved({ status: p!.status, completedOn: p!.completedOn, approvedAt: j!.approvedAt })).toBe(true);
    await savePayout({ memberId: m.id, amount: 400_000 });
    c = (await leaveCheck(await me()))!;
    expect(c.ok).toBe(true);

    const done = await finishEngagement(await me());
    expect(done.active).toBe(0);
    expect(done.engagement?.finishedAt).toBeTruthy();
    expect((await db.agreements.get(a.id))?.status).toBe('ended');
  });

  it('reopening a job asks for approval again', () => {
    const at = dayStart('2027-01-10') + 3_600_000;
    expect(isApproved({ status: 'completed', completedOn: '2027-01-10', approvedAt: at })).toBe(true);
    expect(isApproved({ status: 'revisions', completedOn: '', approvedAt: at })).toBe(false);
    expect(isApproved({ status: 'completed', completedOn: '2027-01-12', approvedAt: at })).toBe(false);
  });
});

describe('ending an agreement early, under its clause', () => {
  it('three days’ notice moves the last day; a breach ends it at once', () => {
    expect(terminationEndsOn('notice', '2027-01-05', '2027-01-31')).toBe('2027-01-08');
    expect(terminationEndsOn('notice', '2027-01-30', '2027-01-31')).toBe('2027-01-31');
    expect(terminationEndsOn('breach', '2027-01-05', '2027-01-31')).toBe('2027-01-04');
  });

  it('a breach closes access today, pays only the accepted work, and they still leave only once paid', async () => {
    const { m } = await temp();
    let a = await designerAgreementFor(m);
    a = await markSignedOnPaper(await saveAgreement({ ...a, fields: { ...a.fields, fee: '5000' } }));
    a = await terminateAgreement(a, { how: 'breach', breach: 'confidentiality', reason: 'Posted the client’s unreleased logo.', settled: 150_000 });
    expect(a.status).toBe('ended');
    expect(a.termination?.endsOn).toBe(addDays(todayISO(), -1));
    const me = (await db.members.get(m.id)) as Member;
    expect(me.engagement?.until).toBe(addDays(todayISO(), -1));
    expect(engagementState(me.engagement!, true)).toBe('ended');
    // Ended early, it still counts as signed, so access reads "ended", not "sign first".
    expect(await agreementSigned(me)).toBe(true);
    expect((await db.earnings.get(feeEarningId(a.id)))?.amount).toBe(150_000);
    // The project isn't theirs any more; only the pay holds them.
    expect((await leaveCheck(me))?.reasons).toEqual(['₱1,500 still to pay them']);
    await savePayout({ memberId: m.id, amount: 150_000 });
    expect((await leaveCheck(me))?.ok).toBe(true);
    await expect(terminateAgreement(a, { how: 'notice', reason: '', settled: 0 })).rejects.toThrow(/already been ended/);

    const notice = terminationText(a, a.termination!, business);
    expect(notice.title).toBe('NOTICE OF TERMINATION');
    expect(notice.paras.join(' ')).toContain('Ending the Agreement');
    expect(notice.paras.join(' ')).toContain('a breach of confidentiality');
    expect(notice.paras.join(' ')).toContain('₱1,500');
  });

  it('pausing access keeps them on the team and the agreement running', async () => {
    const { m } = await temp();
    const paused = await pauseAccess(m, true);
    expect(paused.engagement?.paused).toBe(true);
    expect(paused.active).toBe(1);
    expect((await pauseAccess(paused, false)).engagement?.paused).toBe(false);
  });

  it('artist, organization and fund agreements are made as drafts with their starting terms', async () => {
    await temp();
    const a = await newAgreement('artist', { 'party.name': 'Lee' });
    expect(a.fields.fee).toBe('2000');
    expect(a.fields.royalty).toBe('15');
    expect((await newAgreement('org')).fields.perShirt).toBe('14');
    expect((await newAgreement('fund')).fields.fundName).toBe('IT Fund');
    expect(alive(await db.agreements.toArray()).map((x) => x.number).sort()).toEqual(['AGR-001', 'AGR-002', 'AGR-003']);
  });
});
