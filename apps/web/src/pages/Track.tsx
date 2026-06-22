import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Ban,
  Car,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Route,
} from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import type { GeoPoint } from '@ridefleet/shared';
import { RideMap } from '../components/map/RideMap';
import { DelegationBadge } from '../components/track/DelegationBadge';
import { DemoActions, type DemoAction } from '../components/track/DemoActions';
import { DriverCard } from '../components/track/DriverCard';
import { RideStatusHero } from '../components/track/RideStatusHero';
import { RideStatusStepper } from '../components/track/RideStatusStepper';
import { Button, Card, EmptyState, Skeleton, useToast } from '../components/ui';
import { delegationInfo, isTerminal } from '../lib/labels';
import { estimateDurationMin, fetchRoute, haversineKm } from '../lib/osrm';
import { formatDistance, formatDuration } from '../lib/format';
import { reverseGeocode } from '../lib/geocode';
import { useRide } from '../context/RideContext';
import { useScrollFade } from '../lib/useScrollFade';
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

function hasCoords(
  point?: GeoPoint | null,
): point is GeoPoint & { lat: number; lng: number } {
  return (
    !!point && typeof point.lat === 'number' && typeof point.lng === 'number'
  );
}

/**
 * `true` quando o rótulo parece uma coordenada crua ("-18.57, -46.51") — caso de
 * corridas criadas fora do fluxo do `/solicitar` (clique cru, sem reverse). Aí o
 * `T-PF-T4` resolve o nome da rua; rótulos com texto (vindos do S6) passam direto.
 */
function looksLikeCoord(label?: string): boolean {
  return !!label && /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(label.trim());
}

/**
 * Divide um rótulo de ponto em **título** + **endereço** para o resumo de rota em
 * duas linhas (T-PF-T7). O modelo `GeoPoint` só tem um `label` (string), então a
 * heurística é: a **1ª vírgula** separa título↔endereço (ex.: "Chicken's House,
 * Rua Major Gote, 792 – Rosário" → título "Chicken's House" + endereço "Rua Major
 * Gote, 792 – Rosário"). Sem vírgula → o label inteiro vira título e não há 2ª linha.
 * É a heurística de **fallback**; quando o S6 trouxer `address` estruturado, usar
 * direto. Memoizar no chamador (não reprocessar a cada render).
 */
function splitLabel(label: string): { title: string; address: string | null } {
  const trimmed = label.trim();
  const comma = trimmed.indexOf(',');
  if (comma === -1) return { title: trimmed, address: null };
  const title = trimmed.slice(0, comma).trim();
  const address = trimmed.slice(comma + 1).trim();
  // Vírgula no início/fim degenerada → cai para o label inteiro como título.
  return { title: title || trimmed, address: address || null };
}

/** Fração estática (sem movimento) do motorista ao longo da rota, por status. */
function staticFraction(status: RideStatus): number {
  switch (status) {
    case RideStatus.MATCHED:
    case RideStatus.CONFIRMED:
      return 0; // motorista no ponto de embarque
    case RideStatus.IN_TRANSIT:
      return 0.5; // meio do caminho (degradação sob prefers-reduced-motion)
    case RideStatus.COMPLETED:
      return 1; // no destino
    default:
      return 0;
  }
}

/**
 * Comprimento planar aproximado (em graus, isotrópico) entre dois pontos
 * `[lat, lng]` — a longitude é corrigida pelo cosseno da latitude. Uso **relativo**
 * (repartir a fração ao longo da rota), não métrico — basta ser consistente (T2).
 */
function segLength(a: [number, number], b: [number, number]): number {
  const dLat = b[0] - a[0];
  const dLng = (b[1] - a[1]) * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}

/**
 * Ponto a `fraction` ∈ [0,1] do **comprimento acumulado** ao longo de `coords`
 * (geometria da rota). Mapeia a fração para a distância-alvo, acha o segmento que
 * a contém e interpola **linearmente dentro** dele — o motorista anda sobre a rua,
 * não na diagonal (T2). `cum[i]` = distância acumulada até o vértice `i`.
 */
function pointAlongRoute(
  coords: [number, number][],
  cum: number[],
  total: number,
  fraction: number,
): [number, number] {
  if (coords.length === 1 || total <= 0) return coords[0];
  const target = Math.min(1, Math.max(0, fraction)) * total;
  let i = 1;
  while (i < cum.length && cum[i] < target) i += 1;
  if (i >= cum.length) return coords[coords.length - 1];
  const segStart = cum[i - 1];
  const segSpan = cum[i] - segStart || 1;
  const t = (target - segStart) / segSpan;
  const a = coords[i - 1];
  const b = coords[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/**
 * Desloca um ponto `[SIM]` a `distanceKm` numa direção `bearingDeg` (0 = N, 90 = E).
 * Offset equiretangular corrigido pelo cosseno da latitude — uso métrico aproximado,
 * suficiente para o spawn do motorista (T11). ~111,32 km por grau de latitude.
 */
function offsetPoint(
  origin: { lat: number; lng: number },
  bearingDeg: number,
  distanceKm: number,
) {
  const KM_PER_DEG = 111.32;
  const br = (bearingDeg * Math.PI) / 180;
  const dLat = (distanceKm * Math.cos(br)) / KM_PER_DEG;
  const dLng =
    (distanceKm * Math.sin(br)) /
    (KM_PER_DEG * Math.cos((origin.lat * Math.PI) / 180));
  return { lat: origin.lat + dLat, lng: origin.lng + dLng };
}

/** Rumo (bearing, 0 = N, 90 = E) de `a` para `b`, em graus [0,360). */
function bearingDeg(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const φ1 = (a.lat * Math.PI) / 180;
  const φ2 = (b.lat * Math.PI) / 180;
  const Δλ = ((b.lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x =
    Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Hash determinístico de uma string → uint32 (semente do RNG). */
function seedFromString(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

/** PRNG `mulberry32` — determinístico, devolve uma função `() => [0,1)`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Semente [SIM] do motorista para uma corrida — estável por `rideId` (T11). */
type SpawnSeed = {
  rideId: string;
  /** Posição inicial do motorista (origem do spawn). */
  point: { lat: number; lng: number };
  /** ~40% das corridas: motorista "finalizando outra corrida" antes de vir buscar. */
  finishing: boolean;
  /**
   * Ponto F `[SIM]` — destino da OUTRA corrida (drop-off do passageiro atual do
   * motorista). Só quando `finishing`: o trajeto vira spawn → F → A (o motorista
   * larga o outro passageiro em F e só então segue até o meu embarque A).
   */
  dropoff: { lat: number; lng: number } | null;
};

/** Fase `[SIM]` do motorista na janela pré-embarque (T11) — vive só no front. */
type DriverPhase = 'finishing-ride' | 'approaching' | 'riding';

/** Passo da fração por tick (140 ms) → ~12 s por trecho (spawn→F, F→A ou spawn→A). */
const APPROACH_STEP = 0.012;

/** Status pré-embarque: janela em que roda a fase de aproximação (T11). */
function isPreBoarding(status?: RideStatus): boolean {
  return status === RideStatus.MATCHED || status === RideStatus.CONFIRMED;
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
  const {
    activeRide,
    drivers,
    loading,
    upsertRide,
    connection,
    setActiveRide,
    refreshFleetStatus,
  } = useRide();
  const reducedMotion = usePrefersReducedMotion();
  // Painel rolável com barra escondida + fade interativo de "ainda há conteúdo".
  const panelRef = useScrollFade<HTMLElement>();

  const [pending, setPending] = useState<DemoAction | null>(null);
  const [simulate, setSimulate] = useState(false);
  // Confirmação inline de 2 toques do cancelamento (§4, sem modal): 1º clique
  // arma por ~3s ("Confirmar cancelamento?"), 2º confirma; inação reseta.
  const [confirmCancel, setConfirmCancel] = useState(false);
  const confirmTimerRef = useRef<number>(0);
  // Fração [SIM] da posição do motorista ao longo da rota (0 = origem, 1 = destino).
  const [fraction, setFraction] = useState(0);

  // Rota viária real (T-PF-T1, espelha o /solicitar S7): geometria sobre as ruas
  // + distância + duração do OSRM. `estimated` = caiu no fallback (linha reta +
  // ETA por haversine). Buscada UMA vez por par de coords das pontas (estáveis na
  // corrida) — NÃO refaz a cada `ride.updated` (armadilha §6/T1).
  type RouteInfo = {
    coordinates: [number, number][];
    distanceKm: number;
    durationMin: number;
    estimated: boolean;
  };
  const [route, setRoute] = useState<RouteInfo | null>(null);

  // Rotas [SIM] do motorista (T-PF-T11): aproximação até o meu embarque A (spawn→A,
  // ou F→A quando o motorista finaliza outra corrida) e a perna de finalização
  // (spawn→F). Mesma estrutura do `route`, via `fetchRoute` (reuso osrm), UMA vez por par.
  const [approachRoute, setApproachRoute] = useState<RouteInfo | null>(null);
  const [finishingRoute, setFinishingRoute] = useState<RouteInfo | null>(null);
  // Fase [SIM] do motorista + frações ∈ [0,1] de cada perna (finalização e aproximação).
  const [phase, setPhase] = useState<DriverPhase>('riding');
  const [approachFraction, setApproachFraction] = useState(0);
  const [finishingFraction, setFinishingFraction] = useState(0);
  // Semente do spawn — estável por `rideId` (NUNCA recomputar a cada render/update).
  const spawnRef = useRef<SpawnSeed | null>(null);

  // Rótulos de rua resolvidos via reverse geocode (T-PF-T4): só quando o label da
  // corrida veio como coordenada crua (criada fora do /solicitar). Resolvido UMA vez
  // por ponta; falha mantém a coord (fallback silencioso). `null` = usa o label cru.
  const [resolvedOrigin, setResolvedOrigin] = useState<string | null>(null);
  const [resolvedDestination, setResolvedDestination] = useState<string | null>(
    null,
  );

  const rideId = activeRide?.id;
  const status = activeRide?.status;
  const terminal = status ? isTerminal(status) : false;
  const preBoarding = isPreBoarding(status);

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
    // Em trânsito: avança suavemente até o destino.
    const interval = window.setInterval(() => {
      setFraction((current) => Math.min(1, current + 0.018));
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
    () =>
      activeRide?.assignedDriverId
        ? drivers.find((d) => d.id === activeRide.assignedDriverId)
        : undefined,
    [activeRide?.assignedDriverId, drivers],
  );

  const originLL = hasCoords(activeRide?.origin) ? activeRide.origin : null;
  const destinationLL = hasCoords(activeRide?.destination)
    ? activeRide.destination
    : null;

  // Marcador do motorista só quando há motorista atribuído, a corrida não está
  // delegando para fora, e ambos os pontos têm coordenadas (§6.2).
  const showDriver =
    !!activeRide?.assignedDriverId &&
    info.kind !== 'out' &&
    !!status &&
    DRIVER_VISIBLE_STATUSES.includes(status) &&
    !!originLL &&
    !!destinationLL;

  // Distâncias acumuladas da geometria da rota (T2): calculadas UMA vez por rota
  // (memo na identidade do array de coords, que só muda quando a rota muda), não a
  // cada tick do motorista. Sem rota (≥2 vértices) → null e o motorista cai no lerp
  // reto. Com fallback (rota = reta de 2 pontos) o resultado coincide com o lerp.
  const routeMetrics = useMemo(() => {
    const coords = route?.coordinates;
    if (!coords || coords.length < 2) return null;
    const cum = [0];
    for (let i = 1; i < coords.length; i += 1) {
      cum.push(cum[i - 1] + segLength(coords[i - 1], coords[i]));
    }
    return { coords, cum, total: cum[cum.length - 1] };
  }, [route?.coordinates]);

  // Título + endereço de cada ponta do routebox (T-PF-T7), memoizado para não
  // reprocessar a heurística da vírgula a cada render. Usa o rótulo já resolvido
  // (reverse geocode do T4) quando houver, senão o label cru da corrida.
  const originParts = useMemo(
    () => splitLabel(resolvedOrigin ?? activeRide?.origin?.label ?? ''),
    [resolvedOrigin, activeRide?.origin?.label],
  );
  const destinationParts = useMemo(
    () =>
      splitLabel(resolvedDestination ?? activeRide?.destination?.label ?? ''),
    [resolvedDestination, activeRide?.destination?.label],
  );

  // Spawn [SIM] do motorista (T-PF-T11): ponto 400 m–2,5 km de A em bearing
  // aleatório, semeado DETERMINISTICAMENTE por `rideId` (reprodutível e estável).
  // Cacheado em `spawnRef` por corrida → nunca recomputa a cada render/`ride.updated`
  // (armadilha: `Math.random` no corpo do render teleporta o carro a cada frame).
  const originLatForSpawn = originLL?.lat;
  const originLngForSpawn = originLL?.lng;
  const spawn = useMemo<SpawnSeed | null>(() => {
    if (
      !rideId ||
      typeof originLatForSpawn !== 'number' ||
      typeof originLngForSpawn !== 'number'
    ) {
      return null;
    }
    if (spawnRef.current?.rideId === rideId) return spawnRef.current;
    const a = { lat: originLatForSpawn, lng: originLngForSpawn };
    const rand = mulberry32(seedFromString(rideId));
    const bearing = rand() * 360;
    const distanceKm = 0.4 + rand() * (2.5 - 0.4);
    const finishing = rand() < 0.4;
    const point = offsetPoint(a, bearing, distanceKm);
    // Ponto F [SIM] (drop-off da outra corrida): parcialmente ao longo de spawn→A,
    // com leve desvio lateral — o motorista deixa o outro passageiro "no caminho" e
    // depois segue para o meu embarque (A). Trajeto resultante: spawn → F → A.
    let dropoff: { lat: number; lng: number } | null = null;
    if (finishing) {
      const fFrac = 0.4 + rand() * 0.35; // 40–75% do trecho spawn→A
      const jitterDeg = (rand() - 0.5) * 40; // desvio lateral ±20°
      dropoff = offsetPoint(
        point,
        bearingDeg(point, a) + jitterDeg,
        haversineKm(point, a) * fFrac,
      );
    }
    const seeded: SpawnSeed = { rideId, point, finishing, dropoff };
    spawnRef.current = seeded;
    return seeded;
  }, [rideId, originLatForSpawn, originLngForSpawn]);

  // Distâncias acumuladas das pernas [SIM] (T2 aplicado a cada trecho): calculadas
  // UMA vez por rota (identidade do array de coords), não a cada tick do motorista.
  const buildMetrics = (coords?: [number, number][]) => {
    if (!coords || coords.length < 2) return null;
    const cum = [0];
    for (let i = 1; i < coords.length; i += 1) {
      cum.push(cum[i - 1] + segLength(coords[i - 1], coords[i]));
    }
    return { coords, cum, total: cum[cum.length - 1] };
  };
  const approachMetrics = useMemo(
    () => buildMetrics(approachRoute?.coordinates),
    [approachRoute?.coordinates],
  );
  const finishingMetrics = useMemo(
    () => buildMetrics(finishingRoute?.coordinates),
    [finishingRoute?.coordinates],
  );

  const driverPoint: GeoPoint | null = useMemo(() => {
    if (!showDriver || !originLL || !destinationLL) return null;
    const label = assignedDriver?.name ?? 'Motorista';
    // Janela pré-embarque (T11): o carro percorre as pernas [SIM] até o embarque.
    // `finishing-ride` → spawn→F (finalizando a outra corrida); `approaching` → F→A
    // (ou spawn→A quando não há finalização). Sem geometria ainda → segura no ponto
    // de origem da perna atual (não pisca em A).
    if (preBoarding && spawn && phase !== 'riding') {
      if (phase === 'finishing-ride') {
        if (finishingMetrics) {
          const [lat, lng] = pointAlongRoute(
            finishingMetrics.coords,
            finishingMetrics.cum,
            finishingMetrics.total,
            finishingFraction,
          );
          return { label, lat, lng };
        }
        return { label, lat: spawn.point.lat, lng: spawn.point.lng };
      }
      // approaching — snap to exact A when fully arrived (OSRM endpoint ≠ ride coords)
      if (approachFraction >= 1) {
        return { label, lat: originLL.lat, lng: originLL.lng };
      }
      if (approachMetrics) {
        const [lat, lng] = pointAlongRoute(
          approachMetrics.coords,
          approachMetrics.cum,
          approachMetrics.total,
          approachFraction,
        );
        return { label, lat, lng };
      }
      const start =
        spawn.finishing && spawn.dropoff ? spawn.dropoff : spawn.point;
      return { label, lat: start.lat, lng: start.lng };
    }
    // Phase 'riding' durante pré-embarque: motorista chegou em A, aguardando início.
    if (preBoarding) {
      return { label, lat: originLL.lat, lng: originLL.lng };
    }
    // Snap to exact B when fraction reaches 1 (OSRM endpoint ≠ ride coords)
    if (fraction >= 1) {
      return { label, lat: destinationLL.lat, lng: destinationLL.lng };
    }
    // [SIM] sobre o traçado viário A→B: a fração mapeia para o comprimento acumulado
    // da rota, então o carro percorre a RUA (T2). Sem rota real → lerp reto (atual).
    if (routeMetrics) {
      const [lat, lng] = pointAlongRoute(
        routeMetrics.coords,
        routeMetrics.cum,
        routeMetrics.total,
        fraction,
      );
      return { label, lat, lng };
    }
    return {
      label,
      lat: originLL.lat + (destinationLL.lat - originLL.lat) * fraction,
      lng: originLL.lng + (destinationLL.lng - originLL.lng) * fraction,
    };
  }, [
    showDriver,
    originLL,
    destinationLL,
    fraction,
    assignedDriver?.name,
    routeMetrics,
    preBoarding,
    spawn,
    phase,
    approachFraction,
    approachMetrics,
    finishingFraction,
    finishingMetrics,
  ]);

  // Busca a rota viária UMA vez por par de coords das pontas (T-PF-T1). As pontas
  // não mudam durante a corrida, então a chave nos lat/lng (primitivos) evita
  // refazer a chamada OSRM a cada `ride.updated` (WebSocket/polling, §8). Falha/
  // timeout/offline → fallback linha reta + ETA por haversine (marcado estimado).
  const originLat = originLL?.lat;
  const originLng = originLL?.lng;
  const destLat = destinationLL?.lat;
  const destLng = destinationLL?.lng;
  useEffect(() => {
    if (
      typeof originLat !== 'number' ||
      typeof originLng !== 'number' ||
      typeof destLat !== 'number' ||
      typeof destLng !== 'number'
    ) {
      setRoute(null);
      return;
    }
    const o = { lat: originLat, lng: originLng };
    const d = { lat: destLat, lng: destLng };
    const controller = new AbortController();
    void fetchRoute(o, d, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result) {
        setRoute({ ...result, estimated: false });
        return;
      }
      // Fallback: segmento reto + ETA estimado por haversine.
      const km = haversineKm(o, d);
      setRoute({
        coordinates: [
          [o.lat, o.lng],
          [d.lat, d.lng],
        ],
        distanceKm: km,
        durationMin: estimateDurationMin(km),
        estimated: true,
      });
    });
    return () => controller.abort();
  }, [originLat, originLng, destLat, destLng]);

  // Reverse geocode dos rótulos crus (T-PF-T4): só quando o label da ponta parece
  // coordenada. UMA chamada por ponta (chave nas coords+label), AbortController no
  // cleanup → sem rajada. Falha → mantém a coord (fallback silencioso). Corridas do
  // /solicitar já trazem rua (S6) e nem entram aqui.
  const originLabel = activeRide?.origin?.label;
  const destLabel = activeRide?.destination?.label;
  useEffect(() => {
    if (
      typeof originLat !== 'number' ||
      typeof originLng !== 'number' ||
      !looksLikeCoord(originLabel)
    ) {
      setResolvedOrigin(null);
      return;
    }
    const controller = new AbortController();
    void reverseGeocode(originLat, originLng, controller.signal).then(
      (name) => {
        if (!controller.signal.aborted && name) setResolvedOrigin(name);
      },
    );
    return () => controller.abort();
  }, [originLat, originLng, originLabel]);
  useEffect(() => {
    if (
      typeof destLat !== 'number' ||
      typeof destLng !== 'number' ||
      !looksLikeCoord(destLabel)
    ) {
      setResolvedDestination(null);
      return;
    }
    const controller = new AbortController();
    void reverseGeocode(destLat, destLng, controller.signal).then((name) => {
      if (!controller.signal.aborted && name) setResolvedDestination(name);
    });
    return () => controller.abort();
  }, [destLat, destLng, destLabel]);

  // Pernas [SIM] do motorista (T-PF-T11): UMA chamada por par de coords — todas as
  // pontas são estáveis na corrida, então `ride.updated` (WS/polling) NÃO redispara
  // (mesma armadilha de T1). Falha/timeout/offline → linha reta + ETA por haversine
  // (marcado estimado), idêntico a S7/T1. Reuso integral de `lib/osrm.ts`.
  const spawnLat = spawn?.point.lat;
  const spawnLng = spawn?.point.lng;
  const dropLat = spawn?.dropoff?.lat;
  const dropLng = spawn?.dropoff?.lng;
  // Origem da aproximação ao meu embarque: F (drop-off) quando finalizando, senão o spawn.
  const approachOriginLat = spawn?.finishing ? dropLat : spawnLat;
  const approachOriginLng = spawn?.finishing ? dropLng : spawnLng;

  /** Busca uma perna A→B e a guarda via `setter`, com fallback reto + ETA haversine. */
  function fetchLeg(
    fromLat: number | undefined,
    fromLng: number | undefined,
    toLat: number | undefined,
    toLng: number | undefined,
    setter: (r: RouteInfo | null) => void,
    signal: AbortSignal,
  ) {
    if (
      typeof fromLat !== 'number' ||
      typeof fromLng !== 'number' ||
      typeof toLat !== 'number' ||
      typeof toLng !== 'number'
    ) {
      setter(null);
      return;
    }
    const o = { lat: fromLat, lng: fromLng };
    const d = { lat: toLat, lng: toLng };
    void fetchRoute(o, d, signal).then((result) => {
      if (signal.aborted) return;
      if (result) {
        setter({ ...result, estimated: false });
        return;
      }
      const km = haversineKm(o, d);
      setter({
        coordinates: [
          [o.lat, o.lng],
          [d.lat, d.lng],
        ],
        distanceKm: km,
        durationMin: estimateDurationMin(km),
        estimated: true,
      });
    });
  }

  // Aproximação até A (F→A se finalizando, senão spawn→A).
  useEffect(() => {
    const controller = new AbortController();
    fetchLeg(
      approachOriginLat,
      approachOriginLng,
      originLat,
      originLng,
      setApproachRoute,
      controller.signal,
    );
    return () => controller.abort();
  }, [approachOriginLat, approachOriginLng, originLat, originLng]);

  // Perna de finalização spawn→F (só quando o motorista está terminando outra corrida).
  useEffect(() => {
    if (!spawn?.finishing) {
      setFinishingRoute(null);
      return;
    }
    const controller = new AbortController();
    fetchLeg(
      spawnLat,
      spawnLng,
      dropLat,
      dropLng,
      setFinishingRoute,
      controller.signal,
    );
    return () => controller.abort();
  }, [spawnLat, spawnLng, dropLat, dropLng, spawn?.finishing]);

  // Máquina de fases [SIM] do motorista (T-PF-T11) — vive 100% no front, ancorada na
  // janela pré-embarque (MATCHED/CONFIRMED). IN_TRANSIT/terminal → `riding` (leg A→B
  // existente). Trajeto: quando o motorista finaliza outra corrida, `finishing-ride`
  // percorre spawn→F (larga o outro passageiro em F) → `approaching` percorre F→A →
  // `riding` ao chegar em A. Sem finalização, vai direto a `approaching` (spawn→A).
  // Sob `prefers-reduced-motion`: sem timers, carro estático na origem da perna atual.
  // NÃO depende de status dentro do pré-embarque (MATCHED→CONFIRMED não reinicia).
  const approachReady = !!approachRoute;
  const finishingReady = !spawn?.finishing || !!finishingRoute;
  useEffect(() => {
    if (!showDriver || !preBoarding || !spawn) {
      setPhase('riding');
      return;
    }
    // Entrou na janela pré-embarque: define a fase inicial e zera as frações.
    setPhase(spawn.finishing ? 'finishing-ride' : 'approaching');
    setFinishingFraction(0);
    setApproachFraction(0);
    // Estático sob reduced-motion, ou enquanto alguma geometria necessária não chegou
    // (segura na origem da perna atual — não pisca em A).
    if (reducedMotion || !approachReady || !finishingReady) return;

    let cancelled = false;
    let intervalId = 0;
    // Anima uma fração 0→1 em passos de APPROACH_STEP; ao completar, chama `onDone`.
    const animate = (
      setFrac: (updater: (f: number) => number) => void,
      onDone: () => void,
    ) => {
      intervalId = window.setInterval(() => {
        setFrac((f) => {
          const next = f + APPROACH_STEP;
          if (next >= 1) {
            window.clearInterval(intervalId);
            if (!cancelled) onDone();
            return 1;
          }
          return next;
        });
      }, 140);
    };
    const runApproach = () => {
      if (cancelled) return;
      setPhase('approaching');
      animate(setApproachFraction, () => setPhase('riding')); // chegou em A → leg A→B (T2)
    };
    if (spawn.finishing) {
      setPhase('finishing-ride');
      animate(setFinishingFraction, runApproach); // spawn→F, depois F→A
    } else {
      runApproach(); // spawn→A
    }
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    showDriver,
    preBoarding,
    spawn,
    reducedMotion,
    approachReady,
    finishingReady,
  ]);

  // Timer do confirm inline: limpa no unmount/troca de corrida (sem setState órfão).
  useEffect(() => {
    return () => window.clearTimeout(confirmTimerRef.current);
  }, [rideId]);

  /** 1º clique arma a confirmação por ~3s; o 2º dispara o cancelamento real. */
  function handleCancelClick() {
    if (!confirmCancel) {
      setConfirmCancel(true);
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(
        () => setConfirmCancel(false),
        3000,
      );
      return;
    }
    window.clearTimeout(confirmTimerRef.current);
    setConfirmCancel(false);
    void handleAdvance('cancel');
  }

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
      const tone =
        action === 'complete'
          ? 'success'
          : action === 'cancel'
            ? 'warning'
            : 'info';
      toast.push(done, tone);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível avançar a corrida.';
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
          action={
            <Button onClick={() => navigate('/solicitar')}>
              Pedir corrida
            </Button>
          }
        />
      </Card>
    );
  }

  // ETA real estimado no match (T-BE3). Fallback 8 só quando nulo — corridas
  // delegadas não passam por `tryMatchRide` e seguem sem ETA local (§6.2).
  const eta = activeRide.etaMinutes ?? 8;
  // Cancelamento REAL (T-BE2) — ação PRIMÁRIA do passageiro (T-PF-T9), fora do
  // "Controle (demo)". Cancelável = não-terminal de posse local; `DELEGATED_OUT`
  // fica sob custódia do Core (o backend rejeita) → desabilitado com tooltip honesto.
  const delegatedOut = activeRide.status === RideStatus.DELEGATED_OUT;
  const canCancel = !terminal && !delegatedOut;
  // Pré-visualização [SIM] do cenário de delegação de saída (sem backend).
  const simInfo = delegationInfo({ delegatedToService: 'parceiro-demo' });

  // Balão do motorista (T8/T11): título + ETA variam por fase. NA APROXIMAÇÃO o ETA
  // é [SIM] (duração do trecho spawn→A decaindo) e vive SÓ no balão — NÃO sobrescreve
  // o `etaMinutes` [REAL] do hero (§10.7/§1). Em trânsito mantém o ETA real do hero.
  const residualApproachMin =
    approachRoute && phase === 'approaching'
      ? Math.max(1, approachRoute.durationMin * (1 - approachFraction))
      : null;
  let driverTipTitle: string | undefined;
  let driverTipEta: number | null;
  if (terminal) {
    driverTipTitle = undefined;
    driverTipEta = null;
  } else if (phase === 'finishing-ride') {
    driverTipTitle = 'Finalizando outra corrida';
    driverTipEta = null;
  } else if (phase === 'approaching') {
    driverTipTitle = 'Motorista a caminho';
    driverTipEta = residualApproachMin;
  } else if (preBoarding) {
    // Chegou em A antes de o operador iniciar a viagem (saga avança manual na demo).
    driverTipTitle = 'Motorista no ponto de embarque';
    driverTipEta = null;
  } else {
    driverTipTitle = undefined; // RideMap usa o default "Motorista a caminho"
    driverTipEta = eta; // ETA [REAL] do hero (T5/T8)
  }

  return (
    <div className="track">
      <div className="track__map">
        <RideMap
          mode="track"
          origin={activeRide.origin}
          destination={activeRide.destination}
          driver={driverPoint}
          driverArrived={status === RideStatus.COMPLETED}
          routePath={route?.coordinates ?? null}
          routeEstimated={route?.estimated ?? false}
          /* Pernas [SIM] da janela pré-embarque (T-PF-T11), só enquanto o carro ainda
             não embarcou (somem ao virar `riding`, evitando linha órfã no leg A→B):
             routePath2 = aproximação ao meu embarque (F→A ou spawn→A, teal);
             routePath3 = finalização da outra corrida (spawn→F, esmaecida) + marcador F.
             Tudo enquadrado na união spawn+F+A+B pelo fitBounds do RideMap. */
          routePath2={
            preBoarding && phase !== 'riding'
              ? (approachRoute?.coordinates ?? null)
              : null
          }
          routeEstimated2={approachRoute?.estimated ?? false}
          routePath3={
            preBoarding && phase !== 'riding' && spawn?.finishing
              ? (finishingRoute?.coordinates ?? null)
              : null
          }
          routeEstimated3={finishingRoute?.estimated ?? false}
          dropoff={
            preBoarding &&
            phase !== 'riding' &&
            spawn?.finishing &&
            spawn.dropoff
              ? { label: 'F', lat: spawn.dropoff.lat, lng: spawn.dropoff.lng }
              : null
          }
          /* Overlays on-map (T-PF-T8/T11): card "Corrida local" (conexão real do hero)
             + balão do motorista. Título/ETA variam por fase (T11): ETA [SIM] na
             aproximação, [REAL] do hero em trânsito; some no terminal. */
          trackTitle={
            info.kind === 'local' ? 'Corrida local · RideBridge' : info.label
          }
          connection={connection}
          driverTipTitle={driverTipTitle}
          driverEtaMinutes={driverTipEta}
        />
      </div>

      <aside className="track__panel scroll-fade" ref={panelRef}>
        {/* Status hero card (T-PF-T5): ETA + status + chips de frota/conexão no topo. */}
        <RideStatusHero
          status={activeRide.status}
          etaMinutes={eta}
          info={info}
          connection={connection}
          priceEstimate={
            activeRide.priceCents != null ? activeRide.priceCents / 100 : null
          }
        />

        {/* Transparência da delegação — dado REAL (§6.2 / T5.4). O hero já mostra a
            frota como chip; o badge autônomo fica só para delegação de ENTRADA/SAÍDA
            (`in`/`out`), onde carrega a info extra (frota parceira + nota do Core do
            leilão) que o chip não cobre — evita duplicar "Frota local" (T-PF-T5). */}
        {info.kind !== 'local' ? <DelegationBadge info={info} /> : null}

        <Card>
          <RideStatusStepper
            status={activeRide.status}
            rideId={activeRide.id}
          />
        </Card>

        {assignedDriver && info.kind !== 'out' ? (
          <Card>
            <DriverCard driver={assignedDriver} delegation={info} />
          </Card>
        ) : null}

        {/* Resumo da rota (routebox, §6.2). */}
        <Card className="routebox">
          {/* Distância + duração TOTAL da rota (OSRM, T-PF-T3) — informativo, é o
              comprimento do trajeto, NÃO o tempo restante/ETA (esse vive na pill,
              dado REAL do back; distinção §10.7). "~ rota estimada" no fallback.
              Sem rota → some (não mostra "0 km"). */}
          {route ? (
            <p
              className="routebox__meta"
              data-estimated={route.estimated}
              role="status"
            >
              <Route size={14} aria-hidden="true" />
              <span>
                <strong className="tnum">
                  {formatDistance(route.distanceKm)}
                </strong>
                {' · '}
                <span className="tnum">
                  {formatDuration(route.durationMin)}
                </span>
                {route.estimated ? (
                  <span className="routebox__meta-est"> · ~ rota estimada</span>
                ) : null}
              </span>
            </p>
          ) : null}
          <div className="routebox__row">
            <span className="routebox__pin routebox__pin--a" aria-hidden="true">
              A
            </span>
            {/* Duas linhas (T-PF-T7): título em negrito + endereço (--muted), cada um
                truncado por ellipsis. Sem vírgula no label → só o título. */}
            <span className="routebox__text">
              <span className="routebox__title">{originParts.title}</span>
              {originParts.address ? (
                <span className="routebox__addr">{originParts.address}</span>
              ) : null}
            </span>
          </div>
          <span className="routebox__line" aria-hidden="true" />
          <div className="routebox__row">
            <span className="routebox__pin routebox__pin--b" aria-hidden="true">
              B
            </span>
            <span className="routebox__text">
              <span className="routebox__title">{destinationParts.title}</span>
              {destinationParts.address ? (
                <span className="routebox__addr">
                  {destinationParts.address}
                </span>
              ) : null}
            </span>
          </div>
        </Card>

        {/* Ação PRIMÁRIA do passageiro (T-PF-T9): "Cancelar corrida" REAL (T-BE2),
            destacada (full-width, contorno laranja) FORA do "Controle (demo)". Mantém
            a lógica de habilitação anterior — desabilita em terminal/`DELEGATED_OUT`
            (custódia do Core) com tooltip honesto; clique → chamada direta (sem modal). */}
        <Button
          variant="ghost"
          block
          className={['track__cancel', confirmCancel ? 'is-confirming' : '']
            .filter(Boolean)
            .join(' ')}
          disabled={!canCancel || pending !== null}
          onClick={handleCancelClick}
          title={
            delegatedOut
              ? 'Corrida sob custódia do Core — cancelamento coordenado ainda não disponível'
              : 'Cancela a corrida e libera o motorista (→ CANCELLED)'
          }
        >
          {pending === 'cancel' ? (
            <Loader2 size={16} className="demobox__spin" aria-hidden="true" />
          ) : (
            <Ban size={16} aria-hidden="true" />
          )}
          {pending === 'cancel'
            ? 'Cancelando…'
            : confirmCancel
              ? 'Confirmar cancelamento?'
              : 'Cancelar corrida'}
        </Button>

        <DemoActions
          status={activeRide.status}
          pending={pending}
          onAdvance={handleAdvance}
          simulate={simulate}
          onToggleSimulate={() => setSimulate((value) => !value)}
        />

        {/* Saída do estado terminal (P0, §4): FAILED deixava o passageiro num beco
            sem saída ("solicite uma nova corrida" sem botão). Fecha o ciclo também
            em COMPLETED/CANCELLED. Limpa a corrida ativa antes de navegar. */}
        {terminal ? (
          <Button
            block
            onClick={() => {
              setActiveRide(null);
              navigate('/solicitar');
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Solicitar nova corrida
          </Button>
        ) : null}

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
              Simulação visual: nenhuma chamada ao backend. A delegação real é
              disparada por overflow — zere a frota no{' '}
              <strong>Controle da Frota</strong> e peça uma nova corrida.
            </p>
          </Card>
        ) : null}
      </aside>
    </div>
  );
}
