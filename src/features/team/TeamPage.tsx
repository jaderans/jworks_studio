import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { CalendarClock, FileSignature, KeyRound, Link2, Pause, Pencil, Play, Plus, Send, Trash2, UserCheck, UserPlus } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Badge, Button, Callout, IconButton, Loading, PageHeader, Segmented, Toggle } from '../../components/ui';
import { Field, Select, TextArea, TextInput } from '../../components/form';
import { AgreementDialog } from '../agreements/AgreementDialog';
import { DESIGNER_ACCESS_NOTE, ENGAGEMENT_LABEL, daysLeft, engagementState, finishCheck, formatWindow, isSigned, type EngagementState } from '../../domain/agreements';
import { designerAgreementFor, finishEngagement, pauseAccess } from '../../services/agreements';
import { isApproved } from '../../domain/jobs';
import { addDays, todayISO } from '../../lib/time';
import { sum } from '../../lib/money';
import { FilterBar } from '../../components/FilterBar';
import { Dialog } from '../../components/Dialog';
import { MemberDot } from '../../components/people';
import { useAgreements, useEarnings, useJobs, useMembers, usePayouts } from '../../hooks/data';
import { useSyncStatus } from '../../sync/useSync';
import { ROLE_HINT, ROLE_LABEL, deleteMember, saveMember, setMemberActive, skillsFromRole } from '../../services/team';
import { SERVICE_LABEL } from '../../domain/campaignTemplates';
import { getLocal, setLocal } from '../../db/local';
import { db } from '../../db/db';
import { isOpen } from '../../domain/jobs';
import { LoginDialog, type LoginToSend } from './LoginDialog';
import { copyText } from '../../lib/text';
import type { AccessRow } from '../../sync/cloud';
import type { Agreement, AppRole, JobView, Member, ServiceKey } from '../../db/types';

export default function TeamPage() {
  const app = useApp();
  const members = useMembers();
  const jobs = useJobs() ?? [];
  const sync = useSyncStatus();
  const cloudOwner = sync.access?.role === 'owner';
  const [editing, setEditing] = useState<Partial<Member> | null>(null);
  const [access, setAccess] = useState<AccessRow[] | null>(null);
  const [q, setQ] = useState('');
  const [role, setRole] = useState<'' | AppRole | 'temp'>('');
  const agreements = useAgreements() ?? [];
  const earnings = useEarnings() ?? [];
  const payouts = usePayouts() ?? [];
  const [openAgreement, setOpenAgreement] = useState<Agreement | null>(null);
  const [inactive, setInactive] = useState(false);

  const loadAccess = useCallback(async () => {
    if (!cloudOwner) return;
    try {
      const { listAccess } = await import('../../sync/cloud');
      setAccess(await listAccess());
    } catch {
      setAccess(null);
    }
  }, [cloudOwner]);
  useEffect(() => {
    void loadAccess();
  }, [loadAccess, members]);

  const [login, setLogin] = useState<LoginToSend[] | null>(null);
  const [renewing, setRenewing] = useState(false);

  /** The one link for the whole team: pin it in the group chat; everyone signs in there. */
  const copySignInLink = async () => {
    const [{ getCloudConfig }, { teamSignInLink }] = await Promise.all([import('../../sync/cloud'), import('../../sync/config')]);
    const cfg = await getCloudConfig();
    if (!cfg) return;
    const ok = await copyText(teamSignInLink(cfg));
    app.toast(ok ? 'Sign-in link copied. Pin it in your team chat: everyone signs in there with their email and password.' : 'Couldn’t copy the link.', { tone: ok ? 'good' : 'bad', ms: 9000 });
  };

  /**
   * Their login: a new temporary password, or — when their email already signs
   * in to this Firebase project (JoshWorks POS shares it) — that same login,
   * with nothing new to send (null).
   */
  const newLogin = async (m: Member, studioOnly = false): Promise<LoginToSend | null> => {
    const { createTeamLogin } = await import('../../sync/cloud');
    const r = await createTeamLogin(m, { studioOnly });
    if (r.existing) return null;
    await setLocal(`login:${r.email}`, { password: r.password, at: Date.now() });
    return { member: m, email: r.email, password: r.password };
  };
  const sameAsPos = (names: string[]) =>
    app.toast(
      `${names.join(', ')} already ${names.length === 1 ? 'has a login' : 'have logins'} in this Firebase project (from JoshWorks POS): they sign in to Studio with the same email and password. Forgot it? “Email me a reset link” on the sign-in screen.`,
      { tone: 'good', ms: 12000 },
    );
  const [fixing, setFixing] = useState<Member | null>(null);
  const loginError = async (e: unknown) => {
    const { friendlyError } = await import('../../sync/cloud');
    app.toast(friendlyError(e), { tone: 'bad' });
  };

  /** Make their login (email + temporary password) and show it to send; or say they use their POS login. */
  const makeLogin = async (m: Member, studioOnly = false) => {
    try {
      const made = await newLogin(m, studioOnly);
      await loadAccess();
      if (made) setLogin([made]);
      else sameAsPos([m.name]);
    } catch (e) {
      await loginError(e);
    }
  };

  /** Someone can't sign in: the dialog with the ways to fix it. */
  const renewLogin = (m: Member) => setFixing(m);

  /**
   * Everyone but the owner, sorted out at once: the same login as JoshWorks POS
   * for those who have one in this Firebase project, a new temporary password
   * (shown in one list) for the rest.
   */
  const renewAll = async (people: Member[]) => {
    const ok = await app.confirm({
      title: 'Reset everyone’s sign-in?',
      message: `${people.map((m) => m.name).join(', ')}: anyone with a JoshWorks POS login signs in to Studio with that same email and password; everyone else gets a new temporary password to send. Logins Studio made before stop working.`,
      confirmLabel: 'Reset sign-ins',
    });
    if (!ok) return;
    setRenewing(true);
    const made: LoginToSend[] = [];
    const same: string[] = [];
    try {
      for (const m of people) {
        const r = await newLogin(m);
        if (r) made.push(r);
        else same.push(m.name);
      }
    } catch (e) {
      await loginError(e);
    } finally {
      setRenewing(false);
      await loadAccess();
      if (made.length) setLogin(made);
      if (same.length) sameAsPos(same);
    }
  };

  /** The dialog's three ways. */
  const fixWith = async (m: Member, how: 'pos' | 'email' | 'studio') => {
    setFixing(null);
    try {
      const cloud = await import('../../sync/cloud');
      if (how === 'pos') {
        await cloud.useOwnLogin(m);
        await loadAccess();
        app.toast(`${m.name} signs in to Studio with the same email and password as in JoshWorks POS. The first time, they confirm their email from a link (once, for both apps).`, { tone: 'good', ms: 12000 });
      } else if (how === 'email') {
        await cloud.sendResetEmail(m.email);
        app.toast(`A link to choose a new password is on its way to ${m.email} (tell them to check Spam). It’s one login for Studio and JoshWorks POS.`, { tone: 'good', ms: 12000 });
      } else await makeLogin(m, true);
    } catch (e) {
      await loginError(e);
    }
  };

  /** Show a login made on this device again (until they choose their own password). */
  const sendLogin = async (m: Member) => {
    const email = m.email.trim().toLowerCase();
    const saved = await getLocal<{ password: string } | null>(`login:${email}`, null);
    if (saved) setLogin([{ member: m, email, password: saved.password }]);
    else if (await app.confirm({ title: `Make ${m.name} a new password?`, message: `${m.name}’s temporary password was made on another device, so it can’t be shown here. A new one replaces it.`, confirmLabel: 'Make a new password' }))
      await makeLogin(m);
  };

  const stillDesigners = (members ?? []).filter((m) => m.active === 1 && m.appRole === 'designer');
  const makeManagers = async () => {
    for (const m of stillDesigners) {
      const saved = await saveMember({ ...m, appRole: 'manager' });
      if (cloudOwner && saved.email) {
        const { grantAccess } = await import('../../sync/cloud');
        await grantAccess(saved).catch(() => undefined);
      }
    }
    await loadAccess();
    app.toast(`${stillDesigners.length} ${stillDesigners.length === 1 ? 'person is' : 'people are'} now Managers`, { tone: 'good' });
  };

  /** A temporary designer's dates, agreement and what still holds them on the team. */
  const tempInfo = (m: Member) => {
    const e = m.engagement;
    if (!e) return null;
    const ag = agreements.find((a) => a.id === e.agreementId) ?? null;
    const signed = isSigned(ag);
    const state: EngagementState | 'finished' = e.finishedAt ? 'finished' : engagementState(e, signed);
    const projectJobs = jobs.filter((j) => e.jobIds.includes(j.id));
    const earned = sum(earnings.filter((x) => x.memberId === m.id).map((x) => x.amount));
    const paid = sum(payouts.filter((x) => x.memberId === m.id).map((x) => x.amount));
    const check = e.finishedAt
      ? null
      : finishCheck({
          signed,
          jobs: projectJobs.map((j: JobView) => ({ id: j.id, number: j.number, title: j.title, status: j.status, deleted: j.deleted, approved: isApproved(j) })),
          owed: earned - paid,
          paid,
          fields: ag?.fields,
          terminated: !!ag?.termination,
        });
    return { e, ag, signed, state, check, projectJobs };
  };
  const refreshTemp = async () => {
    if (!cloudOwner) return;
    const { refreshTempAccess } = await import('../../sync/cloud');
    await refreshTempAccess().catch(() => undefined);
    await loadAccess();
  };
  const showAgreement = async (m: Member) => {
    try {
      setOpenAgreement(await designerAgreementFor(m));
    } catch (e) {
      app.toast(e instanceof Error ? e.message : 'Could not open the agreement', { tone: 'bad' });
    }
  };
  const togglePause = async (m: Member) => {
    const paused = !m.engagement?.paused;
    if (paused && !(await app.confirm({ title: `Pause ${m.name}’s access?`, message: 'They can’t open JoshWorks Studio until you give it back. The agreement keeps running (the access clause lets the studio pause it at any time).', confirmLabel: 'Pause access' }))) return;
    await pauseAccess(m, paused);
    await refreshTemp();
    app.toast(paused ? `${m.name}’s access is paused` : `${m.name} has access again`, { tone: 'good' });
  };
  const finish = async (m: Member) => {
    if (!(await app.confirm({ title: `Finish ${m.name}’s engagement?`, message: 'Their work is approved and they are paid in full. They become inactive, their agreement ends and their access closes.', confirmLabel: 'Finish the engagement' }))) return;
    try {
      await finishEngagement(m);
      await refreshTemp();
      app.toast(`${m.name}’s engagement is finished. Thank you, ${m.name.split(' ')[0]}!`, { tone: 'good' });
    } catch (e) {
      app.toast(e instanceof Error ? e.message : 'Could not finish it', { tone: 'bad', ms: 9000 });
    }
  };

  if (!members) return <Loading />;
  const accessByEmail = new Map((access ?? []).map((a) => [a.email, a]));
  const accessOf = (m: Member) => (m.email ? accessByEmail.get(m.email.trim().toLowerCase()) : undefined);
  const withLogins = members.filter((m) => m.active === 1 && m.appRole !== 'owner' && m.email.trim());
  const needle = q.trim().toLowerCase();
  const shown = members.filter(
    (m) =>
      (inactive || m.active === 1) &&
      (!role || (role === 'temp' ? !!m.engagement : m.appRole === role)) &&
      (!needle || `${m.name} ${m.roleLabel} ${m.email ?? ''} ${m.engagement?.project ?? ''}`.toLowerCase().includes(needle)),
  );
  // Past their last day but still held on the team: what's left to do.
  const overdue = members.flatMap((m) => {
    const t = m.active === 1 ? tempInfo(m) : null;
    return t && t.check && !t.check.ok && t.state === 'ended' && t.signed ? [{ m, reasons: t.check.reasons }] : [];
  });
  return (
    <div className="page">
      <PageHeader
        title="Team"
        subtitle="Everyone at the studio. Their colour follows them on jobs, the calendar and payouts."
        actions={
          <>
            {sync.enabled ? (
              <Button onClick={copySignInLink}>
                <Link2 size={18} /> Copy sign-in link
              </Button>
            ) : null}
            {cloudOwner && withLogins.length ? (
              <Button onClick={() => renewAll(withLogins)} disabled={renewing}>
                <KeyRound size={18} /> {renewing ? 'Resetting sign-ins…' : 'Reset everyone’s sign-in'}
              </Button>
            ) : null}
            <Button variant="primary" onClick={() => setEditing({ appRole: 'manager', skills: [] })}>
              <UserPlus size={18} /> Add person
            </Button>
          </>
        }
      />
      {!sync.enabled ? (
        <Callout tone="info" title="Connect the team’s phones">
          Turn on cloud sync in <Link to="/settings#s-sync">Settings → Cloud sync</Link>. Then add each person here with their name and email: the app makes their login with a temporary password for you to send. No email confirmation or Google account needed.
        </Callout>
      ) : !cloudOwner ? (
        <Callout tone="warn">Sign in as the owner (Settings → Cloud sync) to make logins.</Callout>
      ) : (
        <p className="small muted">Add a person with their name and email, and the app makes their login with a temporary password to send them. They sign in, choose their own password, and get a short guide to the app.</p>
      )}
      {stillDesigners.length && app.role === 'owner' ? (
        <Callout tone="info" title={`${stillDesigners.length} ${stillDesigners.length === 1 ? 'person is' : 'people are'} still Designer`}>
          <div className="row wrap between">
            <span>Designers don’t see money, quotes or contracts. Make them Managers so they see everything happening at the studio (only you change the team and settings).</span>
            <Button variant="teal" size="sm" onClick={makeManagers}>
              Make them Managers
            </Button>
          </div>
        </Callout>
      ) : null}
      {overdue.length && app.role === 'owner' ? (
        <Callout tone="warn" title="Temporary designers past their last day">
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {overdue.map(({ m, reasons }) => (
              <li key={m.id}>
                <b>{m.name}</b>: {reasons.join('; ')}. They stay on the team until this is done; to give them access for revisions, edit them and move the last day.
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}
      <FilterBar
        id="team"
        search={{ value: q, onChange: setQ, placeholder: 'Find a person' }}
        active={(role ? 1 : 0) + (inactive ? 1 : 0)}
        onClear={() => {
          setQ('');
          setRole('');
          setInactive(false);
        }}
      >
        <Select aria-label="Access" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
          <option value="">Every role</option>
          {(['owner', 'manager', 'designer'] as AppRole[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
          <option value="temp">Temporary designers</option>
        </Select>
        <Toggle id="team-inactive" checked={inactive} onChange={setInactive} label="Show inactive" />
      </FilterBar>
      <div className="card flush">
        <div className="list">
          {shown.map((m) => {
            const open = jobs.filter((j) => isOpen(j) && (j.designers.includes(m.id) || j.lead === m.id)).length;
            const acc = accessOf(m);
            const t = tempInfo(m);
            return (
              <div key={m.id} className="list-item team-row" style={m.active ? undefined : { opacity: 0.55 }}>
                <MemberDot member={m} size="lg" />
                <span className="main-text">
                  <b>
                    {m.name} {m.active ? null : <Badge>Inactive</Badge>} {t ? <Badge tone="teal">Temporary</Badge> : null}
                  </b>
                  <span>
                    {t ? `${t.e.project || 'Project'} · ${formatWindow(t.e)}` : m.roleLabel || ROLE_LABEL[m.appRole]}
                    {!t && m.skills.length ? ` · ${m.skills.map((s) => SERVICE_LABEL[s]).join(', ')}` : ''}
                  </span>
                  {t ? (
                    <span className="tiny" aria-label={`${m.name}’s engagement`}>
                      {t.state === 'finished'
                        ? 'Finished: work approved and paid'
                        : t.e.paused && t.state === 'open'
                          ? 'Access paused'
                          : t.state === 'open'
                            ? `${ENGAGEMENT_LABEL.open} · ${daysLeft(t.e)} day${daysLeft(t.e) === 1 ? '' : 's'} left`
                            : ENGAGEMENT_LABEL[t.state]}
                      {t.ag?.termination ? ' · agreement ended early' : ''}
                      {t.check && t.signed && !t.check.ok ? ` · To finish: ${t.check.reasons.join('; ')}` : t.check?.ok && t.signed ? ' · Ready to finish' : ''}
                      {t.check && t.check.downDue > 0 ? ` · Down payment due` : ''}
                    </span>
                  ) : null}
                </span>
                <span className="small muted hide-phone">{open} open job{open === 1 ? '' : 's'}</span>
                <Badge tone={m.appRole === 'owner' ? 'yellow' : m.appRole === 'manager' ? 'teal' : undefined}>{ROLE_LABEL[m.appRole]}</Badge>
                {cloudOwner ? (
                  !m.email ? (
                    <span className="muted small hide-phone">No email</span>
                  ) : !acc ? (
                    <Badge tone="warn">No login yet</Badge>
                  ) : !acc.active ? (
                    <Badge>Paused</Badge>
                  ) : acc.mustChangePassword ? (
                    <Badge tone="yellow">Temporary password</Badge>
                  ) : acc.hasLogin || m.appRole === 'owner' ? (
                    <Badge tone="good">Signed in</Badge>
                  ) : (
                    // Access on the login their email already has: their JoshWorks POS one (or an old invite).
                    <Badge tone="teal">Same login as POS</Badge>
                  )
                ) : null}
                {cloudOwner && m.email && m.appRole !== 'owner' ? (
                  !acc ? (
                    <Button size="sm" onClick={() => makeLogin(m)} aria-label={`Make ${m.name}’s login`}>
                      <KeyRound size={15} /> <span className="hide-phone">Make login</span>
                    </Button>
                  ) : acc.mustChangePassword ? (
                    <>
                      <Button size="sm" onClick={() => sendLogin(m)} aria-label={`Send ${m.name}’s login`}>
                        <Send size={15} /> <span className="hide-phone">Send login</span>
                      </Button>
                      <IconButton label={`Fix sign-in for ${m.name}`} size="sm" plain onClick={() => renewLogin(m)}>
                        <KeyRound size={16} />
                      </IconButton>
                    </>
                  ) : (
                    <Button size="sm" onClick={() => renewLogin(m)} aria-label={`Fix sign-in for ${m.name}`}>
                      <KeyRound size={15} /> <span className="hide-phone">Fix sign-in</span>
                    </Button>
                  )
                ) : null}
                {t && app.role === 'owner' ? (
                  <span className="row" style={{ gap: 4 }}>
                    <Button size="sm" onClick={() => void showAgreement(m)} aria-label={`${m.name}’s agreement`}>
                      <FileSignature size={15} /> <span className="hide-phone">Agreement</span>
                    </Button>
                    {t.signed && t.state !== 'ended' && t.state !== 'finished' ? (
                      <IconButton label={t.e.paused ? `Give ${m.name} access again` : `Pause ${m.name}’s access`} size="sm" plain onClick={() => void togglePause(m)}>
                        {t.e.paused ? <Play size={16} /> : <Pause size={16} />}
                      </IconButton>
                    ) : null}
                    {t.check?.ok && t.signed ? (
                      <Button size="sm" variant="teal" onClick={() => void finish(m)} aria-label={`Finish ${m.name}’s engagement`}>
                        <UserCheck size={15} /> <span className="hide-phone">Finish</span>
                      </Button>
                    ) : null}
                  </span>
                ) : null}
                <IconButton label={`Edit ${m.name}`} size="sm" plain onClick={() => setEditing(m)}>
                  <Pencil size={16} />
                </IconButton>
              </div>
            );
          })}
        </div>
      </div>
      <MemberDialog
        value={editing}
        onClose={() => setEditing(null)}
        onSaved={async (saved, oldEmail) => {
          const moved = !!oldEmail && oldEmail.trim().toLowerCase() !== saved.email.trim().toLowerCase();
          if (!cloudOwner) {
            if (sync.enabled && (moved || saved.email)) app.toast('Saved on this device. Sign in as the owner (Settings → Cloud sync) to update their sign-in access.', { tone: 'info' });
            return;
          }
          try {
            const { grantAccess, revokeAccess } = await import('../../sync/cloud');
            // Access follows the email: the old address stops working, the new one can sign in.
            if (moved) await revokeAccess(oldEmail).catch(() => undefined);
            if (saved.email && !(saved.appRole !== 'owner' && (moved || !oldEmail))) await grantAccess(saved);
            await loadAccess();
            // A new email gets its login (with a temporary password) right away.
            if (saved.email && saved.appRole !== 'owner' && (moved || !oldEmail)) await makeLogin(saved);
            if (saved.engagement) await refreshTemp();
          } catch (e) {
            app.toast(e instanceof Error ? e.message : 'Could not update their access', { tone: 'bad' });
          }
        }}
      />
      <LoginDialog value={login} onClose={() => setLogin(null)} />
      <AgreementDialog agreement={openAgreement} onClose={() => setOpenAgreement(null)} onChanged={(a) => setOpenAgreement(a)} />
      {fixing ? (
        <Dialog open onClose={() => setFixing(null)} title={`Fix ${fixing.name}’s sign-in`} footer={<Button onClick={() => setFixing(null)}>Cancel</Button>}>
          <div className="stack">
            <p className="small">Studio and JoshWorks POS share one Firebase project, so it’s best when {fixing.name} has one login for both: the same email and password.</p>
            <Button variant="primary" onClick={() => void fixWith(fixing, 'pos')}>
              Use the same login as JoshWorks POS
            </Button>
            <p className="tiny muted">They sign in here with the email and password they use in the POS. The first time, they confirm their email from a link.</p>
            <Button onClick={() => void fixWith(fixing, 'email')}>Email them a reset link</Button>
            <p className="tiny muted">Forgot the password? Firebase emails {fixing.email || 'them'} a link to choose a new one, for both apps.</p>
            <Button variant="ghost" onClick={() => void fixWith(fixing, 'studio')}>
              Make a Studio-only temporary password
            </Button>
            <p className="tiny muted">No email needed, but it’s a second login with its own password, for Studio only. Use it if the others don’t work.</p>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function MemberDialog({ value, onClose, onSaved }: { value: Partial<Member> | null; onClose: () => void; onSaved: (m: Member, oldEmail: string) => Promise<void> }) {
  const app = useApp();
  const allJobs = useJobs() ?? [];
  const [m, setM] = useState<Partial<Member>>({});
  const [key, setKey] = useState<string | null>(null);
  if (value && key !== (value.id ?? 'new')) {
    setM({ skills: [], ...value });
    setKey(value.id ?? 'new');
  }
  if (!value && key !== null) setKey(null);
  const skills = m.skills ?? [];
  const e = m.engagement ?? null;
  const setE = (patch: Partial<NonNullable<Member['engagement']>>) => e && setM({ ...m, engagement: { ...e, ...patch } });
  // Jobs to pick from: the open ones, plus any already on the project.
  const pickable = allJobs.filter((j) => isOpen(j) || e?.jobIds.includes(j.id));
  const tempProblem = !e ? '' : !e.project.trim() ? 'Name the project, event or design.' : !e.from || !e.until ? 'Set the first and last day.' : e.until < e.from ? 'The last day comes before the first.' : !e.jobIds.length ? 'Pick at least one job for them.' : !m.email?.trim() ? 'Add their sign-in email.' : '';
  return (
    <Dialog
      open={!!value}
      onClose={onClose}
      title={value?.id ? `Edit ${value.name}` : 'Add person'}
      footer={
        <>
          {value?.id ? (
            <>
              <Button
                variant="danger"
                onClick={async () => {
                  if (!(await app.confirm({ title: `Remove ${value.name}?`, message: 'If they have posts, mark them inactive instead.', confirmLabel: 'Remove', tone: 'danger' }))) return;
                  try {
                    await deleteMember(value.id as string);
                    if (value.email) {
                      const { revokeAccess } = await import('../../sync/cloud');
                      await revokeAccess(value.email).catch(() => undefined);
                    }
                    onClose();
                  } catch (e) {
                    app.toast(e instanceof Error ? e.message : 'Could not remove', { tone: 'bad' });
                  }
                }}
              >
                <Trash2 size={16} /> Remove
              </Button>
              <Button
                variant="ghost"
                onClick={async () => {
                  try {
                    await setMemberActive(value.id as string, value.active !== 1);
                    onClose();
                  } catch (e) {
                    app.toast(e instanceof Error ? e.message : 'Could not change', { tone: 'bad' });
                  }
                }}
              >
                {value.active === 1 ? 'Mark inactive' : 'Make active'}
              </Button>
            </>
          ) : null}
          <span className="grow" />
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!m.name?.trim()}
            onClick={async () => {
              if (tempProblem) return app.toast(tempProblem, { tone: 'bad' });
              try {
                const oldEmail = value?.email ?? '';
                let saved = await saveMember({ ...(m as Member), name: m.name!.trim() });
                // A temporary designer's agreement draft follows their project, dates and jobs.
                if (saved.engagement) {
                  await designerAgreementFor(saved);
                  saved = (await db.members.get(saved.id)) ?? saved;
                }
                await onSaved(saved, oldEmail);
                app.toast('Saved', { tone: 'good' });
                onClose();
              } catch (e) {
                app.toast(e instanceof Error ? e.message : 'Could not save', { tone: 'bad' });
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Name" htmlFor="tm-name">
          <TextInput id="tm-name" value={m.name ?? ''} onChange={(e) => setM({ ...m, name: e.target.value })} />
        </Field>
        <Field label="What they do" htmlFor="tm-role" hint="e.g. Illustrator & Character Design">
          <TextInput
            id="tm-role"
            value={m.roleLabel ?? ''}
            onChange={(e) => setM({ ...m, roleLabel: e.target.value, skills: (m.skills ?? []).length ? m.skills : skillsFromRole(e.target.value) })}
          />
        </Field>
        <Field label="Sign-in email" htmlFor="tm-email" className="span-2" hint="Any working email. Saving makes their login with a temporary password for you to send. If you change it, their access moves to the new address.">
          <TextInput id="tm-email" type="email" autoComplete="off" placeholder="name@gmail.com" value={m.email ?? ''} onChange={(e) => setM({ ...m, email: e.target.value.trim() })} />
        </Field>
      </div>
      <Toggle
        id="tm-temp"
        checked={!!e}
        onChange={(on) =>
          setM({
            ...m,
            appRole: on ? 'designer' : m.appRole === 'designer' && !value?.appRole ? 'manager' : (value?.appRole ?? m.appRole),
            engagement: on ? (value?.engagement ?? { project: '', from: todayISO(), until: addDays(todayISO(), 13), jobIds: [], agreementId: null }) : null,
          })
        }
        label="Temporary designer, for one project"
      />
      {e ? (
        <section className="card stack tight temp-box" aria-label="Temporary designer">
          <span className="small muted">
            <CalendarClock size={14} /> {DESIGNER_ACCESS_NOTE} Their pay goes in the agreement, which only you and managers see.
          </span>
          <div className="form-grid">
            <Field label="Project, event or design" htmlFor="tm-project" className="span-2">
              <TextInput id="tm-project" value={e.project} placeholder="e.g. Academic Collection shirt designs" onChange={(ev) => setE({ project: ev.target.value })} />
            </Field>
            <Field label="First day" htmlFor="tm-from">
              <TextInput id="tm-from" type="date" value={e.from} onChange={(ev) => setE({ from: ev.target.value })} />
            </Field>
            <Field label="Last day" htmlFor="tm-until" hint="Their access closes by itself after this day.">
              <TextInput id="tm-until" type="date" value={e.until} onChange={(ev) => setE({ until: ev.target.value })} />
            </Field>
          </div>
          <Field label="Their jobs">
            {pickable.length ? (
              <div className="chip-row" role="group" aria-label="Their jobs">
                {pickable.map((j) => {
                  const on = e.jobIds.includes(j.id);
                  return (
                    <button key={j.id} type="button" className="chip" aria-pressed={on} onClick={() => setE({ jobIds: on ? e.jobIds.filter((x) => x !== j.id) : [...e.jobIds, j.id] })}>
                      {j.number} {j.title}
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="small muted">No open jobs yet. Add the project’s job in Jobs first.</span>
            )}
          </Field>
          {tempProblem ? <span className="small">{tempProblem}</span> : <span className="small muted">Saving makes their agreement draft. Open it from their row to add the fee and send it to sign.</span>}
        </section>
      ) : (
        <Field label="Access">
          <Segmented<AppRole>
            label="Access"
            value={m.appRole ?? 'manager'}
            onChange={(v) => setM({ ...m, appRole: v })}
            options={(['manager', 'designer', 'owner'] as AppRole[]).map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
          />
          <span className="hint">{ROLE_HINT[m.appRole ?? 'manager']}</span>
        </Field>
      )}
      <Field label="Leads on">
        <div className="chip-row">
          {(Object.keys(SERVICE_LABEL) as ServiceKey[]).map((s) => {
            const on = skills.includes(s);
            return (
              <button key={s} type="button" className="chip" aria-pressed={on} onClick={() => setM({ ...m, skills: on ? skills.filter((x) => x !== s) : [...skills, s] })}>
                {SERVICE_LABEL[s]}
              </button>
            );
          })}
        </div>
      </Field>
      {value?.id ? (
        <Field label="Colour">
          <div className="chip-row">
            {Array.from({ length: 8 }, (_, i) => (
              <button key={i} type="button" className="chip" aria-pressed={m.color === i} onClick={() => setM({ ...m, color: i })} aria-label={`Colour ${i + 1}`}>
                <MemberDot member={{ name: m.name ?? '?', color: i }} />
              </button>
            ))}
          </div>
        </Field>
      ) : null}
      <Field label="Notes" htmlFor="tm-notes">
        <TextArea id="tm-notes" rows={2} value={m.notes ?? ''} onChange={(e) => setM({ ...m, notes: e.target.value })} />
      </Field>
      <p className="tiny muted">
        <Plus size={12} /> Designers see their jobs, the content calendar and board, and their own pay. Only owners and managers see prices, invoices and contracts.
      </p>
    </Dialog>
  );
}
