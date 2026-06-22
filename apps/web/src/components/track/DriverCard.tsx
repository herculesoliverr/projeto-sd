import { Car, CircleDot } from 'lucide-react';
import type { Driver } from '@ridefleet/shared';
import type { DelegationInfo } from '../../lib/labels';

type DriverCardProps = {
  driver: Driver;
  /** Origem/frota do motorista (delegationInfo da corrida) — transparência (§6.2). */
  delegation: DelegationInfo;
};

/** Iniciais (até 2) para o avatar. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Cartão do motorista atribuído (§6.2): avatar de iniciais, nome, placa, veículo
 * e frota de origem. Renderizado só quando há motorista e a corrida não está
 * delegando para fora (a página controla essa condição).
 */
export function DriverCard({ driver, delegation }: DriverCardProps) {
  // Frota: "Frota local RideBridge" ou, em delegação de entrada, a frota parceira.
  const fleet =
    delegation.kind === 'in' ? delegation.label : 'Frota local RideBridge';
  return (
    <div className="driver-card">
      <span className="driver-card__avatar" aria-hidden="true">
        {initials(driver.name)}
      </span>
      <div className="driver-card__body">
        <span className="driver-card__name">{driver.name}</span>
        <span className="driver-card__vehicle">
          <Car size={14} aria-hidden="true" />
          <span className="driver-card__plate tnum">{driver.vehiclePlate}</span>
        </span>
        <span
          className="driver-card__fleet"
          style={{ ['--fleet-color' as string]: delegation.color }}
        >
          {fleet}
        </span>
        {/* Localização é [SIM] — não há GPS real no backend (§6.2 / §7.6).
            Marca "◉ Localização aproximada · demo" (ponto-médio, fiel ao mockup);
            sem sugerir precisão que não existe. */}
        <span className="driver-card__loc">
          <CircleDot size={13} aria-hidden="true" />
          Localização aproximada{' '}
          <span className="driver-card__loc-sep" aria-hidden="true">
            ·
          </span>{' '}
          demo
        </span>
      </div>
    </div>
  );
}
