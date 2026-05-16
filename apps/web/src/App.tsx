import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  MapPin,
  Navigation,
  Play,
  Route,
  Send,
  UserRound,
} from 'lucide-react';
import { RideStatus, type Driver, type Ride } from '@ridefleet/shared';
import { api } from './api';

type FormState = {
  passengerName: string;
  phone: string;
  origin: string;
  destination: string;
};

const initialForm: FormState = {
  passengerName: '',
  phone: '',
  origin: '',
  destination: '',
};

const statusLabels: Record<RideStatus, string> = {
  [RideStatus.REQUESTED]: 'Aguardando',
  [RideStatus.MATCHED]: 'Motorista encontrado',
  [RideStatus.CONFIRMED]: 'Confirmada',
  [RideStatus.IN_TRANSIT]: 'Em trânsito',
  [RideStatus.COMPLETED]: 'Concluída',
  [RideStatus.CANCELLED]: 'Cancelada',
  [RideStatus.DELEGATED_OUT]: 'Delegada',
  [RideStatus.FAILED]: 'Falhou',
};

type RideAction = 'confirm' | 'start' | 'complete';

function canAdvanceRide(action: RideAction, status: RideStatus) {
  return (
    (action === 'confirm' && status === RideStatus.MATCHED) ||
    (action === 'start' && status === RideStatus.CONFIRMED) ||
    (action === 'complete' && status === RideStatus.IN_TRANSIT)
  );
}

export function App() {
  const [form, setForm] = useState<FormState>(initialForm);
  const [activeRide, setActiveRide] = useState<Ride | null>(null);
  const [rides, setRides] = useState<Ride[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const progress = useMemo(() => {
    if (!activeRide) return 0;
    const order = [
      RideStatus.REQUESTED,
      RideStatus.MATCHED,
      RideStatus.CONFIRMED,
      RideStatus.IN_TRANSIT,
      RideStatus.COMPLETED,
    ];
    return Math.max(0, order.indexOf(activeRide.status)) / (order.length - 1);
  }, [activeRide]);

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (
      !activeRide ||
      [RideStatus.COMPLETED, RideStatus.CANCELLED, RideStatus.FAILED].includes(
        activeRide.status,
      )
    ) {
      return;
    }

    const interval = window.setInterval(async () => {
      const freshRide = await api.getRide(activeRide.id);
      setActiveRide(freshRide);
      setRides((current) =>
        current.map((ride) => (ride.id === freshRide.id ? freshRide : ride)),
      );
    }, 2500);

    return () => window.clearInterval(interval);
  }, [activeRide]);

  async function refresh() {
    try {
      const [rideList, driverList] = await Promise.all([
        api.listRides(),
        api.listDrivers(),
      ]);
      setRides(rideList);
      setDrivers(driverList);
    } catch {
      setRides([]);
      setDrivers([]);
    }
  }

  async function submitRide(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const passenger = await api.createPassenger({
        name: form.passengerName,
        phone: form.phone || undefined,
      });
      const ride = await api.requestRide({
        passengerId: passenger.id,
        origin: { label: form.origin },
        destination: { label: form.destination },
      });

      setActiveRide(ride);
      setRides((current) => [ride, ...current]);
      setForm(initialForm);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Falha ao solicitar corrida',
      );
    } finally {
      setLoading(false);
    }
  }

  async function advanceRide(action: RideAction) {
    if (!activeRide || !canAdvanceRide(action, activeRide.status)) return;

    const actionMap = {
      confirm: api.confirmRide,
      start: api.startRide,
      complete: api.completeRide,
    };

    try {
      setError(null);
      const ride = await actionMap[action](activeRide.id);
      setActiveRide(ride);
      setRides((current) =>
        current.map((item) => (item.id === ride.id ? ride : item)),
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Falha ao atualizar corrida',
      );
    }
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <h1>RideFleet</h1>
          <p>Cliente de transporte distribuído</p>
        </div>
        <div className="fleet-count">
          <UserRound size={18} />
          <strong>{drivers.length}</strong>
          <span>motoristas</span>
        </div>
      </section>

      <section className="layout">
        <form className="panel request-panel" onSubmit={submitRide}>
          <div className="panel-title">
            <Send size={18} />
            <h2>Solicitar corrida</h2>
          </div>
          <label>
            Passageiro
            <input
              value={form.passengerName}
              onChange={(event) =>
                setForm({ ...form, passengerName: event.target.value })
              }
              required
              placeholder="Nome"
            />
          </label>
          <label>
            Telefone
            <input
              value={form.phone}
              onChange={(event) =>
                setForm({ ...form, phone: event.target.value })
              }
              placeholder="Opcional"
            />
          </label>
          <label>
            Origem
            <input
              value={form.origin}
              onChange={(event) =>
                setForm({ ...form, origin: event.target.value })
              }
              required
              placeholder="Campus UFV"
            />
          </label>
          <label>
            Destino
            <input
              value={form.destination}
              onChange={(event) =>
                setForm({ ...form, destination: event.target.value })
              }
              required
              placeholder="Centro"
            />
          </label>
          <button className="primary" disabled={loading}>
            <Navigation size={18} />
            {loading ? 'Solicitando' : 'Solicitar'}
          </button>
          {error ? <p className="error">{error}</p> : null}
        </form>

        <section className="panel status-panel">
          <div className="panel-title">
            <Route size={18} />
            <h2>Status</h2>
          </div>
          {activeRide ? (
            <>
              <div className="status-row">
                <span>{statusLabels[activeRide.status]}</span>
                <strong>{activeRide.etaMinutes ?? 8} min</strong>
              </div>
              <div className="progress-track" aria-label="Progresso da corrida">
                <div
                  className="progress-fill"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
              <div className="route-summary">
                <p>
                  <MapPin size={16} />
                  {activeRide.origin.label}
                </p>
                <p>
                  <CheckCircle2 size={16} />
                  {activeRide.destination.label}
                </p>
              </div>
              <p className="delegation">
                {activeRide.delegatedFromService
                  ? `Motorista vindo de ${activeRide.delegatedFromService}`
                  : activeRide.delegatedToService
                    ? `Delegação em andamento via ${activeRide.delegatedToService}`
                    : 'Atendimento local'}
              </p>
              <div className="actions">
                <button
                  type="button"
                  disabled={!canAdvanceRide('confirm', activeRide.status)}
                  onClick={() => advanceRide('confirm')}
                >
                  <CheckCircle2 size={16} />
                  Confirmar
                </button>
                <button
                  type="button"
                  disabled={!canAdvanceRide('start', activeRide.status)}
                  onClick={() => advanceRide('start')}
                >
                  <Play size={16} />
                  Iniciar
                </button>
                <button
                  type="button"
                  disabled={!canAdvanceRide('complete', activeRide.status)}
                  onClick={() => advanceRide('complete')}
                >
                  <Clock3 size={16} />
                  Concluir
                </button>
              </div>
            </>
          ) : (
            <div className="empty">Nenhuma corrida selecionada</div>
          )}
        </section>
      </section>

      <section className="history">
        <h2>Histórico</h2>
        <div className="ride-list">
          {rides.map((ride) => (
            <button
              key={ride.id}
              className="ride-item"
              onClick={() => setActiveRide(ride)}
            >
              <span>{ride.origin.label}</span>
              <strong>{statusLabels[ride.status]}</strong>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
