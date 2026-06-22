import {
  RideStatus,
  ServiceHealthStatus,
  DriverAvailability,
} from '@ridefleet/shared';
import type { Ride } from '@ridefleet/shared';
// type-only (erased em runtime) — sem ciclo: RideContext não importa labels.
import type { ConnectionMode } from '../context/RideContext';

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

/**
 * Chip de conexão de tempo real (§8) — dot + texto, cor nunca sozinha (§9.3).
 * Fonte ÚNICA do status hero (T-PF-T5) e do card on-map do track (T-PF-T8):
 * mesmo vocabulário/cor para o mesmo sinal real de `connection` (RideContext).
 */
export const connectionChip: Record<
  ConnectionMode,
  { label: string; color: string; offline: boolean }
> = {
  websocket: {
    label: 'WebSocket ativo',
    color: 'var(--success)',
    offline: false,
  },
  polling: { label: 'Atualizando…', color: 'var(--amber)', offline: false },
  offline: { label: 'Offline', color: 'var(--muted)', offline: true },
};

/**
 * Rótulos PT-BR de serviços da federação (§0.5) — slugs de backend NUNCA vazam
 * crus para o passageiro (ex.: `core-pending`).
 */
export const SERVICE_LABELS: Record<string, string> = {
  'core-pending': 'Delegação em andamento',
};

/** Nome legível de um serviço: mapa explícito ou slug humanizado — nunca o slug cru. */
export function serviceLabel(slug: string): string {
  const known = SERVICE_LABELS[slug];
  if (known) return known;
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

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
export function delegationInfo(
  ride: Pick<Ride, 'delegatedFromService' | 'delegatedToService'>,
): DelegationInfo {
  if (ride.delegatedFromService) {
    return {
      kind: 'in',
      label: `Motorista da Frota ${serviceLabel(ride.delegatedFromService)}`,
      color: 'var(--info)',
      service: ride.delegatedFromService,
    };
  }
  if (ride.delegatedToService) {
    // `core-pending` é estado interno (delegação ainda sem parceiro) — texto próprio.
    const pending = SERVICE_LABELS[ride.delegatedToService] !== undefined;
    return {
      kind: 'out',
      label: pending
        ? 'Procurando parceiro pela federação'
        : `Procurando parceiro via ${serviceLabel(ride.delegatedToService)}`,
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
  [DriverAvailability.OFFLINE]: 'Offline',
};
