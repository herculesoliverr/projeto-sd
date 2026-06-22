import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  HeartHandshake,
  Info,
} from 'lucide-react';
import type { DelegationInfo } from '../../lib/labels';
import { serviceLabel } from '../../lib/labels';

type DelegationBadgeProps = {
  /** Resultado de `delegationInfo(ride)` (§6.2). Vem de dado REAL da corrida. */
  info: DelegationInfo;
  /**
   * Marca o bloco como simulação ([SIM]). Usado SÓ na pré-visualização do
   * "Simular delegação" dentro do demobox — nunca na transparência real do
   * passageiro, para não fabricar dado apresentado como real (§10.7).
   */
  sim?: boolean;
};

/** Ícone por tipo de delegação — cor NUNCA sozinha, sempre cor + ícone (§9.3). */
const KIND_ICON = {
  local: Building2,
  in: ArrowDownLeft,
  out: ArrowUpRight,
} as const;

/**
 * Transparência da delegação (§6.2 / T5.4) — protagonista visual.
 * - local → "Frota local RideBridge" (laranja)
 * - in    → "Motorista da Frota {serviço}" (azul)
 * - out   → "Procurando parceiro via {serviço}" (âmbar) + aviso do Core
 */
export function DelegationBadge({ info, sim = false }: DelegationBadgeProps) {
  const Icon = KIND_ICON[info.kind];
  return (
    <div
      className={['deleg', `deleg--${info.kind}`, sim ? 'deleg--sim' : '']
        .filter(Boolean)
        .join(' ')}
      style={{ ['--deleg-color' as string]: info.color }}
      role="status"
    >
      <span className="deleg__icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <div className="deleg__body">
        <span className="deleg__label">
          {sim ? <span className="deleg__sim-tag">[SIM]</span> : null}
          {info.label}
        </span>
        {info.kind === 'out' ? (
          <span className="deleg__note">
            <Info size={13} aria-hidden="true" />
            Buscando parceiro através do Core (leilão da federação).
          </span>
        ) : null}
        {info.kind === 'in' ? (
          // "Sua corrida continuou" (§4): o mecanismo de SD vira tranquilização —
          // a promessa do produto dita em voz humana.
          <span className="deleg__note">
            <HeartHandshake size={13} aria-hidden="true" />A frota local lotou —
            a {info.service ? serviceLabel(info.service) : 'parceira'} assumiu.
            Você nem percebeu.
          </span>
        ) : null}
      </div>
    </div>
  );
}
