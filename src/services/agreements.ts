import { alive, db } from '../db/db';
import { audit, build, create, save } from '../db/write';
import { AGREEMENT_KINDS, BREACH_LABEL, agreementFee, isSigned, terminationEndsOn, agreementTitle, designerAgreementFields, feeEarningId, finishCheck, nextAgreementNumber, type FinishCheck } from '../domain/agreements';
import { isApproved } from '../domain/jobs';
import { sum } from '../lib/money';
import { todayISO } from '../lib/time';
import type { Agreement, AgreementKind, Earning, Member, Termination } from '../db/types';

/** A new agreement of this kind, as a draft with the kind's starting values. */
export async function newAgreement(kind: AgreementKind, fields: Record<string, string> = {}, memberId: string | null = null): Promise<Agreement> {
  const number = nextAgreementNumber(await db.agreements.toArray());
  const a = await create<Agreement>(db.agreements, {
    number,
    kind,
    memberId,
    status: 'draft',
    fields: { ...AGREEMENT_KINDS[kind].defaults, date: todayISO(), ...fields },
    useSignature: true,
    signedAt: null,
    signedOnline: null,
    link: null,
    notes: '',
  });
  await audit('create', 'agreement', a.id, `Made ${a.number}, ${agreementTitle(a)}`);
  return a;
}

export async function saveAgreement(a: Agreement): Promise<Agreement> {
  const next = await save(db.agreements, a);
  await syncFeeEarning(next);
  return next;
}

/** Signed on paper (or confirmed another way): it counts as signed, with no online signature. */
export async function markSignedOnPaper(a: Agreement): Promise<Agreement> {
  const next = await save<Agreement>(db.agreements, { ...a, status: 'signed', signedAt: Date.now() });
  await syncFeeEarning(next);
  await audit('sign', 'agreement', a.id, `Marked ${a.number} as signed on paper`);
  return next;
}

/**
 * A signed designer agreement's fee is pay the designer has earned (on the
 * project's first job), so My Pay and Payouts show what is still owed. Unsigned
 * or removed: no fee row.
 */
export async function syncFeeEarning(a: Agreement): Promise<void> {
  if (a.kind !== 'designer' || !a.memberId) return;
  const id = feeEarningId(a.id);
  const cur = await db.earnings.get(id);
  const fee = a.deleted !== 1 && a.signedAt ? agreementFee(a) : 0;
  if (!fee) {
    if (cur && cur.deleted !== 1) await save(db.earnings, { ...cur, deleted: 1 });
    return;
  }
  const m = await db.members.get(a.memberId);
  const jobId = m?.engagement?.jobIds[0] ?? '';
  const date = a.fields.from || todayISO();
  if (cur && cur.deleted !== 1 && cur.amount === fee && cur.memberId === a.memberId && cur.jobId === jobId) return;
  await save(db.earnings, cur ? { ...cur, amount: fee, memberId: a.memberId, jobId, date, deleted: 0 } : build<Earning>({ id, memberId: a.memberId, jobId, paymentId: '', amount: fee, date }));
}

/** What stands in the way of a temporary designer leaving the team (null for everyone else). */
export async function leaveCheck(m: Member): Promise<FinishCheck | null> {
  const e = m.engagement;
  if (!e || e.finishedAt) return null;
  const [jobs, progress, earnings, payouts, agreement] = await Promise.all([
    db.jobs.bulkGet(e.jobIds),
    db.jobProgress.bulkGet(e.jobIds),
    db.earnings.where('memberId').equals(m.id).toArray(),
    db.payouts.where('memberId').equals(m.id).toArray(),
    e.agreementId ? db.agreements.get(e.agreementId) : Promise.resolve(undefined),
  ]);
  const views = jobs.flatMap((j, i) => {
    if (!j) return [];
    const p = progress[i];
    const status = p?.status ?? 'not-started';
    return [{ id: j.id, number: j.number, title: j.title, status, deleted: j.deleted, approved: isApproved({ status, completedOn: p?.completedOn ?? '', approvedAt: j.approvedAt }) }];
  });
  const earned = sum(alive(earnings).map((x) => x.amount));
  const paid = sum(alive(payouts).map((x) => x.amount));
  const signed = isSigned(agreement);
  return finishCheck({ signed, jobs: views, owed: earned - paid, paid, fields: agreement?.fields, terminated: !!agreement?.termination });
}

/**
 * End an agreement early under "Ending the Agreement": three days' notice, or
 * at once for a serious breach. A temporary designer's last day moves to the
 * end, and what they are owed becomes the amount for the accepted work.
 */
export async function terminateAgreement(a: Agreement, o: { how: Termination['how']; breach?: Termination['breach']; reason: string; settled: number }): Promise<Agreement> {
  if (a.status === 'ended' && a.termination) throw new Error(`${a.number} has already been ended.`);
  const m = a.memberId ? await db.members.get(a.memberId) : undefined;
  const until = m?.engagement?.until ?? a.fields.until;
  const termination: Termination = { how: o.how, ...(o.how === 'breach' ? { breach: o.breach ?? 'other' } : {}), reason: o.reason.trim(), endsOn: terminationEndsOn(o.how, todayISO(), until), settled: Math.max(0, Math.round(o.settled)), at: Date.now() };
  const next = await save<Agreement>(db.agreements, { ...a, status: 'ended', termination });
  if (m?.engagement && m.engagement.agreementId === a.id) {
    const e = m.engagement;
    // Ended at once: the last day is yesterday, so access closes now (never before the first day's start for the record).
    await save(db.members, { ...m, engagement: { ...e, until: termination.endsOn < e.until ? termination.endsOn : e.until } });
  }
  await syncFeeEarning(next);
  await audit('terminate', 'agreement', a.id, `Ended ${a.number} early: ${o.how === 'notice' ? 'three days’ notice' : BREACH_LABEL[termination.breach ?? 'other']}`);
  return next;
}

/** Pause a temporary designer's access, or give it back (the agreement still runs). */
export async function pauseAccess(m: Member, paused: boolean): Promise<Member> {
  if (!m.engagement) throw new Error(`${m.name} isn’t a temporary designer.`);
  const next = await save(db.members, { ...m, engagement: { ...m.engagement, paused } });
  await audit('security', 'member', m.id, `${paused ? 'Paused' : 'Gave back'} ${m.name}’s access`);
  return next;
}

export const cantLeave = (m: Pick<Member, 'name'>, c: FinishCheck) => `${m.name} can’t leave the team yet: ${c.reasons.join('; ')}.`;

/**
 * Close a temporary designer's engagement: every job done and approved, the
 * fee paid. They become inactive and their agreement ends (their access goes
 * with it once the owner's device updates it).
 */
export async function finishEngagement(m: Member): Promise<Member> {
  const e = m.engagement;
  if (!e) throw new Error(`${m.name} isn’t a temporary designer.`);
  const check = await leaveCheck(m);
  if (check && !check.ok) throw new Error(cantLeave(m, check));
  const next = await save(db.members, { ...m, active: 0, engagement: { ...e, finishedAt: Date.now() } });
  const a = e.agreementId ? await db.agreements.get(e.agreementId) : undefined;
  if (a && a.deleted !== 1 && a.status !== 'ended') await save<Agreement>(db.agreements, { ...a, status: 'ended' });
  await audit('update', 'member', m.id, `Finished ${m.name}’s engagement for ${e.project}`);
  return next;
}

export async function endAgreement(a: Agreement): Promise<Agreement> {
  const next = await save<Agreement>(db.agreements, { ...a, status: 'ended' });
  await audit('update', 'agreement', a.id, `Ended ${a.number}`);
  return next;
}

/**
 * A temporary designer's agreement: the one their engagement points to, or a
 * new draft made from it. A draft follows the engagement's project, dates and
 * jobs; once sent or signed it is left as it is.
 */
export async function designerAgreementFor(m: Member): Promise<Agreement> {
  const e = m.engagement;
  if (!e) throw new Error(`${m.name} isn’t a temporary designer.`);
  const jobs = alive(await db.jobs.bulkGet(e.jobIds).then((r) => r.filter((j): j is NonNullable<typeof j> => !!j)));
  const numbers = jobs.map((j) => `${j.number} ${j.title}`.trim());
  const had = e.agreementId ? await db.agreements.get(e.agreementId) : undefined;
  if (had && had.deleted !== 1) {
    if (had.status !== 'draft') return had;
    const f = had.fields;
    const same = f.project === e.project && f.from === e.from && f.until === e.until && f.jobs === numbers.join(', ') && f['party.name'] === m.name;
    return same ? had : save(db.agreements, { ...had, fields: { ...f, 'party.name': m.name, 'party.email': f['party.email'] || m.email, project: e.project, from: e.from, until: e.until, jobs: numbers.join(', ') } });
  }
  const a = await newAgreement('designer', designerAgreementFields(m, e, numbers), m.id);
  await save(db.members, { ...m, engagement: { ...e, agreementId: a.id } });
  return a;
}

/** Is this temporary designer's agreement signed (online or on paper)? */
export async function agreementSigned(m: Pick<Member, 'engagement'>): Promise<boolean> {
  const id = m.engagement?.agreementId;
  if (!id) return false;
  return isSigned(await db.agreements.get(id));
}
