import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Copy, FileDown, FileSignature, Mail, PenLine, PowerOff, ScrollText, Trash2, XOctagon } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Badge, Button, Callout, Segmented } from '../../components/ui';
import { Check, Field, Select, TextArea, TextInput } from '../../components/form';
import { Dialog } from '../../components/Dialog';
import { useSettingRows } from '../../hooks/data';
import { settingValue } from '../../db/settings';
import { alive, db } from '../../db/db';
import { remove } from '../../db/write';
import { useSyncStatus } from '../../sync/useSync';
import { AGREEMENT_KINDS, BREACH_LABEL, NOTICE_DAYS, agreementFee, agreementTitle, missingAgreementFields, partySigner, terminationEndsOn } from '../../domain/agreements';
import { markSignedOnPaper, saveAgreement, terminateAgreement } from '../../services/agreements';
import { agreementEmail } from '../../email/templates';
import { emailReady, sendEmail } from '../../email/send';
import { copyText } from '../../lib/text';
import { parseMoney, peso, sum } from '../../lib/money';
import { fmtDateTime, fmtIsoDate, isoDate, todayISO } from '../../lib/time';
import { safeFileName } from '../../lib/files';
import type { Agreement, Termination } from '../../db/types';

const links = () => import('../../sync/clientLinks');

export const AGREEMENT_STATUS: Record<Agreement['status'], { label: string; tone?: 'good' | 'yellow' | 'teal' | 'warn' }> = {
  draft: { label: 'Draft' },
  sent: { label: 'Waiting for their signature', tone: 'yellow' },
  signed: { label: 'Signed', tone: 'good' },
  ended: { label: 'Ended' },
};

export const agreementFileName = (a: Agreement, what = agreementTitle(a)) => `${safeFileName(`${a.number} ${a.fields['party.name'] || ''} ${what}`)}.pdf`;

/**
 * One agreement: its terms, the PDF with the owner's signature, the link they
 * sign on, and ending it early under its own clause.
 */
export function AgreementDialog({ agreement, onClose, onChanged }: { agreement: Agreement | null; onClose: () => void; onChanged?: (a: Agreement) => void }) {
  const app = useApp();
  const sync = useSyncStatus();
  const rows = useSettingRows();
  const business = settingValue(rows, 'business');
  const email = settingValue(rows, 'email');
  const [a, setA] = useState<Agreement | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [ending, setEnding] = useState(false);
  if (agreement && loaded !== `${agreement.id}:${agreement.updatedAt}`) {
    setA(agreement);
    setLoaded(`${agreement.id}:${agreement.updatedAt}`);
  }
  if (!agreement && loaded) {
    setLoaded(null);
    setA(null);
  }
  if (!agreement || !a) return null;
  const def = AGREEMENT_KINDS[a.kind];
  const locked = a.status === 'signed' || a.status === 'ended';
  const cloudOk = sync.enabled && !!sync.access && sync.access.role !== 'designer';
  const missing = missingAgreementFields(a);
  const to = a.fields['party.email']?.trim();
  const setF = (k: string, v: string) => setA({ ...a, fields: { ...a.fields, [k]: v } });

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      app.toast(e instanceof Error ? e.message : 'That didn’t work', { tone: 'bad', ms: 9000 });
    } finally {
      setBusy('');
    }
  };
  const keep = async (): Promise<Agreement> => {
    const saved = await saveAgreement(a);
    setA(saved);
    onChanged?.(saved);
    if (saved.link?.status === 'open') await (await links()).refreshAgreementLink(saved).catch(() => undefined);
    return saved;
  };
  const pdfDoc = async (x: Agreement) => (await import('../../reports/studioDocs')).buildAgreementPdf(x, business);
  const download = (x: Agreement) =>
    run('pdf', async () => {
      const { deliverPdf } = await import('../../reports/pdf');
      await deliverPdf(await pdfDoc(x), agreementFileName(x));
    });
  const notice = (x: Agreement) =>
    run('notice', async () => {
      const [{ buildTerminationNoticePdf }, { deliverPdf }] = await Promise.all([import('../../reports/studioDocs'), import('../../reports/pdf')]);
      await deliverPdf(await buildTerminationNoticePdf(x, business), agreementFileName(x, 'notice of termination'));
    });
  const after = async (next: Agreement) => {
    setA(next);
    onChanged?.(next);
    // A temporary designer's access follows their agreement (the owner's devices write it).
    if (next.memberId) await import('../../sync/cloud').then((m) => m.refreshTempAccess()).catch(() => undefined);
  };

  const link = a.link;
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        size="wide"
        fullPhone
        title={
          <span className="row wrap" style={{ gap: 8 }}>
            <span className="mono muted">{a.number}</span> {def.title}
          </span>
        }
        footer={
          <>
            {a.status === 'draft' ? (
              <Button
                variant="danger"
                size="sm"
                onClick={() =>
                  run('delete', async () => {
                    if (!(await app.confirm({ title: `Delete ${a.number}?`, message: 'Only drafts can be deleted.', confirmLabel: 'Delete', tone: 'danger' }))) return;
                    await remove(db.agreements, a.id);
                    onClose();
                  })
                }
              >
                <Trash2 size={16} /> Delete
              </Button>
            ) : null}
            <span className="grow" />
            <Button disabled={!!busy} onClick={() => run('pdf', async () => download(locked ? a : await keep()))}>
              <FileDown size={16} /> {busy === 'pdf' ? 'Making…' : 'PDF'}
            </Button>
            {!locked ? (
              <Button
                variant="primary"
                disabled={!!busy}
                onClick={() =>
                  run('save', async () => {
                    await keep();
                    app.toast('Saved', { tone: 'good' });
                  })
                }
              >
                Save
              </Button>
            ) : (
              <Button onClick={onClose}>Close</Button>
            )}
          </>
        }
      >
        <div className="stack">
          <div className="row wrap between">
            <span className="small muted">{def.purpose}</span>
            <Badge tone={AGREEMENT_STATUS[a.status].tone}>{AGREEMENT_STATUS[a.status].label}</Badge>
          </div>
          {a.signedOnline ? (
            <Callout tone="good" title={`Signed online by ${a.signedOnline.name}`}>
              {fmtDateTime(a.signedOnline.at)}. Their signature prints on the PDF.
            </Callout>
          ) : a.status === 'signed' || (a.status === 'ended' && a.signedAt) ? (
            <Callout tone="good" title="Signed">
              Marked as signed on {a.signedAt ? fmtIsoDate(isoDate(a.signedAt)) : 'paper'}.
            </Callout>
          ) : null}
          {a.termination ? (
            <Callout tone="warn" title={`Ended early: ${a.termination.how === 'notice' ? `${NOTICE_DAYS} days’ notice` : BREACH_LABEL[a.termination.breach ?? 'other']}`}>
              <div className="stack tight">
                <span>
                  Last day {fmtIsoDate(a.termination.endsOn)}
                  {a.kind === 'designer' ? ` · ${peso(a.termination.settled)} for the accepted work` : ''}
                  {a.termination.reason ? ` · ${a.termination.reason}` : ''}
                </span>
                <div>
                  <Button size="sm" disabled={!!busy} onClick={() => notice(a)}>
                    <ScrollText size={15} /> {busy === 'notice' ? 'Making…' : 'Notice of termination (PDF)'}
                  </Button>
                </div>
              </div>
            </Callout>
          ) : null}
          {locked ? <p className="tiny muted">Signed agreements can’t be edited. To change the terms, end this one and make a new agreement.</p> : null}

          <div className="form-grid">
            {def.fields.map((f) => {
              const id = `ag-${f.key.replace(/\W/g, '-')}`;
              const v = a.fields[f.key] ?? '';
              const label = `${f.label}${f.required ? '' : ' (optional)'}`;
              return (
                <Field key={f.key} label={label} htmlFor={id} hint={f.hint} className={f.type === 'lines' ? 'span-2' : undefined}>
                  {f.type === 'lines' ? (
                    <TextArea id={id} rows={3} readOnly={locked} value={v} onChange={(e) => setF(f.key, e.target.value)} />
                  ) : (
                    <TextInput
                      id={id}
                      readOnly={locked}
                      type={f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : 'text'}
                      inputMode={f.type === 'money' || f.type === 'pct' ? 'decimal' : undefined}
                      value={v}
                      onChange={(e) => setF(f.key, e.target.value)}
                    />
                  )}
                </Field>
              );
            })}
          </div>
          <Check
            id="ag-sig"
            checked={a.useSignature !== false}
            disabled={locked}
            onChange={(v) => setA({ ...a, useSignature: v })}
            label="Print my saved signature"
            sub={business.signature ? `It prints above ${business.signatory || 'the studio’s'} name.` : 'No signature saved yet: add it in Settings → Business.'}
          />
          <Field label="Notes (only the studio sees these)" htmlFor="ag-notes">
            <TextArea id="ag-notes" rows={2} value={a.notes} onChange={(e) => setA({ ...a, notes: e.target.value })} />
          </Field>

          {!locked ? (
            <section className="card stack tight">
              <div className="row wrap between">
                <b>Sign online</b>
                {link ? <Badge tone={link.status === 'open' ? 'yellow' : link.status === 'off' ? undefined : 'good'}>{link.status === 'open' ? 'Waiting for their signature' : link.status === 'off' ? 'Turned off' : 'Received'}</Badge> : null}
              </div>
              <span className="small muted">
                {partySigner(a) || 'They'} read it and sign with a finger on their phone. Their signature comes back into this agreement by itself
                {a.kind === 'designer' ? ', and their access opens on the first day.' : '.'}
              </span>
              {missing.length ? <span className="small">Fill in first: {missing.join(', ')}.</span> : null}
              {!cloudOk ? <span className="small">Signing links need cloud sync: sign in as the owner in Settings → Cloud sync.</span> : null}
              {link?.status === 'open' ? (
                <>
                  <TextInput aria-label="Signing link" readOnly value={link.url} onFocus={(e) => e.target.select()} />
                  <span className="tiny muted">Works until {fmtIsoDate(isoDate(link.expiresAt))}.</span>
                </>
              ) : null}
              <div className="row wrap" style={{ gap: 8 }}>
                <Button
                  variant={link?.status === 'open' ? undefined : 'primary'}
                  disabled={!cloudOk || !!busy || missing.length > 0}
                  onClick={() =>
                    run('link', async () => {
                      const next = await (await links()).makeAgreementLink(await keep());
                      setA(next);
                      onChanged?.(next);
                      if (next.link && (await copyText(next.link.url))) app.toast('Signing link made and copied. Paste it in Messenger, or email it from here.', { tone: 'good' });
                    })
                  }
                >
                  <FileSignature size={16} /> {busy === 'link' ? 'Making…' : link?.status === 'open' ? 'Make a new link' : 'Make the signing link'}
                </Button>
                {link?.status === 'open' ? (
                  <>
                    <Button onClick={async () => app.toast((await copyText(link.url)) ? 'Link copied' : 'Couldn’t copy; select the link and copy it', { tone: 'good' })}>
                      <Copy size={16} /> Copy
                    </Button>
                    <Button
                      disabled={!!busy || !to || !emailReady(email)}
                      title={!to ? 'Add their email first' : !emailReady(email) ? 'Connect the studio Gmail in Settings → Email' : undefined}
                      onClick={() =>
                        run('email', async () => {
                          const saved = await keep();
                          const [{ renderPdf }] = await Promise.all([import('../../reports/pdf')]);
                          await sendEmail(
                            { email: to!, name: partySigner(saved) },
                            agreementEmail(business, { name: partySigner(saved), number: saved.number, title: agreementTitle(saved), signUrl: link.url, project: saved.fields.project || saved.fields.campaign }),
                            { what: `agreement ${saved.number}`, attachments: [{ name: agreementFileName(saved), blob: await renderPdf(await pdfDoc(saved)) }] },
                          );
                          app.toast(`Emailed to ${to}`, { tone: 'good' });
                        })
                      }
                    >
                      <Mail size={16} /> {busy === 'email' ? 'Sending…' : 'Email it'}
                    </Button>
                    <Button variant="ghost" disabled={!!busy} onClick={() => run('off', async () => after(await (await links()).turnOffAgreementLink(a)))}>
                      <PowerOff size={16} /> Turn off
                    </Button>
                  </>
                ) : null}
              </div>
              <div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!!busy || missing.length > 0}
                  onClick={() =>
                    run('paper', async () => {
                      if (!(await app.confirm({ title: `Mark ${a.number} as signed?`, message: 'Use this when they signed the printed copy. Keep the signed paper or a photo of it.', confirmLabel: 'Mark as signed' }))) return;
                      await after(await markSignedOnPaper(await keep()));
                    })
                  }
                >
                  <PenLine size={15} /> Signed on paper
                </Button>
              </div>
            </section>
          ) : null}

          {a.status === 'signed' || a.status === 'sent' ? (
            <section className="card stack tight">
              <b>End it early</b>
              <span className="small muted">
                Under “Ending the Agreement”: with {NOTICE_DAYS} days’ written notice, or at once for a serious breach (confidentiality, copied work, misconduct). The app makes the notice of termination with your signature.
              </span>
              <div>
                <Button variant="danger" size="sm" onClick={() => setEnding(true)}>
                  <XOctagon size={15} /> End the agreement
                </Button>
              </div>
            </section>
          ) : null}
        </div>
      </Dialog>
      {ending ? (
        <TerminateDialog
          agreement={a}
          onClose={() => setEnding(false)}
          onEnded={async (next) => {
            setEnding(false);
            await after(next);
            app.toast(`${next.number} ended. Download the notice of termination to send them.`, { tone: 'good', ms: 9000, action: { label: 'Notice', onClick: () => void notice(next) } });
          }}
        />
      ) : null}
    </>
  );
}

/** End an agreement early: how, why, and (for a designer) what the accepted work is paid. */
export function TerminateDialog({ agreement: a, onClose, onEnded }: { agreement: Agreement; onClose: () => void; onEnded: (a: Agreement) => Promise<void> }) {
  const app = useApp();
  const [how, setHow] = useState<Termination['how']>('notice');
  const [breach, setBreach] = useState<NonNullable<Termination['breach']>>('confidentiality');
  const [reason, setReason] = useState('');
  const fee = agreementFee(a);
  const [settled, setSettled] = useState(fee ? String(fee / 100) : '');
  const [busy, setBusy] = useState(false);
  const designer = a.kind === 'designer';
  const paid = useLivePaid(a.memberId);
  const ends = terminationEndsOn(how, todayISO(), a.fields.until);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`End ${a.number} early`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            disabled={busy || (how === 'breach' && !reason.trim())}
            onClick={async () => {
              setBusy(true);
              try {
                await onEnded(await terminateAgreement(a, { how, breach, reason, settled: designer ? (parseMoney(settled) ?? 0) : 0 }));
              } catch (e) {
                app.toast(e instanceof Error ? e.message : 'Could not end it', { tone: 'bad' });
              } finally {
                setBusy(false);
              }
            }}
          >
            <XOctagon size={16} /> End the agreement
          </Button>
        </>
      }
    >
      <div className="stack">
        <Segmented<Termination['how']>
          label="How it ends"
          value={how}
          onChange={setHow}
          options={[
            { value: 'notice', label: `${NOTICE_DAYS} days’ notice` },
            { value: 'breach', label: 'At once, for a breach' },
          ]}
        />
        <span className="small">
          {how === 'notice'
            ? `The agreement ends at the close of ${fmtIsoDate(ends)}.${designer ? ' Their access closes after that day.' : ''}`
            : `The agreement ends today.${designer ? ' Their access closes now.' : ''}`}
        </span>
        {how === 'breach' ? (
          <Field label="The breach" htmlFor="tm-breach">
            <Select id="tm-breach" value={breach} onChange={(e) => setBreach(e.target.value as typeof breach)}>
              {(Object.keys(BREACH_LABEL) as (keyof typeof BREACH_LABEL)[]).map((k) => (
                <option key={k} value={k}>
                  {BREACH_LABEL[k][0].toUpperCase() + BREACH_LABEL[k].slice(1)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label={how === 'breach' ? 'What happened' : 'Reason (optional)'} htmlFor="tm-reason" hint="It prints on the notice.">
          <TextArea id="tm-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {designer ? (
          <Field label="Pay for the work you accepted (₱)" htmlFor="tm-settled" hint={`It replaces the fee of ${peso(fee)}. Paid to them so far: ${peso(paid)}. They leave the team once it is paid.`}>
            <TextInput id="tm-settled" inputMode="decimal" value={settled} onChange={(e) => setSettled(e.target.value)} />
          </Field>
        ) : null}
      </div>
    </Dialog>
  );
}

/** What a member has been paid so far. */
function useLivePaid(memberId: string | null): number {
  return (
    useLiveQuery(async () => (memberId ? sum(alive(await db.payouts.where('memberId').equals(memberId).toArray()).map((p) => p.amount)) : 0), [memberId]) ?? 0
  );
}
