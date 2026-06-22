import { useState, type CSSProperties } from 'react';
import { Loader2, MapPinOff, Trash2 } from 'lucide-react';
import { DriverAvailability } from '@ridefleet/shared';
import type { Driver } from '@ridefleet/shared';
import { driverAvailabilityLabels } from '../../lib/labels';

type DriverRowProps = {
  driver: Driver;
  /** Alterna disponibilidade AVAILABLE↔OFFLINE (a página chama a API). */
  onToggle: (driver: Driver) => Promise<void>;
  /** Remove o motorista (a página chama a API). */
  onRemove: (driver: Driver) => Promise<void>;
};

/** LED de status por disponibilidade — cor + rótulo, nunca cor sozinha (§9.3). */
const AVAILABILITY_COLOR: Record<DriverAvailability, string> = {
  [DriverAvailability.AVAILABLE]: 'var(--success)',
  [DriverAvailability.BUSY]: 'var(--bridge-orange)',
  [DriverAvailability.OFFLINE]: 'var(--muted)',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Linha de motorista (§7.6): avatar de iniciais, placa, localização [SIM],
 * LED de disponibilidade + toggle (desabilitado quando BUSY — 3 estados, não booleano)
 * e remoção com confirmação inline.
 */
export function DriverRow({ driver, onToggle, onRemove }: DriverRowProps) {
  const [toggling, setToggling] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const isBusy = driver.availability === DriverAvailability.BUSY;
  const isAvailable = driver.availability === DriverAvailability.AVAILABLE;
  const color = AVAILABILITY_COLOR[driver.availability];

  async function handleToggle() {
    if (isBusy || toggling) return;
    setToggling(true);
    try {
      await onToggle(driver);
    } finally {
      setToggling(false);
    }
  }

  async function handleRemove() {
    if (removing) return;
    setRemoving(true);
    try {
      await onRemove(driver);
    } finally {
      setRemoving(false);
      setConfirmRemove(false);
    }
  }

  return (
    <li
      className="fleet-row"
      style={{ ['--led-color' as string]: color } as CSSProperties}
    >
      <span className="fleet-row__avatar" aria-hidden="true">
        {initials(driver.name)}
      </span>

      <div className="fleet-row__id">
        <span className="fleet-row__name">{driver.name}</span>
        <span className="fleet-row__plate">{driver.vehiclePlate}</span>
      </div>

      <span
        className="fleet-row__location"
        title="Sem GPS no backend — localização simulada"
      >
        <MapPinOff size={13} aria-hidden="true" />
        Localização [SIM]
      </span>

      <span className="fleet-row__avail">
        <span className="fleet-row__led" aria-hidden="true" />
        {driverAvailabilityLabels[driver.availability]}
      </span>

      <button
        type="button"
        role="switch"
        aria-checked={isAvailable}
        className={[
          'fed-toggle',
          isAvailable ? 'is-on' : '',
          isBusy ? 'is-locked' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={handleToggle}
        disabled={isBusy || toggling}
        title={
          isBusy
            ? 'Em corrida — não é possível alterar a disponibilidade agora'
            : isAvailable
              ? 'Encerrar turno (tornar Offline)'
              : 'Retomar turno (tornar Disponível)'
        }
      >
        {toggling ? (
          <Loader2 size={14} className="fed-spin" aria-hidden="true" />
        ) : (
          <span className="fed-toggle__track" aria-hidden="true">
            <span className="fed-toggle__knob" />
          </span>
        )}
        <span className="fed-toggle__text">
          {driver.availability === DriverAvailability.AVAILABLE
            ? 'Disponível'
            : driver.availability === DriverAvailability.BUSY
              ? 'Em corrida'
              : 'Offline'}
        </span>
      </button>

      {confirmRemove ? (
        <span className="fleet-row__confirm">
          <button
            type="button"
            className="fleet-row__confirm-yes"
            onClick={handleRemove}
            disabled={removing}
          >
            {removing ? (
              <Loader2 size={13} className="fed-spin" aria-hidden="true" />
            ) : null}
            Remover
          </button>
          <button
            type="button"
            className="fleet-row__confirm-no"
            onClick={() => setConfirmRemove(false)}
            disabled={removing}
          >
            Cancelar
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="fleet-row__remove"
          onClick={() => setConfirmRemove(true)}
          aria-label={`Remover ${driver.name}`}
          title="Remover motorista"
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}
