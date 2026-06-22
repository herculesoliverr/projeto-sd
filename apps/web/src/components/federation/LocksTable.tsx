import { Lock, LockOpen, Hourglass } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from '../ui';
import type { LockState } from '../../lib/sim-data';
import { simLocks } from '../../lib/sim-data';
import { rideTag } from '../../lib/format';
import { SdCard } from './SdCard';

/** Cor + ÍCONE por estado do lock (nunca cor sozinha, §9.3). */
const LOCK_META: Record<
  LockState,
  { label: string; color: string; icon: LucideIcon }
> = {
  held: { label: 'Em posse', color: 'var(--success)', icon: Lock },
  waiting: { label: 'Aguardando', color: 'var(--amber)', icon: Hourglass },
  expired: { label: 'Expirado', color: 'var(--danger)', icon: LockOpen },
};

/**
 * §7.4 — Locks distribuídos (REQ 1).
 *
 * Locks por corrida: em posse / aguardando / expirado, com lease (TTL) e tempo
 * restante. `CoreClientService.acquireLock` já existe no backend, mas a leitura
 * do estado não é exposta — dados [SIM] de `sim-data.ts` até T-BE6 (§15.3).
 */
export function LocksTable() {
  return (
    <SdCard icon={Lock} title="Locks distribuídos" req="REQ 1" dep="T-BE6">
      <ul className="locks">
        {simLocks.map((lock) => {
          const meta = LOCK_META[lock.state];
          const Icon = meta.icon;
          const pct =
            lock.leaseTtlSeconds > 0
              ? Math.max(
                  0,
                  Math.min(
                    100,
                    (lock.remainingSeconds / lock.leaseTtlSeconds) * 100,
                  ),
                )
              : 0;
          return (
            <li key={lock.rideId} className="locks__row">
              <div className="locks__top">
                {/* Tag curto consistente entre os cards (§5 P2); id completo no title. */}
                <code className="locks__ride" title={lock.rideId}>
                  {rideTag(lock.rideId)} · {lock.rideId}
                </code>
                <Badge color={meta.color} dot>
                  <Icon size={12} aria-hidden="true" />
                  {meta.label}
                </Badge>
              </div>
              <div className="locks__meta">
                <span className="locks__owner">{lock.owner}</span>
                <span className="locks__lease tnum">
                  lease {lock.leaseTtlSeconds}s · resta {lock.remainingSeconds}s
                </span>
              </div>
              <div
                className="locks__bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={lock.leaseTtlSeconds}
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
            </li>
          );
        })}
      </ul>
    </SdCard>
  );
}
