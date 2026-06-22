import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  FlaskConical,
  Gauge,
  Network,
  Satellite,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { DriverAvailability, RideStatus } from '@ridefleet/shared';
import type { CreateDriverDto, Driver } from '@ridefleet/shared';
import { useToast } from '../components/ui';
import { HealthCards } from '../components/federation/HealthCards';
import { FleetTable } from '../components/federation/FleetTable';
import { LamportTimeline } from '../components/federation/LamportTimeline';
import { AuctionPanel } from '../components/federation/AuctionPanel';
import { LocksTable } from '../components/federation/LocksTable';
import { CircuitBreakerPanel } from '../components/federation/CircuitBreakerPanel';
import { QueuesCard } from '../components/federation/QueuesCard';
import { CausalAuditPanel } from '../components/federation/CausalAuditPanel';
import { useRide } from '../context/RideContext';
import { api } from '../api';
import { useApiResource } from '../lib/useApiResource';
import './Federation.css';

type BulkAction = 'offline' | 'restore';

/** Termo clicável da faixa causal (§5 P1): rola até o card do mecanismo. */
function CausalTerm({
  target,
  alert,
  children,
}: {
  target: string;
  alert?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      className="fed-causal__term"
      data-alert={alert || undefined}
      onClick={() =>
        document
          .getElementById(target)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    >
      {children}
    </button>
  );
}

export function Federation() {
  const toast = useToast();
  const {
    drivers,
    health,
    loading,
    connection,
    setDrivers,
    refresh,
    activeRide,
  } = useRide();
  const [bulkPending, setBulkPending] = useState<BulkAction | null>(null);

  const offline = connection === 'offline';

  // Counters de domínio (T-BE5) — só para o KPI "Delegadas (saída)" (T-PF-F3).
  // O QueuesCard busca os mesmos stats para a barra local×delegadas (polling 5s).
  const { data: flowStats } = useApiResource(() => api.getRideFlowStats(), [], {
    intervalMs: 5000,
  });

  // Overflow = frota local sem nenhum motorista livre (T-PF-F4). Mesmo sinal que o
  // contador N/M do FleetTable usa; o banner vive no TOPO (lugar único).
  const availableCount = drivers.filter(
    (d) => d.availability === DriverAvailability.AVAILABLE,
  ).length;
  const exhausted = drivers.length > 0 && availableCount === 0;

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
      syncAfterMutation(
        drivers.map((d) => (d.id === updated.id ? updated : d)),
      );
    } catch {
      toast.push(
        `Não foi possível alterar a disponibilidade de ${driver.name}.`,
        'danger',
      );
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
      action === 'offline'
        ? DriverAvailability.AVAILABLE
        : DriverAvailability.OFFLINE;
    const next =
      action === 'offline'
        ? DriverAvailability.OFFLINE
        : DriverAvailability.AVAILABLE;
    const affected = drivers.filter((d) => d.availability === target);
    if (affected.length === 0) return;

    setBulkPending(action);
    try {
      await Promise.all(
        affected.map((d) => api.updateDriverAvailability(d.id, next)),
      );
      // Não tocar nos motoristas BUSY (3 estados, não booleano).
      syncAfterMutation(
        drivers.map((d) =>
          d.availability === target ? { ...d, availability: next } : d,
        ),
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
            <p>
              Monitore saúde, frota, delegação e os mecanismos distribuídos em
              tempo real.
            </p>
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

      {exhausted ? (
        <div className="federation__overflow" role="status">
          <TriangleAlert size={17} aria-hidden="true" />
          <span>
            <strong>Frota local esgotada</strong> — próximas corridas serão
            delegadas a um parceiro via Core.
          </span>
          <span className="federation__overflow-pill">Overflow ativo</span>
        </div>
      ) : null}

      {/* Roteiro de demo (§5 P2): como forçar a delegação ao vivo, sempre visível. */}
      <p className="federation__demo-hint">
        <FlaskConical size={13} aria-hidden="true" />
        Demo: zere a frota (“Tornar todos indisponíveis”) e peça uma corrida em{' '}
        <strong>/solicitar</strong> para forçar a delegação ao vivo.
      </p>

      <HealthCards
        health={health}
        loading={loading}
        offline={offline}
        onRetry={() => void refresh()}
        delegatedOut={flowStats?.delegatedOut ?? null}
      />

      {/* Grupo OPERAÇÃO (T-PF-F4): a parte 100% real e ao vivo — controle da frota. */}
      <section className="federation__group" aria-label="Operação">
        <header className="federation__group-head">
          <span
            className="federation__group-icon federation__group-icon--ops"
            aria-hidden="true"
          >
            <Users size={18} />
          </span>
          <div>
            <h2>Operação</h2>
            <p>
              Saúde do serviço e controle da frota — 100% real, em tempo real.
            </p>
          </div>
        </header>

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
      </section>

      {/* Mecanismos de SD (§7.2–7.5 + filas §7.1) — seção full-width.
          Lamport, filas, delegação e breaker agora são [REAL] (T-BE4/5/6, fiação §15.3);
          só Locks (§7.4) segue [SIM] (BLOCKED_BY_CORE). Cada card mostra o próprio selo. */}
      <section
        className="federation__sd"
        aria-label="Mecanismos de Sistemas Distribuídos"
      >
        <header className="federation__sd-head">
          <span className="federation__sd-icon" aria-hidden="true">
            <Network size={18} />
          </span>
          <div>
            <h2>Mecanismos de Sistemas Distribuídos</h2>
            <p>
              Linha de Lamport, delegação ao Core, filas e circuit breaker já
              vêm do backend (<strong>[REAL]</strong>). Só os{' '}
              <strong>locks</strong> (§7.4) seguem como{' '}
              <strong>
                dado de exemplo (<code>[SIM]</code>)
              </strong>{' '}
              — o Core ainda não expõe o estado dos locks.
            </p>
          </div>
        </header>

        {/* Faixa causal de 1 linha (§5 P1): a história que liga os cards, na ordem
            em que a grade abaixo os apresenta. Cada termo rola até o mecanismo;
            o termo do mecanismo ATIVO acende (cor+peso, não cor sozinha). */}
        <div className="fed-causal" aria-label="Fluxo causal da federação">
          <CausalTerm target="fed-queues" alert={exhausted}>
            Frota esgota
          </CausalTerm>
          <ArrowRight
            size={14}
            className="fed-causal__arrow"
            aria-hidden="true"
          />
          <CausalTerm
            target="fed-auction"
            alert={activeRide?.status === RideStatus.DELEGATED_OUT}
          >
            Delega ao Core
          </CausalTerm>
          <ArrowRight
            size={14}
            className="fed-causal__arrow"
            aria-hidden="true"
          />
          <CausalTerm target="fed-breaker">Circuit breaker protege</CausalTerm>
          <ArrowRight
            size={14}
            className="fed-causal__arrow"
            aria-hidden="true"
          />
          <CausalTerm target="fed-lamport">
            Lamport ordena os eventos
          </CausalTerm>
        </div>

        {/* Ordem da grade segue a faixa causal: Filas → Delegação → Breaker →
            Lamport → Locks (§5 P1). */}
        <div className="fed-grid">
          <div className="fed-grid__cell" id="fed-queues">
            <QueuesCard />
          </div>
          <div className="fed-grid__cell" id="fed-auction">
            <AuctionPanel />
          </div>
          <div className="fed-grid__cell" id="fed-breaker">
            <CircuitBreakerPanel />
          </div>
          <div className="fed-grid__cell" id="fed-lamport">
            <LamportTimeline />
          </div>
          <div className="fed-grid__cell" id="fed-causal-audit">
            <CausalAuditPanel />
          </div>
          <div className="fed-grid__cell" id="fed-locks">
            <LocksTable />
          </div>
        </div>
      </section>
    </div>
  );
}
