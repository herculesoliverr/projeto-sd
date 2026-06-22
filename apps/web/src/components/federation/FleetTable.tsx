import { useEffect, useRef, useState } from 'react';
import { Loader2, PowerOff, RotateCw, Users } from 'lucide-react';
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
  const available = drivers.filter(
    (d) => d.availability === DriverAvailability.AVAILABLE,
  ).length;
  const exhausted = total > 0 && available === 0;

  // Confirmação inline do bulk destrutivo (§5 P2, mesmo padrão do remover):
  // 1º clique arma por ~3s ("Confirmar — derrubar frota?"), 2º executa.
  const [confirmingOffline, setConfirmingOffline] = useState(false);
  const confirmTimer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(confirmTimer.current), []);
  function handleAllOffline() {
    if (!confirmingOffline) {
      setConfirmingOffline(true);
      window.clearTimeout(confirmTimer.current);
      confirmTimer.current = window.setTimeout(
        () => setConfirmingOffline(false),
        3000,
      );
      return;
    }
    window.clearTimeout(confirmTimer.current);
    setConfirmingOffline(false);
    void onAllOffline();
  }

  // "Restaurar" e "tornar indisponíveis" só fazem sentido para não-BUSY (3 estados).
  const togglable = drivers.filter(
    (d) => d.availability !== DriverAvailability.BUSY,
  );
  const canAllOffline =
    !bulkPending &&
    togglable.some((d) => d.availability === DriverAvailability.AVAILABLE);
  const canRestore =
    !bulkPending &&
    togglable.some((d) => d.availability === DriverAvailability.OFFLINE);

  return (
    <Card className="fleet" pad={false}>
      <header className="fleet__head">
        <div className="fleet__head-title">
          <Users size={18} aria-hidden="true" />
          <h2>Controle da Frota</h2>
          <span
            className={['fleet__count', exhausted ? 'is-exhausted' : '']
              .filter(Boolean)
              .join(' ')}
          >
            <strong className="tnum">{available}</strong>/
            <span className="tnum">{total}</span> disponíveis
          </span>
        </div>
        <div className="fleet__demo">
          <Button
            variant={confirmingOffline ? 'danger' : 'secondary'}
            size="sm"
            className={confirmingOffline ? 'is-confirming' : undefined}
            onClick={handleAllOffline}
            disabled={!canAllOffline}
            title="Tornar todos os motoristas livres indisponíveis (encena o overflow)"
          >
            {bulkPending === 'offline' ? (
              <Loader2 size={14} className="fed-spin" aria-hidden="true" />
            ) : (
              <PowerOff size={14} aria-hidden="true" />
            )}
            {confirmingOffline
              ? 'Confirmar — derrubar frota?'
              : 'Tornar todos indisponíveis'}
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

      {/* O aviso de overflow vive no topo da página (T-PF-F4), em lugar único —
          aqui mantemos só a pill `is-exhausted` no contador N/M acima. */}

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
