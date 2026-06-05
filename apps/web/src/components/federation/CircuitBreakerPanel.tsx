import { ShieldAlert, ShieldCheck, ShieldQuestion, Timer } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from '../ui';
import type { BreakerState } from '../../lib/sim-data';
import { simBreakers } from '../../lib/sim-data';
import { SdCard } from './SdCard';

/** Cor + ÍCONE + rótulo por estado do breaker (nunca cor sozinha, §9.3). */
const BREAKER_META: Record<BreakerState, { label: string; color: string; icon: LucideIcon }> = {
  closed: { label: 'CLOSED', color: 'var(--success)', icon: ShieldCheck },
  'half-open': { label: 'HALF-OPEN', color: 'var(--amber)', icon: ShieldQuestion },
  open: { label: 'OPEN', color: 'var(--danger)', icon: ShieldAlert },
};

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(d);
}

/**
 * §7.5 — Circuit breaker (REQ 4).
 *
 * Estado por parceiro (CLOSED / OPEN / HALF-OPEN) com contador de falhas, limite,
 * timer de cooldown (quando OPEN) e histórico de transições. Depende de o
 * backend/Core expor o estado do breaker — dados [SIM] até T-BE6 (§15.3).
 */
export function CircuitBreakerPanel() {
  return (
    <SdCard icon={ShieldAlert} title="Circuit breaker" req="REQ 4" dep="T-BE6">
      <ul className="breaker">
        {simBreakers.map((b) => {
          const meta = BREAKER_META[b.state];
          const Icon = meta.icon;
          return (
            <li key={b.serviceId} className="breaker__row">
              <div className="breaker__top">
                <span className="breaker__name">{b.serviceName}</span>
                <Badge color={meta.color} dot>
                  <Icon size={12} aria-hidden="true" />
                  {meta.label}
                </Badge>
              </div>
              <div className="breaker__meta">
                <span className="breaker__fails tnum">
                  falhas {b.failureCount}/{b.failureThreshold}
                </span>
                {b.state === 'open' && b.cooldownSeconds != null ? (
                  <span className="breaker__cooldown tnum">
                    <Timer size={12} aria-hidden="true" />
                    sonda em {b.cooldownSeconds}s
                  </span>
                ) : null}
              </div>
              {b.history.length > 0 ? (
                <p className="breaker__history">
                  Última transição: {b.history[0].from.toUpperCase()} →{' '}
                  {b.history[0].to.toUpperCase()} às{' '}
                  <time className="tnum">{timeLabel(b.history[0].at)}</time>
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </SdCard>
  );
}
