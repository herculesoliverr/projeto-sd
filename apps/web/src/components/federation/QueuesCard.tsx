import { ArrowDownLeft, ArrowUpRight, Home, Split } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';
import { SdCard } from './SdCard';
import { SdState } from './SdState';

type Flow = {
  key: string;
  label: string;
  value: number;
  color: string;
  icon: LucideIcon;
};

/**
 * §7.1 — Locais vs delegadas (in/out) — agora REAL (T-BE5).
 *
 * Repartição de domínio das corridas (frota local · delegadas para fora · recebidas
 * de parceiros) de `GET /api/rides/stats` (`RideFlowStats`, agregado do banco). As
 * filas operacionais (entrada/saída/pendentes) já estão nos KPIs de saúde acima e
 * NÃO são duplicadas aqui — este card é a visão por origem de domínio (§10.7).
 */
export function QueuesCard() {
  const { data, loading, error, reload } = useApiResource(
    () => api.getRideFlowStats(),
    [],
    {
      intervalMs: 5000,
    },
  );

  const flows: Flow[] = data
    ? [
        {
          key: 'local',
          label: 'Locais (frota RideBridge)',
          value: data.local,
          color: 'var(--bridge-orange)',
          icon: Home,
        },
        {
          key: 'out',
          label: 'Delegadas para parceiros (saída)',
          value: data.delegatedOut,
          color: 'var(--amber)',
          icon: ArrowUpRight,
        },
        {
          key: 'in',
          label: 'Recebidas de parceiros (entrada)',
          value: data.delegatedIn,
          color: 'var(--info)',
          icon: ArrowDownLeft,
        },
      ]
    : [];

  const total = flows.reduce((sum, f) => sum + f.value, 0) || 1;

  return (
    <SdCard icon={Split} title="Locais vs delegadas (in/out)" req="§7.1" real>
      <p className="queues__note">
        Repartição <strong>real</strong> das corridas por origem de domínio
        (counters da <strong>T-BE5</strong>, agregados do banco). As filas
        operacionais já estão nos KPIs de saúde acima — aqui é só a visão local
        × delegadas.
      </p>

      <SdState loading={loading} error={error} empty={!data} onRetry={reload}>
        <div className="queues__bar" aria-hidden="true">
          {flows.map((f) => (
            <span
              key={f.key}
              className="queues__bar-seg"
              style={{
                width: `${(f.value / total) * 100}%`,
                background: f.color,
              }}
            />
          ))}
        </div>

        <ul className="queues">
          {flows.map((f) => {
            const Icon = f.icon;
            return (
              <li key={f.key} className="queues__row">
                <span
                  className="queues__icon"
                  aria-hidden="true"
                  style={{ ['--flow-color' as string]: f.color }}
                >
                  <Icon size={15} />
                </span>
                <span className="queues__label">{f.label}</span>
                <span className="queues__value tnum">{f.value}</span>
              </li>
            );
          })}
        </ul>
      </SdState>
    </SdCard>
  );
}
