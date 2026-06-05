import { useState } from 'react';
import { BarChart3, Gauge, Network, Satellite } from 'lucide-react';
import { DriverAvailability } from '@ridefleet/shared';
import type { CreateDriverDto, Driver } from '@ridefleet/shared';
import { useToast } from '../components/ui';
import { HealthCards } from '../components/federation/HealthCards';
import { FleetTable } from '../components/federation/FleetTable';
import { LamportTimeline } from '../components/federation/LamportTimeline';
import { AuctionPanel } from '../components/federation/AuctionPanel';
import { LocksTable } from '../components/federation/LocksTable';
import { CircuitBreakerPanel } from '../components/federation/CircuitBreakerPanel';
import { QueuesCard } from '../components/federation/QueuesCard';
import { useRide } from '../context/RideContext';
import { api } from '../api';
import './Federation.css';

type BulkAction = 'offline' | 'restore';

export function Federation() {
  const toast = useToast();
  const { drivers, health, loading, connection, setDrivers, refresh } = useRide();
  const [bulkPending, setBulkPending] = useState<BulkAction | null>(null);

  const offline = connection === 'offline';

  /** Reaplica a frota localmente (resposta snappy) e sincroniza /health no header. */
  function syncAfterMutation(next: Driver[]) {
    setDrivers(next);
    void refresh();
  }

  async function handleCreate(data: CreateDriverDto) {
    try {
      const created = await api.createDriver(data);
      syncAfterMutation([created, ...drivers]);
      toast.push(`Motorista ${created.name} adicionado à frota.`, 'success');
    } catch {
      toast.push('Não foi possível cadastrar o motorista.', 'danger');
    }
  }

  async function handleToggle(driver: Driver) {
    const next =
      driver.availability === DriverAvailability.AVAILABLE
        ? DriverAvailability.OFFLINE
        : DriverAvailability.AVAILABLE;
    try {
      const updated = await api.updateDriverAvailability(driver.id, next);
      syncAfterMutation(drivers.map((d) => (d.id === updated.id ? updated : d)));
    } catch {
      toast.push(`Não foi possível alterar a disponibilidade de ${driver.name}.`, 'danger');
    }
  }

  async function handleRemove(driver: Driver) {
    try {
      await api.deleteDriver(driver.id);
      syncAfterMutation(drivers.filter((d) => d.id !== driver.id));
      toast.push(`Motorista ${driver.name} removido.`, 'info');
    } catch {
      toast.push(`Não foi possível remover ${driver.name}.`, 'danger');
    }
  }

  async function bulkSet(action: BulkAction) {
    const target =
      action === 'offline' ? DriverAvailability.AVAILABLE : DriverAvailability.OFFLINE;
    const next =
      action === 'offline' ? DriverAvailability.OFFLINE : DriverAvailability.AVAILABLE;
    const affected = drivers.filter((d) => d.availability === target);
    if (affected.length === 0) return;

    setBulkPending(action);
    try {
      await Promise.all(affected.map((d) => api.updateDriverAvailability(d.id, next)));
      // Não tocar nos motoristas BUSY (3 estados, não booleano).
      syncAfterMutation(
        drivers.map((d) => (d.availability === target ? { ...d, availability: next } : d)),
      );
      toast.push(
        action === 'offline'
          ? 'Frota indisponível — próximas corridas serão delegadas.'
          : 'Frota restaurada — motoristas disponíveis novamente.',
        action === 'offline' ? 'warning' : 'success',
      );
    } catch {
      toast.push('Não foi possível atualizar a frota.', 'danger');
    } finally {
      setBulkPending(null);
    }
  }

  return (
    <div className="federation">
      <header className="federation__head">
        <div className="federation__head-title">
          <Satellite size={22} aria-hidden="true" />
          <div>
            <h1>Painel da Federação</h1>
            <p>Saúde do serviço e controle da frota — a parte 100% real da federação.</p>
          </div>
        </div>
        <div className="federation__links">
          <a
            className="federation__link"
            href="http://localhost:3001"
            target="_blank"
            rel="noreferrer"
          >
            <Gauge size={14} aria-hidden="true" />
            Grafana
          </a>
          <a
            className="federation__link"
            href="http://localhost:9090"
            target="_blank"
            rel="noreferrer"
          >
            <BarChart3 size={14} aria-hidden="true" />
            Prometheus
          </a>
        </div>
      </header>

      <HealthCards health={health} loading={loading} offline={offline} onRetry={() => void refresh()} />

      <FleetTable
        drivers={drivers}
        loading={loading}
        onCreate={handleCreate}
        onToggle={handleToggle}
        onRemove={handleRemove}
        onAllOffline={() => bulkSet('offline')}
        onRestore={() => bulkSet('restore')}
        bulkPending={bulkPending}
      />

      {/* Mecanismos de SD (§7.2–7.5 + filas §7.1) — seção full-width.
          Lamport, filas, delegação e breaker agora são [REAL] (T-BE4/5/6, fiação §15.3);
          só Locks (§7.4) segue [SIM] (BLOCKED_BY_CORE). Cada card mostra o próprio selo. */}
      <section className="federation__sd" aria-label="Mecanismos de Sistemas Distribuídos">
        <header className="federation__sd-head">
          <span className="federation__sd-icon" aria-hidden="true">
            <Network size={18} />
          </span>
          <div>
            <h2>Mecanismos de Sistemas Distribuídos</h2>
            <p>
              Linha de Lamport, delegação ao Core, filas e circuit breaker já vêm do backend{' '}
              (<strong>[REAL]</strong>). Só os <strong>locks</strong> (§7.4) seguem como{' '}
              <strong>dado de exemplo (<code>[SIM]</code>)</strong> — o Core ainda não expõe o
              estado dos locks.
            </p>
          </div>
        </header>

        <div className="fed-grid">
          <QueuesCard />
          <LamportTimeline />
          <AuctionPanel />
          <LocksTable />
          <CircuitBreakerPanel />
        </div>
      </section>
    </div>
  );
}
