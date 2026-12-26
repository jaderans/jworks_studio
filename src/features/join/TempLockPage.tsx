import { CalendarClock, CheckCircle2, LogOut, PauseCircle, PenLine, RefreshCw } from 'lucide-react';
import lockup from '../../assets/brand/lockup-on-light.png';
import { Button } from '../../components/ui';
import { useSyncStatus, type TempLock } from '../../sync/useSync';

const TITLE: Record<TempLock['state'], string> = {
  unsigned: 'Sign your agreement first',
  upcoming: 'Your access opens soon',
  paused: 'Your access is paused',
  ended: 'Your project with JoshWorks has ended',
};

const day = (ms: number) => new Date(ms).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

/**
 * A temporary designer outside their dates, still to sign, or paused: why they
 * can't open the studio's app right now, instead of the app.
 */
export function TempLockPage({ lock }: { lock: TempLock }) {
  const sync = useSyncStatus();
  const project = lock.project || 'your project';
  const Icon = lock.state === 'ended' ? CheckCircle2 : lock.state === 'paused' ? PauseCircle : lock.state === 'unsigned' ? PenLine : CalendarClock;
  return (
    <div className="client-link" role="main">
      <img src={lockup} alt="JoshWorks" style={{ height: 44, width: 'auto' }} />
      <section className="card pad-lg stack">
        <h1 className="row" style={{ gap: 10 }}>
          <Icon size={26} className="teal" /> {TITLE[lock.state]}
        </h1>
        <p>
          {lock.state === 'ended'
            ? `Your access for ${project} ended on ${day(lock.until - 1)}. The studio’s records were cleared from this device. Thank you for working with JoshWorks!`
            : lock.state === 'upcoming'
              ? `Your access for ${project} opens on ${day(lock.from)} and runs until ${day(lock.until - 1)}. Come back then.`
              : lock.state === 'paused'
                ? `JoshWorks paused your access for ${project}. Message the studio if you need it back.`
                : `JoshWorks sent you a Project-Based Designer Agreement for ${project}. Open its link and sign it; your access opens once it’s signed.`}
        </p>
        {lock.state === 'ended' ? <p className="small muted">Your pay statements stay in your messages and email. For anything still owed, message the studio.</p> : null}
        <div className="row wrap" style={{ gap: 8 }}>
          {lock.state !== 'ended' ? (
            <Button
              variant="primary"
              onClick={() => void import('../../sync/cloud').then((m) => m.syncNow())}
              disabled={sync.state === 'syncing'}
            >
              <RefreshCw size={16} /> {sync.state === 'syncing' ? 'Checking…' : 'Check again'}
            </Button>
          ) : null}
          <Button onClick={() => void import('../../sync/cloud').then((m) => m.signOutCloud())}>
            <LogOut size={16} /> Sign out
          </Button>
        </div>
      </section>
    </div>
  );
}
