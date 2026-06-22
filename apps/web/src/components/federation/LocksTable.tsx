import { useEffect, useState } from 'react';
import { Lock, LockOpen, Hourglass } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { LockView } from '@ridefleet/shared';
import { Badge } from '../ui';
import { rideTag } from '../../lib/format';
import { api } from '../../api';
import { SdCard } from './SdCard';

type LockState = LockView['state'];

const LOCK_META: Record<
  LockState,
  { label: string; color: string; icon: LucideIcon }
> = {
  held: { label: 'Em posse', color: 'var(--success)', icon: Lock },
  expired: { label: 'Expirado', color: 'var(--danger)', icon: LockOpen },
  none: { label: 'Livre', color: 'var(--muted)', icon: LockOpen },
};

export function LocksTable() {
  const [locks, setLocks] = useState<LockView[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      api
        .getLocks()
        .then((data) => {
          if (!cancelled) setLocks(data);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };
    load();
    const interval = window.setInterval(load, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  return (
    <SdCard icon={Lock} title="Locks distribuídos" real>
      {loading && locks.length === 0 ? (
        <p className="sd-card__empty">Carregando…</p>
      ) : locks.length === 0 ? (
        <p className="sd-card__empty">
          Nenhuma corrida delegada com lock ativo no momento.
        </p>
      ) : (
        <ul className="locks">
          {locks.map((lock) => {
            const meta = LOCK_META[lock.state];
            const Icon = meta.icon;
            const pct =
              lock.lockExpiresAt && lock.remainingSeconds > 0
                ? Math.min(100, (lock.remainingSeconds / 60) * 100)
                : 0;
            return (
              <li key={lock.rideId} className="locks__row">
                <div className="locks__top">
                  <code className="locks__ride" title={lock.rideId}>
                    {rideTag(lock.rideId)} · {lock.rideId}
                  </code>
                  <Badge color={meta.color} dot>
                    <Icon size={12} aria-hidden="true" />
                    {meta.label}
                  </Badge>
                </div>
                <div className="locks__meta">
                  <span className="locks__owner">
                    {lock.lockHeldBy ?? '—'}
                  </span>
                  <span className="locks__lease tnum">
                    resta {lock.remainingSeconds}s
                  </span>
                </div>
                {lock.remainingSeconds > 0 && (
                  <div
                    className="locks__bar"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={60}
                    aria-valuenow={lock.remainingSeconds}
                    aria-label={`Lease restante de ${lock.rideId}`}
                  >
                    <span
                      className="locks__bar-fill"
                      style={{
                        width: `${pct}%`,
                        ['--lock-color' as string]: meta.color,
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SdCard>
  );
}
