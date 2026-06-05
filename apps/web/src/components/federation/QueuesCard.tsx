import { ArrowDownLeft, ArrowUpRight, Home, Split } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { simFlowCounts } from '../../lib/sim-data';
import { SdCard } from './SdCard';

type Flow = { key: string; label: string; value: number; color: string; icon: LucideIcon };

/**
 * §7.1 [DEP] — Locais vs delegadas (in/out).
 *
 * ATENÇÃO À HONESTIDADE (§10.7): as filas REAIS (entrada/saída/pendentes) já são
 * [REAL] e aparecem nos KPIs de `HealthCards` (T-FE6) — NÃO são duplicadas aqui.
 * Este card é só a visão de domínio "locais vs delegadas (in/out)", que é [DEP]
 * (M4 / T-BE5) e portanto exibida como [SIM]. Sem fabricar counter de domínio
 * como se fosse real — vem na T-BE5 (§15.3).
 */
export function QueuesCard() {
  const flows: Flow[] = [
    {
      key: 'local',
      label: 'Locais (frota RideBridge)',
      value: simFlowCounts.local,
      color: 'var(--bridge-orange)',
      icon: Home,
    },
    {
      key: 'out',
      label: 'Delegadas para parceiros (saída)',
      value: simFlowCounts.delegatedOut,
      color: 'var(--amber)',
      icon: ArrowUpRight,
    },
    {
      key: 'in',
      label: 'Recebidas de parceiros (entrada)',
      value: simFlowCounts.delegatedIn,
      color: 'var(--info)',
      icon: ArrowDownLeft,
    },
  ];

  const total = flows.reduce((sum, f) => sum + f.value, 0) || 1;

  return (
    <SdCard icon={Split} title="Locais vs delegadas (in/out)" req="§7.1" dep="T-BE5">
      <p className="queues__note">
        As filas reais (entrada/saída/pendentes) já estão nos KPIs de saúde acima. Esta repartição
        por origem de domínio depende dos counters da <strong>T-BE5</strong>.
      </p>

      <div className="queues__bar" aria-hidden="true">
        {flows.map((f) => (
          <span
            key={f.key}
            className="queues__bar-seg"
            style={{ width: `${(f.value / total) * 100}%`, background: f.color }}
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
    </SdCard>
  );
}
