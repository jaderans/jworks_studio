import { useState } from 'react';
import { Copy, ExternalLink, FileDown, Mail, Wand2 } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Dialog } from '../../components/Dialog';
import { Badge, Button, Callout, Segmented, Toggle } from '../../components/ui';
import { Field, NumberInput, Select, TextArea, TextInput } from '../../components/form';
import { settingValue } from '../../db/settings';
import { useClients, useSettingRows } from '../../hooks/data';
import { EMAIL_TEMPLATES, EMAIL_TOOLS, blankEmail, emailRates, emailTips, fillMerge } from '../../domain/emailCampaigns';
import { shopFrom } from '../../domain/print';
import { blankCampaign, saveCampaign } from '../../services/campaigns';
import { PriceListDialog } from '../printing/PriceListDialog';
import { copyText } from '../../lib/text';
import { fmtDateRange, fmtDateTime, todayISO } from '../../lib/time';
import type { Campaign, EmailCampaign, EmailResults } from '../../db/types';

type Part = 'email' | 'list' | 'results';

const RESULT_FIELDS: { key: keyof EmailResults; label: string; hint: string }[] = [
  { key: 'sent', label: 'Sent', hint: 'Emails that went out.' },
  { key: 'opens', label: 'Opens', hint: 'Only counted with tracking on.' },
  { key: 'clicks', label: 'Clicks', hint: 'Only counted with tracking on.' },
  { key: 'replies', label: 'Replies', hint: 'Counted as leads.' },
  { key: 'unsubscribes', label: 'Unsubscribes', hint: '' },
  { key: 'failures', label: 'Failures', hint: 'Bounced or couldn’t send.' },
];

/** Make or change an email campaign: the email (from a ready-made one or your own), the list and how it was sent, and the results. */
export function EmailCampaignDialog({ campaign, onClose }: { campaign: Campaign | 'new'; onClose: () => void }) {
  const app = useApp();
  const rows = useSettingRows();
  const clients = useClients() ?? [];
  const business = settingValue(rows, 'business');
  const rates = settingValue(rows, 'printRates');
  const shop = shopFrom(settingValue(rows, 'printShop'));
  const isNew = campaign === 'new';
  const [c, setC] = useState(() =>
    isNew ? { ...blankCampaign({ name: '', goal: 'leads', channels: [], startDate: todayISO(), endDate: todayISO() }), id: undefined as string | undefined } : { ...structuredClone(campaign) },
  );
  const [e, setE] = useState<EmailCampaign>(() => (isNew ? blankEmail() : blankEmail(campaign.email)));
  const [part, setPart] = useState<Part>('email');
  const [tpl, setTpl] = useState(EMAIL_TEMPLATES[0].id);
  const [sample, setSample] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const before = isNew ? null : JSON.stringify(campaign.email?.results ?? null);
  const rt = emailRates(e);
  const setResult = (k: keyof EmailResults, n: number | null) => setE({ ...e, results: { ...e.results, [k]: Math.max(0, Math.floor(n ?? 0)) } });

  const applyTemplate = async () => {
    const t = EMAIL_TEMPLATES.find((x) => x.id === tpl);
    if (!t) return;
    if ((e.subject.trim() || e.body.trim()) && !(await app.confirm({ title: `Use “${t.name}”?`, message: 'It replaces the subject and the email you have now.', confirmLabel: 'Use it' }))) return;
    const out = t.build({ business, rates, shop });
    setE({ ...e, ...out, mergeField: t.mergeField, attachment: t.attachment || e.attachment, templateId: t.id });
    if (!c.name.trim()) setC({ ...c, name: `${t.name}, ${new Date().toLocaleString('en-PH', { month: 'long', year: 'numeric' })}` });
    app.toast(`“${t.name}” is in. The prices come from your printing price lists.`, { tone: 'good' });
  };
  const copy = async (text: string, what: string) => app.toast((await copyText(text)) ? `${what} copied` : 'Couldn’t copy it', { tone: 'good' });

  const save = async () => {
    setBusy(true);
    try {
      const resultsChanged = JSON.stringify(e.results) !== before;
      const email: EmailCampaign = { ...e, subject: e.subject.trim(), mergeField: e.mergeField.trim() || 'Organizations', resultsAt: resultsChanged && e.results.sent ? Date.now() : e.resultsAt };
      const endDate = c.endDate && c.endDate >= c.startDate ? c.endDate : c.startDate;
      // Results in means it went out: Done once it has ended, else Sending.
      const status = c.status === 'draft' && email.results.sent > 0 ? (endDate < todayISO() ? 'done' : 'active') : c.status;
      await saveCampaign({ ...c, name: c.name.trim(), channels: [], email, endDate, status });
      app.toast(isNew ? 'Email campaign saved' : 'Saved', { tone: 'good' });
      onClose();
    } catch (err) {
      app.toast(err instanceof Error ? err.message : 'Couldn’t save it', { tone: 'bad' });
    } finally {
      setBusy(false);
    }
  };
  const t = EMAIL_TEMPLATES.find((x) => x.id === tpl);
  const tag = `{{ ${e.mergeField || 'Organizations'} }}`;

  return (
    <Dialog
      open
      onClose={onClose}
      size="wide"
      fullPhone
      title={isNew ? 'New email campaign' : `Edit ${c.name}`}
      footer={
        <>
          <span className="grow" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !c.name.trim() || !c.startDate} onClick={save}>
            {isNew ? 'Save email campaign' : 'Save'}
          </Button>
        </>
      }
    >
      <Segmented<Part>
        label="Part"
        value={part}
        onChange={setPart}
        options={[
          { value: 'email', label: 'The email' },
          { value: 'list', label: 'List & sending' },
          { value: 'results', label: 'Results' },
        ]}
      />
      {part === 'email' ? (
        <div className="stack">
          <div className="form-grid">
            <Field label="Campaign name" htmlFor="ec-name" className="span-2">
              <TextInput id="ec-name" value={c.name} onChange={(ev) => setC({ ...c, name: ev.target.value })} placeholder="e.g. Stickers for orgs, December" />
            </Field>
          </div>
          <div className="card soft stack tight">
            <Field label="Ready-made email" htmlFor="ec-tpl" hint={t?.use}>
              <div className="row wrap">
                <Select id="ec-tpl" className="grow" value={tpl} onChange={(ev) => setTpl(ev.target.value)}>
                  {EMAIL_TEMPLATES.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </Select>
                <Button onClick={() => void applyTemplate()}>
                  <Wand2 size={16} /> Use this email
                </Button>
              </div>
            </Field>
          </div>
          <Field label="Subject" htmlFor="ec-subject">
            <TextInput id="ec-subject" value={e.subject} onChange={(ev) => setE({ ...e, subject: ev.target.value })} placeholder="Stickers for {{ Organizations }}?" />
          </Field>
          <Field label="Email" htmlFor="ec-body" hint={`${tag} is replaced with each row’s value from the list’s “${e.mergeField || 'Organizations'}” column when the tool sends it.`}>
            <TextArea id="ec-body" rows={14} value={e.body} onChange={(ev) => setE({ ...e, body: ev.target.value })} />
          </Field>
          <div className="form-grid">
            <Field label="List column for the merge tag" htmlFor="ec-merge" hint="The column’s name in the Google Sheet, exactly.">
              <TextInput id="ec-merge" value={e.mergeField} onChange={(ev) => setE({ ...e, mergeField: ev.target.value.replace(/[{}]/g, '') })} />
            </Field>
            <Field label="Preview it for" htmlFor="ec-sample" hint="A name from the list, to read it as they will.">
              <TextInput id="ec-sample" value={sample} onChange={(ev) => setSample(ev.target.value)} placeholder="e.g. UPV Art Society" />
            </Field>
          </div>
          {sample.trim() && (e.subject || e.body) ? (
            <div className="card email-preview" aria-label="Email preview">
              <b>{fillMerge(e.subject, e.mergeField, sample.trim())}</b>
              <pre>{fillMerge(e.body, e.mergeField, sample.trim())}</pre>
            </div>
          ) : null}
          <div className="row wrap">
            <Button size="sm" disabled={!e.subject} onClick={() => void copy(e.subject, 'Subject')}>
              <Copy size={15} /> Copy the subject
            </Button>
            <Button size="sm" disabled={!e.body} onClick={() => void copy(e.body, 'Email')}>
              <Copy size={15} /> Copy the email
            </Button>
            <span className="grow" />
            <Button size="sm" variant="ghost" onClick={() => setListOpen(true)}>
              <FileDown size={15} /> Printing price list to attach
            </Button>
          </div>
          <Field label="Attachment" htmlFor="ec-attach" hint="What went with the email, for your records.">
            <TextInput id="ec-attach" value={e.attachment} onChange={(ev) => setE({ ...e, attachment: ev.target.value })} placeholder="Printing price list (PDF)" />
          </Field>
        </div>
      ) : null}
      {part === 'list' ? (
        <div className="form-grid">
          <Field label="For" htmlFor="ec-client">
            <Select id="ec-client" value={c.clientId ?? ''} onChange={(ev) => setC({ ...c, clientId: ev.target.value || null })}>
              <option value="">JoshWorks (our own)</option>
              {clients.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="ec-status">
            <Select id="ec-status" value={c.status} onChange={(ev) => setC({ ...c, status: ev.target.value as Campaign['status'] })}>
              <option value="draft">Draft</option>
              <option value="active">Sending</option>
              <option value="paused">Paused</option>
              <option value="done">Done</option>
            </Select>
          </Field>
          <Field label="Started" htmlFor="ec-start">
            <input id="ec-start" type="date" className="input" value={c.startDate} onChange={(ev) => setC({ ...c, startDate: ev.target.value })} />
          </Field>
          <Field label="Ended" htmlFor="ec-end" error={c.endDate && c.startDate && c.endDate < c.startDate ? 'The end is before the start.' : undefined}>
            <input id="ec-end" type="date" className="input" min={c.startDate || undefined} value={c.endDate} onChange={(ev) => setC({ ...c, endDate: ev.target.value })} />
          </Field>
          <Field label="Recipient list" htmlFor="ec-list" hint="The Google Sheet or list’s name.">
            <TextInput id="ec-list" value={e.listName} onChange={(ev) => setE({ ...e, listName: ev.target.value })} placeholder="e.g. Student orgs, Iloilo" />
          </Field>
          <Field label="Recipients" htmlFor="ec-recipients" hint="Everyone on the list.">
            <NumberInput id="ec-recipients" decimals={false} min={0} value={e.recipients} onChange={(n) => setE({ ...e, recipients: Math.max(0, n ?? 0) })} />
          </Field>
          <Field label="Link to the list" htmlFor="ec-url" className="span-2" hint="Only the team can open it; it never goes in an email.">
            <TextInput id="ec-url" value={e.listUrl} onChange={(ev) => setE({ ...e, listUrl: ev.target.value })} placeholder="https://docs.google.com/spreadsheets/…" />
          </Field>
          <Field label="Sent with" htmlFor="ec-tool">
            <Select id="ec-tool" value={e.tool} onChange={(ev) => setE({ ...e, tool: ev.target.value })}>
              {EMAIL_TOOLS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Time between emails" htmlFor="ec-throttle" hint="Mailmeteor’s throttling. A few minutes apart keeps Gmail from flagging you.">
            <NumberInput id="ec-throttle" decimals={false} min={0} value={e.throttleSec} onChange={(n) => setE({ ...e, throttleSec: n })} suffix="sec" />
          </Field>
          <div className="span-2 stack tight">
            <Toggle id="ec-tracking" checked={e.tracking} onChange={(v) => setE({ ...e, tracking: v })} label="Open and click tracking was on" />
            <Toggle id="ec-unsub" checked={e.unsubscribe} onChange={(v) => setE({ ...e, unsubscribe: v })} label="It had an unsubscribe link" />
          </div>
          <Field label="The offer" htmlFor="ec-offer" className="span-2" hint="One clear offer, e.g. a free quote and proof.">
            <TextInput id="ec-offer" value={c.offer} onChange={(ev) => setC({ ...c, offer: ev.target.value })} />
          </Field>
          <Field label="Notes" htmlFor="ec-notes" className="span-2">
            <TextArea id="ec-notes" rows={3} value={c.notes} onChange={(ev) => setC({ ...c, notes: ev.target.value })} />
          </Field>
        </div>
      ) : null}
      {part === 'results' ? (
        <div className="stack">
          <p className="muted small">Copy the numbers from {e.tool === 'Other' ? 'the sending tool' : e.tool}&rsquo;s campaign page. Opens, clicks, replies and unsubscribes are out of the emails sent; failures are out of everyone on the list.</p>
          <div className="form-grid email-results-grid">
            {RESULT_FIELDS.map((f) => (
              <Field key={f.key} label={f.label} htmlFor={`ec-r-${f.key}`} hint={f.key === 'sent' ? f.hint : `${f.key === 'failures' ? rt.failures : rt[f.key as 'opens']}%${f.hint ? ` · ${f.hint}` : ''}`}>
                <NumberInput id={`ec-r-${f.key}`} decimals={false} min={0} value={e.results[f.key]} onChange={(n) => setResult(f.key, n)} />
              </Field>
            ))}
          </div>
          {e.results.sent + e.results.failures > Math.max(e.recipients, 0) && e.recipients ? <Callout tone="warn">Sent and failed add up to more than the {e.recipients} recipients. Check the numbers.</Callout> : null}
        </div>
      ) : null}
      {listOpen ? <PriceListDialog rates={rates} shop={shop} onClose={() => setListOpen(false)} /> : null}
    </Dialog>
  );
}

/** An email campaign's results, rates and next steps, for the campaign's page. */
export function EmailPanel({ c }: { c: Campaign & { email: EmailCampaign } }) {
  const app = useApp();
  const e = c.email;
  const rt = emailRates(e);
  const tips = emailTips(e);
  const stat = (label: string, value: number, rate: number | null, tone?: 'good' | 'bad') => (
    <div className={`email-stat${tone ? ` ${tone}` : ''}`}>
      <span className="muted small">{label}</span>
      <b>{value.toLocaleString('en-PH')}</b>
      {rate !== null ? <span className="small">{rate}%</span> : null}
    </div>
  );
  const copy = async (text: string, what: string) => app.toast((await copyText(text)) ? `${what} copied` : 'Couldn’t copy it', { tone: 'good' });
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 6 }}>
        <Badge tone="teal">
          <Mail size={13} /> Email · {e.tool}
        </Badge>
        <Badge>{e.recipients.toLocaleString('en-PH')} recipients</Badge>
        <Badge tone={e.tracking ? 'good' : undefined}>Tracking {e.tracking ? 'on' : 'off'}</Badge>
        <Badge tone={e.unsubscribe ? 'good' : undefined}>Unsubscribe link {e.unsubscribe ? 'on' : 'off'}</Badge>
        {e.throttleSec ? <Badge>Every {e.throttleSec >= 60 && e.throttleSec % 60 === 0 ? `${e.throttleSec / 60} min` : `${e.throttleSec} sec`}</Badge> : null}
      </div>
      <dl className="kv">
        <dt>Dates</dt>
        <dd>{fmtDateRange(c.startDate, c.endDate || c.startDate)}</dd>
        {e.listName ? (
          <>
            <dt>List</dt>
            <dd>
              {e.listName}{' '}
              {/^https?:\/\//.test(e.listUrl) ? (
                <a href={e.listUrl} target="_blank" rel="noreferrer" aria-label="Open the list">
                  <ExternalLink size={13} />
                </a>
              ) : null}
            </dd>
          </>
        ) : null}
        {e.attachment ? (
          <>
            <dt>Attached</dt>
            <dd>{e.attachment}</dd>
          </>
        ) : null}
        {c.offer ? (
          <>
            <dt>Offer</dt>
            <dd>{c.offer}</dd>
          </>
        ) : null}
      </dl>
      <div className="stack tight">
        <h3>Results</h3>
        <div className="email-stats" aria-label="Email results">
          {stat('Sent', e.results.sent, null)}
          {stat('Opens', e.results.opens, rt.opens)}
          {stat('Clicks', e.results.clicks, rt.clicks)}
          {stat('Replies', e.results.replies, rt.replies, e.results.replies ? 'good' : undefined)}
          {stat('Unsubscribes', e.results.unsubscribes, rt.unsubscribes)}
          {stat('Failures', e.results.failures, rt.failures, rt.failures >= 3 ? 'bad' : undefined)}
        </div>
        {e.resultsAt ? <span className="tiny muted">Results copied in {fmtDateTime(e.resultsAt)}.</span> : null}
      </div>
      {tips.length ? (
        <Callout title="What to do next">
          <ul className="tight-list">
            {tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Callout>
      ) : null}
      {e.subject || e.body ? (
        <details className="card">
          <summary className="strong">The email: {e.subject || '(no subject)'}</summary>
          <pre className="email-body">{e.body}</pre>
          <div className="row wrap">
            <Button size="sm" onClick={() => void copy(e.subject, 'Subject')}>
              <Copy size={15} /> Copy the subject
            </Button>
            <Button size="sm" onClick={() => void copy(e.body, 'Email')}>
              <Copy size={15} /> Copy the email
            </Button>
          </div>
        </details>
      ) : null}
    </div>
  );
}
