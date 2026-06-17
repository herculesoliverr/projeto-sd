import { ArrowDownLeft, ArrowUpRight, Building2 } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { Ride } from '@ridefleet/shared';
import { SERVICE_LABELS, delegationInfo, serviceLabel } from '../../lib/labels';

type FleetTagProps = {
  /** Corrida (ou parte dela) — `delegatedFromService`/`delegatedToService` decidem a marca. */
  ride: Pick<Ride, 'delegatedFromService' | 'delegatedToService'>;
};

/** Ícone por tipo — cor NUNCA sozinha, sempre cor + ícone + texto (§9.3). */
const KIND_ICON = {
  local: Building2,
  in: ArrowDownLeft,
  out: ArrowUpRight,
} as const;

/**
 * Marca de frota no histórico (§6.3) — transparência de origem por item.
 * Decidida por `delegationInfo(ride)`:
 * - local → "Frota local RideBridge" (laranja)
 * - in    → "Delegada · {serviço}" (azul, recebida de um parceiro)
 * - out   → "Delegada · {serviço}" (âmbar, enviada a um parceiro)
 */
export function FleetTag({ ride }: FleetTagProps) {
  const info = delegationInfo(ride);
  const Icon = KIND_ICON[info.kind];
  // Slug de serviço NUNCA cru (§0.5): estados internos (`core-pending`) usam o
  // rótulo PT-BR sozinho; serviços reais ganham o prefixo "Delegada ·".
  const text =
    info.kind === 'local'
      ? 'Frota local RideBridge'
      : info.service && SERVICE_LABELS[info.service]
        ? SERVICE_LABELS[info.service]
        : `Delegada · ${info.service ? serviceLabel(info.service) : 'parceiro'}`;

  return (
    <span
      className={`fleettag fleettag--${info.kind}`}
      style={{ ['--fleet-color' as string]: info.color } as CSSProperties}
      title={text}
    >
      <Icon size={13} aria-hidden="true" />
      {text}
    </span>
  );
}
