import { ShieldAlert, ShieldCheck, ShieldQuestion, Timer } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CircuitBreakerState } from '@ridefleet/shared';
import { Badge } from '../ui';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';
import { SdCard } from './SdCard';
import { SdState } from './SdState';

/** Cor + ÍCONE + rótulo por estado do breaker (nunca cor sozinha, §9.3). */
const BREAKER_META: Record<
  CircuitBreakerState,
  { label: string; color: string; icon: LucideIcon }
> = {
  closed: { label: 'CLOSED', color: 'var(--success)', icon: ShieldCheck },
  'half-open': {
    label: 'HALF-OPEN',
    color: 'var(--amber)',
    icon: ShieldQuestion,
  },
  open: { label: 'OPEN', color: 'var(--danger)', icon: ShieldAlert },
};

function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

/**
 * §7.5 — Circuit breaker (REQ 4) — agora REAL (T-BE6).
 *
 * Estado do breaker client-side que protege as chamadas de saída ao Core
 * (`GET /api/federation/breakers`). É UM breaker — a dependência Core — não um por
 * parceiro (a visão por parceiro é do Core, BLOCKED_BY_CORE). CLOSED/OPEN/HALF-OPEN
 * com contador de falhas, limite, cooldown (quando OPEN) e a última transição.
 */
export function CircuitBreakerPanel() {
  const { data, loading, error, reload } = useApiResource(
    () => api.getBreakers(),
    [],
    {
      intervalMs: 5000,
    },
  );
  const breakers = data ?? [];

  return (
    <SdCard icon={ShieldAlert} title="Circuit breaker" req="REQ 4" real>
      <p className="sd-note">
        Estado <strong>real</strong> do breaker client-side sobre a dependência{' '}
        <strong>Core</strong> (1 breaker, não por parceiro). Sem o Core no ar,
        ele abre de propósito — é o comportamento defensivo esperado.
      </p>

      <SdState
        loading={loading}
        error={error}
        empty={breakers.length === 0}
        emptyLabel="Sem estado de breaker disponível."
        onRetry={reload}
      >
        <ul className="breaker">
          {breakers.map((b) => {
            const meta = BREAKER_META[b.state];
            const Icon = meta.icon;
            // `history` é oldest-first (push) — a transição mais recente é a última.
            const last =
              b.history.length > 0 ? b.history[b.history.length - 1] : null;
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
                {last ? (
                  <p className="breaker__history">
                    Última transição: {last.from.toUpperCase()} →{' '}
                    {last.to.toUpperCase()} às{' '}
                    <time className="tnum">{timeLabel(last.at)}</time>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </SdState>
    </SdCard>
  );
}
