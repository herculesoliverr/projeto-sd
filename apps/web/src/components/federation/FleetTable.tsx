import { Loader2, PowerOff, RotateCw, TriangleAlert, Users } from 'lucide-react';
import type { CreateDriverDto, Driver } from '@ridefleet/shared';
import { DriverAvailability } from '@ridefleet/shared';
import { Button, Card, EmptyState, Skeleton } from '../ui';
import { CreateDriverForm } from './CreateDriverForm';
import { DriverRow } from './DriverRow';

type BulkAction = 'offline' | 'restore';

type FleetTableProps = {
  drivers: Driver[];
  loading: boolean;
  onCreate: (data: CreateDriverDto) => Promise<void>;
  onToggle: (driver: Driver) => Promise<void>;
  onRemove: (driver: Driver) => Promise<void>;
  onAllOffline: () => Promise<void>;
  onRestore: () => Promise<void>;
  bulkPending: BulkAction | null;
};

/**
 * Controle da Frota (§7.6) — tabela de motoristas com toggle de disponibilidade,
 * criar/remover, atalhos de demo e indicador agregado N/M com aviso de overflow.
 */
export function FleetTable({
  drivers,
  loading,
  onCreate,
  onToggle,
  onRemove,
  onAllOffline,
  onRestore,
  bulkPending,
}: FleetTableProps) {
  const total = drivers.length;
  const available = drivers.filter((d) => d.availability === DriverAvailability.AVAILABLE).length;
  const exhausted = total > 0 && available === 0;

  // "Restaurar" e "tornar indisponíveis" só fazem sentido para não-BUSY (3 estados).
  const togglable = drivers.filter((d) => d.availability !== DriverAvailability.BUSY);
  const canAllOffline =
    !bulkPending && togglable.some((d) => d.availability === DriverAvailability.AVAILABLE);
  const canRestore =
    !bulkPending && togglable.some((d) => d.availability === DriverAvailability.OFFLINE);

  return (
    <Card className="fleet" pad={false}>
      <header className="fleet__head">
        <div className="fleet__head-title">
          <Users size={18} aria-hidden="true" />
          <h2>Controle da Frota</h2>
          <span
            className={['fleet__count', exhausted ? 'is-exhausted' : ''].filter(Boolean).join(' ')}
          >
            <strong className="tnum">{available}</strong>/<span className="tnum">{total}</span>{' '}
            disponíveis
          </span>
        </div>
        <div className="fleet__demo">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void onAllOffline()}
            disabled={!canAllOffline}
            title="Tornar todos os motoristas livres indisponíveis (encena o overflow)"
          >
            {bulkPending === 'offline' ? (
              <Loader2 size={14} className="fed-spin" aria-hidden="true" />
            ) : (
              <PowerOff size={14} aria-hidden="true" />
            )}
            Tornar todos indisponíveis
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void onRestore()}
            disabled={!canRestore}
            title="Restaurar disponibilidade dos motoristas offline"
          >
            {bulkPending === 'restore' ? (
              <Loader2 size={14} className="fed-spin" aria-hidden="true" />
            ) : (
              <RotateCw size={14} aria-hidden="true" />
            )}
            Restaurar frota
          </Button>
        </div>
      </header>

      {exhausted ? (
        <div className="fleet__overflow" role="status">
          <TriangleAlert size={16} aria-hidden="true" />
          Frota esgotada — próximas corridas serão delegadas a um parceiro da federação.
        </div>
      ) : null}

      <div className="fleet__body">
        {loading && total === 0 ? (
          <ul className="fleet__rows">
            {Array.from({ length: 4 }).map((_, i) => (
              <li key={i} className="fleet-row fleet-row--skeleton">
                <Skeleton width={36} height={36} />
                <Skeleton width="40%" height={16} />
                <Skeleton width={120} height={20} />
              </li>
            ))}
          </ul>
        ) : total === 0 ? (
          <div className="fleet__empty">
            <EmptyState
              icon={Users}
              title="Nenhum motorista cadastrado"
              description="Cadastre um motorista abaixo para começar a operar a frota."
            />
          </div>
        ) : (
          <ul className="fleet__rows">
            {drivers.map((driver) => (
              <DriverRow
                key={driver.id}
                driver={driver}
                onToggle={onToggle}
                onRemove={onRemove}
              />
            ))}
          </ul>
        )}
      </div>

      <footer className="fleet__foot">
        <span className="fleet__foot-title">Cadastrar motorista</span>
        <CreateDriverForm onCreate={onCreate} />
      </footer>
    </Card>
  );
}
