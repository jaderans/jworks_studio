import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Handshake, Plus } from 'lucide-react';
import { useApp } from '../../app/AppContext';
import { Badge, Button, EmptyState, PageHeader, Segmented } from '../../components/ui';
import { Dialog } from '../../components/Dialog';
import { useAgreements } from '../../hooks/data';
import { AGREEMENT_KIND_LIST, AGREEMENT_KINDS, partySigner } from '../../domain/agreements';
import { newAgreement } from '../../services/agreements';
import { fmtIsoDate } from '../../lib/time';
import { AGREEMENT_STATUS, AgreementDialog } from './AgreementDialog';
import type { AgreementKind } from '../../db/types';

/**
 * Agreements with people who aren't clients: temporary designers (made from
 * Team), artists, partner organizations and funds. Each prints with the
 * owner's signature and is signed online.
 */
export function AgreementsTab() {
  const app = useApp();
  const list = useAgreements();
  const [params, setParams] = useSearchParams();
  const [kind, setKind] = useState<'' | AgreementKind>('');
  const [picking, setPicking] = useState(false);
  const openId = params.get('open');
  const open = list?.find((a) => a.id === openId) ?? null;
  const show = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('open', id);
    else next.delete('open');
    setParams(next, { replace: true });
  };
  const shown = (list ?? []).filter((a) => !kind || a.kind === kind);
  return (
    <>
      <PageHeader
        title="Agreements"
        subtitle="With temporary designers, artists and partner organizations. Each prints with your signature and they sign online."
        actions={
          <Button variant="primary" onClick={() => setPicking(true)}>
            <Plus size={18} /> New agreement
          </Button>
        }
      />
      <Segmented<'' | AgreementKind>
        label="Kind"
        value={kind}
        onChange={setKind}
        options={[{ value: '', label: 'All' }, ...AGREEMENT_KIND_LIST.map((k) => ({ value: k.key, label: k.title.replace(' Agreement', '') }))]}
      />
      {!list ? null : !shown.length ? (
        <EmptyState icon={<Handshake size={28} />} title="No agreements yet">
          Temporary designers get theirs from Team. Make one here for an artist, a partner organization or a fund.
        </EmptyState>
      ) : (
        <div className="card flush">
          <div className="list" role="list" aria-label="Agreements">
            {shown.map((a) => (
              <button key={a.id} type="button" role="listitem" className="list-item" onClick={() => show(a.id)} aria-label={`${a.number} ${AGREEMENT_KINDS[a.kind].title} with ${a.fields['party.name'] || 'someone'}`}>
                <span className="mono muted">{a.number}</span>
                <span className="main-text">
                  <b>{a.fields['party.name'] || 'No name yet'}</b>
                  <span>
                    {AGREEMENT_KINDS[a.kind].title}
                    {a.fields.project || a.fields.campaign ? ` · ${a.fields.project || a.fields.campaign}` : ''}
                    {a.fields.from && a.fields.until ? ` · ${fmtIsoDate(a.fields.from)} – ${fmtIsoDate(a.fields.until)}` : ''}
                  </span>
                </span>
                <span className="small muted hide-phone">{partySigner(a) && partySigner(a) !== a.fields['party.name'] ? partySigner(a) : ''}</span>
                <Badge tone={a.termination ? 'warn' : AGREEMENT_STATUS[a.status].tone}>{a.termination ? 'Ended early' : AGREEMENT_STATUS[a.status].label}</Badge>
              </button>
            ))}
          </div>
        </div>
      )}
      <AgreementDialog agreement={open} onClose={() => show(null)} />
      <Dialog open={picking} onClose={() => setPicking(false)} title="New agreement" footer={<Button onClick={() => setPicking(false)}>Cancel</Button>}>
        <div className="stack">
          {AGREEMENT_KIND_LIST.filter((k) => k.key !== 'designer').map((k) => (
            <button
              key={k.key}
              type="button"
              className="card pad stack tight pick-card"
              style={{ textAlign: 'left' }}
              onClick={async () => {
                setPicking(false);
                const a = await newAgreement(k.key);
                show(a.id);
                app.toast(`${a.number} made: fill it in, then make the signing link.`, { tone: 'good' });
              }}
            >
              <b>{k.title}</b>
              <span className="small muted">{k.purpose}</span>
            </button>
          ))}
          <p className="tiny muted">A temporary designer’s agreement is made from Team, with their project, dates and jobs.</p>
        </div>
      </Dialog>
    </>
  );
}
