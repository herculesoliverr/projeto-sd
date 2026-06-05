import { RideStatus, ServiceHealthStatus, DriverAvailability } from '@ridefleet/shared';
import type { Ride } from '@ridefleet/shared';

/** Rótulos PT-BR de RideStatus (§11). */
export const rideStatusLabels: Record<RideStatus, string> = {
  [RideStatus.REQUESTED]: 'Solicitada',
  [RideStatus.MATCHED]: 'Motorista encontrado',
  [RideStatus.CONFIRMED]: 'Confirmada',
  [RideStatus.IN_TRANSIT]: 'Em trânsito',
  [RideStatus.COMPLETED]: 'Concluída',
  [RideStatus.CANCELLED]: 'Cancelada',
  [RideStatus.DELEGATED_OUT]: 'Delegada',
  [RideStatus.FAILED]: 'Falhou',
};

/** Estados terminais encerram a saga e desabilitam ações (§9.2). */
export const TERMINAL_STATUSES: readonly RideStatus[] = [
  RideStatus.COMPLETED,
  RideStatus.CANCELLED,
  RideStatus.FAILED,
];

export function isTerminal(status: RideStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/** Cor semântica (token CSS) por status, para dots/badges (§10.2). */
export const rideStatusColor: Record<RideStatus, string> = {
  [RideStatus.REQUESTED]: 'var(--muted)',
  [RideStatus.MATCHED]: 'var(--info)',
  [RideStatus.CONFIRMED]: 'var(--urban-teal)',
  [RideStatus.IN_TRANSIT]: 'var(--bridge-orange)',
  [RideStatus.COMPLETED]: 'var(--success)',
  [RideStatus.CANCELLED]: 'var(--danger)',
  [RideStatus.DELEGATED_OUT]: 'var(--delegated)',
  [RideStatus.FAILED]: 'var(--danger)',
};

export type DelegationKind = 'local' | 'in' | 'out';

export type DelegationInfo = {
  kind: DelegationKind;
  /** Texto do badge (nunca cor sozinha — sempre acompanhado de ícone, §9.3). */
  label: string;
  /** Cor semântica (token CSS): local = laranja, entrada = azul, saída = âmbar. */
  color: string;
  service?: string;
};

/**
 * Origem/destino da delegação para o DelegationBadge / FleetTag (§6.2/§6.3).
 * Porte de `delegationInfo` do protótipo (lib.jsx).
 */
export function delegationInfo(ride: Pick<Ride, 'delegatedFromService' | 'delegatedToService'>): DelegationInfo {
  if (ride.delegatedFromService) {
    return {
      kind: 'in',
      label: `Motorista da Frota ${ride.delegatedFromService}`,
      color: 'var(--info)',
      service: ride.delegatedFromService,
    };
  }
  if (ride.delegatedToService) {
    return {
      kind: 'out',
      label: `Procurando parceiro via ${ride.delegatedToService}`,
      color: 'var(--amber)',
      service: ride.delegatedToService,
    };
  }
  return {
    kind: 'local',
    label: 'Frota local RideBridge',
    color: 'var(--bridge-orange)',
  };
}

/** Rótulos PT-BR de saúde do serviço (§7.1). */
export const healthStatusLabels: Record<ServiceHealthStatus, string> = {
  [ServiceHealthStatus.UP]: 'Operacional',
  [ServiceHealthStatus.DEGRADED]: 'Degradado',
  [ServiceHealthStatus.DOWN]: 'Indisponível',
};

export const healthStatusColor: Record<ServiceHealthStatus, string> = {
  [ServiceHealthStatus.UP]: 'var(--success)',
  [ServiceHealthStatus.DEGRADED]: 'var(--amber)',
  [ServiceHealthStatus.DOWN]: 'var(--danger)',
};

/** Rótulos PT-BR de disponibilidade do motorista (§7.6). */
export const driverAvailabilityLabels: Record<DriverAvailability, string> = {
  [DriverAvailability.AVAILABLE]: 'Disponível',
  [DriverAvailability.BUSY]: 'Em corrida',
  [DriverAvailability.OFFLINE]: 'Indisponível',
};
