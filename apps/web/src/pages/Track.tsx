import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Car, MapPin, Navigation } from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import type { GeoPoint } from '@ridefleet/shared';
import { RideMap } from '../components/map/RideMap';
import { DelegationBadge } from '../components/track/DelegationBadge';
import { DemoActions, type DemoAction } from '../components/track/DemoActions';
import { DriverCard } from '../components/track/DriverCard';
import { EtaPill } from '../components/track/EtaPill';
import { RideStatusStepper } from '../components/track/RideStatusStepper';
import { Button, Card, EmptyState, Skeleton, useToast } from '../components/ui';
import { delegationInfo, isTerminal } from '../lib/labels';
import { useRide } from '../context/RideContext';
import { api } from '../api';
import './Track.css';

/** Lê e observa `prefers-reduced-motion` (SSR-safe) — espelha o hook da Home. */
function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

function hasCoords(point?: GeoPoint | null): point is GeoPoint & { lat: number; lng: number } {
  return !!point && typeof point.lat === 'number' && typeof point.lng === 'number';
}

/** Fração estática (sem movimento) do motorista ao longo da rota, por status. */
function staticFraction(status: RideStatus): number {
  switch (status) {
    case RideStatus.MATCHED:
    case RideStatus.CONFIRMED:
      return 0.08; // chegando ao embarque (perto da origem)
    case RideStatus.IN_TRANSIT:
      return 0.5; // meio do caminho (degradação sob prefers-reduced-motion)
    case RideStatus.COMPLETED:
      return 1; // no destino
    default:
      return 0;
  }
}

/** Status em que faz sentido mostrar o marcador do motorista no mapa. */
const DRIVER_VISIBLE_STATUSES: readonly RideStatus[] = [
  RideStatus.MATCHED,
  RideStatus.CONFIRMED,
  RideStatus.IN_TRANSIT,
  RideStatus.COMPLETED,
];

export function Track() {
  const navigate = useNavigate();
  const toast = useToast();
  const { activeRide, drivers, loading, upsertRide, connection, refreshFleetStatus } = useRide();
  const reducedMotion = usePrefersReducedMotion();

  const [pending, setPending] = useState<DemoAction | null>(null);
  const [simulate, setSimulate] = useState(false);
  // Fração [SIM] da posição do motorista ao longo da rota (0 = origem, 1 = destino).
  const [fraction, setFraction] = useState(0);

  const rideId = activeRide?.id;
  const status = activeRide?.status;
  const terminal = status ? isTerminal(status) : false;

  // --- Polling de FALLBACK (~2,5s) enquanto a corrida não for terminal (§6.2/§8).
  // Só corre quando o WebSocket (T-FE8) NÃO está ativo — com WS, os updates são
  // empurrados pelo RideContext e duplicar com polling seria redundante (armadilha §8).
  // Reativa sozinho se o socket cair (connection → 'polling'). Para no estado terminal.
  useEffect(() => {
    if (!rideId || !status || isTerminal(status)) return;
    if (connection === 'websocket') return;
    let cancelled = false;
    const interval = window.setInterval(() => {
      api
        .getRide(rideId)
        .then((fresh) => {
          if (!cancelled) upsertRide(fresh);
        })
        .catch(() => {
          /* polling silencioso: mantém o último estado conhecido (§8). */
        });
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [rideId, status, upsertRide, connection]);

  // --- Interpolação [SIM] do motorista. NÃO é GPS real — o backend não emite
  // posição contínua (§6.2 / decisão F1). Sob prefers-reduced-motion fica estático.
  // Estado terminal encerra o timer (armadilha §6.2).
  useEffect(() => {
    if (!status) return;
    if (reducedMotion || status !== RideStatus.IN_TRANSIT) {
      setFraction(staticFraction(status));
      return;
    }
    // Em trânsito: avança suavemente em direção ao destino (sem "pulo" brusco),
    // segurando em ~0.92 até a conclusão marcar 1.
    const interval = window.setInterval(() => {
      setFraction((current) => Math.min(0.92, current + 0.018));
    }, 140);
    return () => window.clearInterval(interval);
  }, [status, reducedMotion]);

  const info = useMemo(
    () =>
      delegationInfo({
        delegatedFromService: activeRide?.delegatedFromService,
        delegatedToService: activeRide?.delegatedToService,
      }),
    [activeRide?.delegatedFromService, activeRide?.delegatedToService],
  );

  const assignedDriver = useMemo(
    () => (activeRide?.assignedDriverId ? drivers.find((d) => d.id === activeRide.assignedDriverId) : undefined),
    [activeRide?.assignedDriverId, drivers],
  );

  const originLL = hasCoords(activeRide?.origin) ? activeRide.origin : null;
  const destinationLL = hasCoords(activeRide?.destination) ? activeRide.destination : null;

  // Marcador do motorista só quando há motorista atribuído, a corrida não está
  // delegando para fora, e ambos os pontos têm coordenadas (§6.2).
  const showDriver =
    !!activeRide?.assignedDriverId &&
    info.kind !== 'out' &&
    !!status &&
    DRIVER_VISIBLE_STATUSES.includes(status) &&
    !!originLL &&
    !!destinationLL;

  const driverPoint: GeoPoint | null = useMemo(() => {
    if (!showDriver || !originLL || !destinationLL) return null;
    return {
      label: assignedDriver?.name ?? 'Motorista',
      lat: originLL.lat + (destinationLL.lat - originLL.lat) * fraction,
      lng: originLL.lng + (destinationLL.lng - originLL.lng) * fraction,
    };
  }, [showDriver, originLL, destinationLL, fraction, assignedDriver?.name]);

  async function handleAdvance(action: DemoAction) {
    if (!rideId) return;
    setPending(action);
    try {
      // Chamadas diretas (não união de funções) — `cancelRide` tem assinatura própria.
      const updated =
        action === 'confirm'
          ? await api.confirmRide(rideId)
          : action === 'start'
            ? await api.startRide(rideId)
            : action === 'complete'
              ? await api.completeRide(rideId)
              : await api.cancelRide(rideId);
      upsertRide(updated);
      void refreshFleetStatus();
      const done = {
        confirm: 'Corrida confirmada.',
        start: 'Viagem iniciada.',
        complete: 'Corrida concluída!',
        cancel: 'Corrida cancelada.',
      }[action];
      const tone = action === 'complete' ? 'success' : action === 'cancel' ? 'warning' : 'info';
      toast.push(done, tone);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : 'Não foi possível avançar a corrida.';
      toast.push(message, 'danger');
    } finally {
      setPending(null);
    }
  }

  // --- Estado vazio / carregando (§9.2) ---
  if (!activeRide) {
    if (loading) {
      return (
        <Card>
          <div className="track__loading">
            <Skeleton height={28} width="40%" />
            <Skeleton height={180} />
            <Skeleton height={120} />
          </div>
        </Card>
      );
    }
    return (
      <Card>
        <EmptyState
          icon={Navigation}
          title="Nenhuma corrida ativa"
          description="Solicite uma corrida para acompanhá-la no mapa, em tempo real."
          action={<Button onClick={() => navigate('/solicitar')}>Pedir corrida</Button>}
        />
      </Card>
    );
  }

  // ETA real estimado no match (T-BE3). Fallback 8 só quando nulo — corridas
  // delegadas não passam por `tryMatchRide` e seguem sem ETA local (§6.2).
  const eta = activeRide.etaMinutes ?? 8;
  // Pré-visualização [SIM] do cenário de delegação de saída (sem backend).
  const simInfo = delegationInfo({ delegatedToService: 'parceiro-demo' });

  return (
    <div className="track">
      <div className="track__map">
        <RideMap mode="track" origin={activeRide.origin} destination={activeRide.destination} driver={driverPoint} />
        {!terminal ? (
          <div className="track__eta-float">
            <EtaPill minutes={eta} />
          </div>
        ) : null}
        {showDriver ? (
          <div className="track__sim-note" role="note">
            <Navigation size={13} aria-hidden="true" />
            Posição do motorista simulada (demo — sem GPS real)
          </div>
        ) : null}
      </div>

      <aside className="track__panel">
        {/* Transparência da delegação — destaque visual, dado REAL (§6.2 / T5.4). */}
        <DelegationBadge info={info} />

        <Card>
          <RideStatusStepper status={activeRide.status} />
        </Card>

        {assignedDriver && info.kind !== 'out' ? (
          <Card>
            <DriverCard driver={assignedDriver} delegation={info} />
          </Card>
        ) : null}

        {/* Resumo da rota (routebox, §6.2). */}
        <Card className="routebox">
          <div className="routebox__row">
            <span className="routebox__pin routebox__pin--a" aria-hidden="true">
              A
            </span>
            <span className="routebox__text">{activeRide.origin.label}</span>
          </div>
          <span className="routebox__line" aria-hidden="true" />
          <div className="routebox__row">
            <span className="routebox__pin routebox__pin--b" aria-hidden="true">
              B
            </span>
            <span className="routebox__text">{activeRide.destination.label}</span>
          </div>
        </Card>

        <DemoActions
          status={activeRide.status}
          pending={pending}
          onAdvance={handleAdvance}
          simulate={simulate}
          onToggleSimulate={() => setSimulate((value) => !value)}
        />

        {/* Pré-visualização da simulação — SEGREGADA no demobox, marcada [SIM],
            sem fabricar dado real na transparência do passageiro (§10.7). */}
        {simulate ? (
          <Card className="track__sim-preview">
            <p className="track__sim-preview-head">
              <Car size={14} aria-hidden="true" />
              Pré-visualização do cenário de delegação de saída
            </p>
            <DelegationBadge info={simInfo} sim />
            <p className="track__sim-preview-note">
              <MapPin size={13} aria-hidden="true" />
              Simulação visual: nenhuma chamada ao backend. A delegação real é disparada por overflow —
              zere a frota no <strong>Controle da Frota</strong> e peça uma nova corrida.
            </p>
          </Card>
        ) : null}
      </aside>
    </div>
  );
}
