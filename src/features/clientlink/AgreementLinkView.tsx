import { useState } from 'react';
import { CheckCircle2, FileDown, PenLine } from 'lucide-react';
import lockup from '../../assets/brand/lockup-on-light.png';
import { Button, Callout } from '../../components/ui';
import { Check, Field, TextInput } from '../../components/form';
import { SignaturePad } from '../../components/SignaturePad';
import { agreementText, applyAgreementResponse, partySigner, type AgreementSnapshot } from '../../domain/agreements';
import type { LinkResponse } from '../../domain/clientLink';
import { safeFileName } from '../../lib/files';
import type { Agreement } from '../../db/types';

/**
 * What a temporary designer, an artist or a partner organization sees from
 * their signing link: the agreement in full, and a place to sign. Nothing else
 * of the studio's travels with the link.
 */
export function AgreementLinkView({ snapshot, onSubmit, preview }: { snapshot: AgreementSnapshot; onSubmit: (r: LinkResponse) => Promise<void>; preview?: boolean }) {
  const a = snapshot.agreement;
  const t = agreementText(a, snapshot.business);
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState(partySigner(a));
  const [signature, setSignature] = useState('');
  const [busy, setBusy] = useState<'' | 'send' | 'pdf'>('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState<LinkResponse | null>(null);

  const pdf = async (x: Agreement) => {
    setBusy('pdf');
    try {
      const [{ buildAgreementPdf }, { deliverPdf }] = await Promise.all([import('../../reports/studioDocs'), import('../../reports/pdf')]);
      await deliverPdf(await buildAgreementPdf(x, { ...snapshot.business, signature: snapshot.business.signature }), `${safeFileName(`${x.number} ${x.fields['party.name'] || ''} ${t.title.toLowerCase()}`)}.pdf`);
    } finally {
      setBusy('');
    }
  };

  const submit = async () => {
    setError('');
    if (!agreed) return setError('Please tick that you have read and agree to the agreement.');
    if (name.trim().length < 2) return setError('Please type your full name.');
    if (!signature) return setError('Please sign in the box.');
    const r: LinkResponse = { answers: [], agreed: true, name: name.trim(), signature, device: navigator.userAgent.slice(0, 200) };
    setBusy('send');
    try {
      await onSubmit(r);
      setSent(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That didn’t go through. Check your connection and try again.');
    } finally {
      setBusy('');
    }
  };

  if (sent)
    return (
      <div className="client-link">
        <img src={lockup} alt="JoshWorks" style={{ height: 44, width: 'auto' }} />
        <section className="card pad-lg stack">
          <h1 className="row" style={{ gap: 10 }}>
            <CheckCircle2 size={28} className="teal" /> Signed. Thank you!
          </h1>
          <p>
            JoshWorks has your signed {t.title.toLowerCase()}.
            {a.kind === 'designer' ? ' Your access to JoshWorks Studio opens on the first day; sign in with the email and password the studio sent you.' : ''}
          </p>
          <div>
            <Button variant="primary" disabled={!!busy} onClick={() => pdf(applyAgreementResponse(a, sent, Date.now()))}>
              <FileDown size={16} /> {busy === 'pdf' ? 'Making…' : 'Download your signed copy'}
            </Button>
          </div>
        </section>
      </div>
    );

  return (
    <div className="client-link">
      {preview ? <Callout tone="info">Preview: this is what they see. Nothing is sent from here.</Callout> : null}
      <div className="brand">
        <img src={lockup} alt="JoshWorks" />
      </div>
      <section className="card pad-lg stack">
        <span className="eyebrow">Agreement {a.number}</span>
        <h1 style={{ margin: 0 }}>{t.title.charAt(0) + t.title.slice(1).toLowerCase()}</h1>
        <div className="sum">
          {t.schedule.slice(0, 4).map((r) => (
            <div key={r.label}>
              <span className="tiny muted">{r.label}</span>
              <b>{r.value}</b>
            </div>
          ))}
        </div>
        <div>
          <Button disabled={!!busy} onClick={() => pdf(a)}>
            <FileDown size={16} /> {busy === 'pdf' ? 'Making…' : 'Download the agreement (PDF)'}
          </Button>
        </div>
      </section>

      <section className="card pad-lg stack" aria-label="The agreement">
        {t.parties.map((p) => (
          <p key={p} className="small" style={{ margin: 0 }}>
            {p}
          </p>
        ))}
        <h2>Whereas</h2>
        <ol type="A" className="small terms">
          {t.recitals.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
        {t.sections.map((s, i) => (
          <details key={s.title} className="disclosure" open={i < 2}>
            <summary>
              <b>
                {i + 1}. {s.title}
              </b>
            </summary>
            {s.paras.map((p) => (
              <p key={p} className="small">
                {p}
              </p>
            ))}
            {s.bullets?.length ? (
              <ul className="small terms">
                {s.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            ) : null}
          </details>
        ))}
        <h2>Schedule A</h2>
        <dl className="small agreement-schedule">
          {t.schedule.map((r) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="card pad-lg stack">
        <h2>Sign</h2>
        <Check id="ag-agree" checked={agreed} onChange={setAgreed} label="I have read, understood, and agree to this agreement and its Schedule A." />
        <Field label="Your full name" htmlFor="ag-name">
          <TextInput id="ag-name" value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
        </Field>
        <SignaturePad onChange={setSignature} label="Sign here with your finger or mouse" />
        <p className="tiny muted">Electronic signatures are as binding as handwritten ones (RA 8792). Your name, signature, and the date and time are recorded with the agreement.</p>
      </section>

      {error ? <Callout tone="warn">{error}</Callout> : null}
      <div className="row wrap between">
        <span className="small muted">{snapshot.business.signature ? 'JoshWorks has already signed.' : ''}</span>
        <Button variant="primary" size="lg" disabled={!!busy} onClick={submit}>
          <PenLine size={18} /> {busy === 'send' ? 'Sending…' : 'Sign the agreement'}
        </Button>
      </div>
    </div>
  );
}
