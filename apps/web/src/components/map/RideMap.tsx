import { useEffect, useMemo, useRef, useState } from 'react';
// ARMADILHA (§10.2): este import é OBRIGATÓRIO — sem o CSS do Mapbox GL o canvas
// e os controles renderizam quebrados (espelha a antiga armadilha do Leaflet CSS).
import 'mapbox-gl/dist/mapbox-gl.css';
import { Navigation } from 'lucide-react';
import Map, {
  AttributionControl,
  Layer,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  Source,
  type LayerProps,
  type MapRef,
} from 'react-map-gl/mapbox';
import type { GeoPoint } from '@ridefleet/shared';
import type { ConnectionMode } from '../../context/RideContext';
import { connectionChip } from '../../lib/labels';
import { formatDuration } from '../../lib/format';
import { DestinationPin, DriverMarker, DropoffPin, OriginPin } from './markers';
import './RideMap.css';

/** Coordenada simples devolvida pelos callbacks. */
export type LatLng = { lat: number; lng: number };

/** Papéis de marcador arrastável (motorista não é arrastável). */
export type DragRole = 'origin' | 'destination';

type RideMapMode = 'request' | 'track';

type RideMapProps = {
  origin?: GeoPoint | null;
  destination?: GeoPoint | null;
  /** Posição do motorista — [SIM], interpolada no front (§6.2). */
  driver?: GeoPoint | null;
  /**
   * Chegada celebrada (COMPLETED, §4): troca o pulso em loop do marcador por um
   * único anel verde de confirmação que expande e some (reduced-motion → estático).
   */
  driverArrived?: boolean;
  mode: RideMapMode;
  /**
   * Clique no mapa (modo 'request'). A página chamadora decide se o ponto vira
   * origem (1º) ou destino (2º) — o mapa só reporta a coordenada (§6.1).
   */
  onPick?: (point: LatLng) => void;
  /** Arrasto de um pino A/B — devolve a nova coordenada (§6.1). */
  onDrag?: (role: DragRole, point: LatLng) => void;
  /**
   * Papel que o próximo clique no mapa define (modo 'request'). Alimenta o hint
   * on-map "Clique no mapa para definir origem/destino" (S4).
   */
  pickRole?: DragRole;
  /** Mostra o card on-map "Frota local disponível" (modo 'request', S4). */
  showFleetCard?: boolean;
  /**
   * Card on-map do `mode='track'` (T-PF-T8): título da frota (ex.: "Corrida local ·
   * RideBridge" ou a frota da delegação). Espelha o `ridemap__fleet` do request.
   */
  trackTitle?: string;
  /**
   * Conexão de tempo real (§8) — alimenta o dot+texto do card on-map do track
   * (mesma fonte do hero T5, via `connectionChip`). Só usado no `mode='track'`.
   */
  connection?: ConnectionMode;
  /**
   * Título do balão do motorista (T-PF-T11). Default: "Motorista a caminho".
   * Permite variar a mensagem por fase ("Finalizando outra corrida", "Motorista
   * no ponto de embarque"). Só usado no `mode='track'`.
   */
  driverTipTitle?: string;
  /**
   * ETA do balão do motorista (min). Na janela pré-embarque é o ETA `[SIM]` da
   * aproximação spawn→A (T11); em trânsito é o `etaMinutes` `[REAL]` do hero (T5/T8).
   * `null`/ausente oculta a linha "chega em"; o marcador segue visível.
   */
  driverEtaMinutes?: number | null;
  /**
   * Geometria da rota sobre as ruas (OSRM, S7) em ordem Leaflet `[lat, lng]`.
   * Quando presente, substitui o segmento reto origem→destino e o `fitBounds`
   * enquadra a rota inteira. Ausente/`null` → cai na linha reta (fallback).
   */
  routePath?: [number, number][] | null;
  /** True quando a rota exibida é a estimativa reta (fallback) — linha tracejada (S7). */
  routeEstimated?: boolean;
  /**
   * Rota de aproximação do motorista ao embarque (F→A ou spawn→A) em `[lat, lng]`
   * (T-PF-T11). Desenhada como linha secundária tracejada teal (distinta da principal
   * A→B) e dobrada no `fitBounds`. Só no `mode='track'`. Ausente → nada extra.
   */
  routePath2?: [number, number][] | null;
  /** True quando a rota de aproximação é a estimativa reta (fallback) — dash mais esparso. */
  routeEstimated2?: boolean;
  /**
   * Perna de FINALIZAÇÃO da outra corrida (spawn→F) em `[lat, lng]` (T-PF-T11) —
   * desenhada esmaecida/cinza (a "outra corrida" que o motorista termina antes de vir).
   * Dobrada no `fitBounds`. Só no `mode='track'`. Ausente → nada extra.
   */
  routePath3?: [number, number][] | null;
  /** True quando a perna de finalização é a estimativa reta (fallback). */
  routeEstimated3?: boolean;
  /**
   * Ponto F `[SIM]` (T-PF-T11): drop-off da outra corrida que o motorista finaliza
   * antes de me buscar. Renderiza um marcador "F" no `mode='track'`. Ausente → nada.
   */
  dropoff?: GeoPoint | null;
  /**
   * Sinal de redimensionamento (S5): qualquer mudança deste valor dispara
   * `map.resize()` após a transição. OBRIGATÓRIO ao alternar fullscreen, senão o
   * canvas WebGL fica cinza/desalinhado.
   */
  resizeSignal?: unknown;
  /** Centro inicial. Default: cidade da demo (Patos de Minas/MG, §16.8). */
  center?: LatLng;
  zoom?: number;
  className?: string;
};

/** Centro/zoom iniciais da demo — Patos de Minas/MG (§16.8). */
export const DEMO_CENTER: LatLng = { lat: -18.5789, lng: -46.5181 };
export const DEMO_ZOOM = 14;

/**
 * Estilos do tema dual (D1, F8): Navigation day/night — desenhado para apps de
 * mobilidade. Selecionados pelo tema do app (`data-theme` no `<html>`) com
 * fallback em `prefers-color-scheme`.
 */
export const MAP_STYLE_DAY = 'mapbox://styles/mapbox/navigation-day-v1';
export const MAP_STYLE_NIGHT = 'mapbox://styles/mapbox/navigation-night-v1';

// Token público (pk.*) — restrito por URL (§7.5). Sem ele o mapa degrada com
// mensagem clara (§7.3), nunca tela branca.
const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

// Cores da marca (§10) — agora literais no `paint` (o WebGL não resolve CSS var).
const ROUTE_COLOR = '#f04e23'; // laranja RideBridge (principal A→B)
const APPROACH_COLOR = '#17afa5'; // teal urbano (aproximação ao embarque)
const FINISHING_COLOR = '#8a9099'; // cinza neutro (outra corrida — não compete)

/**
 * Sequência de `line-dasharray` (técnica oficial "animate a line") para o efeito
 * de FLUXO/pulso da rota no track. Cada frame é um padrão de tracejado; ciclá-los
 * dá a sensação de "formigas marchando" no sentido do trajeto. Unidades em larguras
 * de linha (§6.3 / armadilha §10.9), não px.
 */
const DASH_FLOW: number[][] = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];

function hasCoords(
  point?: GeoPoint | null,
): point is GeoPoint & { lat: number; lng: number } {
  return (
    !!point && typeof point.lat === 'number' && typeof point.lng === 'number'
  );
}

// --- Helpers de borda: a conversão [lat,lng] → [lng,lat] vive SÓ aqui (D2/§5.2).
// ⚠️ A armadilha nº 1 da migração: inverter manda pino/rota pro oceano (0,0).

/** Geometria de rota `[lat,lng]` → Feature GeoJSON `[lng,lat]` (Mapbox). */
function pathToGeoJSON(
  path: [number, number][],
): GeoJSON.Feature<GeoJSON.LineString> {
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'LineString',
      coordinates: path.map(([lat, lng]) => [lng, lat]),
    },
  };
}

type MapTheme = 'day' | 'night';

/**
 * Lê o tema do mapa a partir do `data-theme` do app no `<html>`. O app hoje é
 * **light-only** (`tokens.css` sem dark), então SEM `data-theme` o mapa fica DAY
 * — casa com a UI clara (§D1: "fallback navigation-day-v1 quando não há tema").
 * Deliberadamente NÃO seguimos `prefers-color-scheme`: o app não acompanha o dark
 * do SO, então um mapa noturno sobre a UI clara fica dissonante. Quando o tema dual
 * do app passar a setar `data-theme="dark"`/"night", o mapa segue automaticamente.
 */
function readMapTheme(): MapTheme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'night') return 'night';
  }
  return 'day';
}

/** Tema do mapa (D1): segue o `data-theme` do app no `<html>` (light-only hoje). */
function useMapTheme(): MapTheme {
  const [theme, setTheme] = useState<MapTheme>(() => readMapTheme());
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const observer = new MutationObserver(() => setTheme(readMapTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);
  return theme;
}

/** Lê e observa `prefers-reduced-motion` (SSR-safe) — gate das animações rAF. */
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

/**
 * Mapa interativo real (Mapbox GL + react-map-gl v8, decisão F8 — reverte a F1)
 * reutilizado por Solicitar (§6.1, mode='request') e Acompanhar (§6.2, mode='track').
 * Estilo Navigation day/night, autenticado por token (§7). A API de props é
 * **estável** (D2): a conversão [lat,lng]↔[lng,lat] é encapsulada aqui (§5).
 */
export function RideMap({
  origin,
  destination,
  driver,
  driverArrived = false,
  mode,
  onPick,
  onDrag,
  pickRole = 'origin',
  showFleetCard = false,
  trackTitle,
  connection,
  driverTipTitle,
  driverEtaMinutes,
  resizeSignal,
  routePath,
  routeEstimated = false,
  routePath2,
  routeEstimated2 = false,
  routePath3,
  routeEstimated3 = false,
  dropoff,
  center = DEMO_CENTER,
  zoom = DEMO_ZOOM,
  className,
}: RideMapProps) {
  const mapRef = useRef<MapRef>(null);
  const theme = useMapTheme();
  const reducedMotion = usePrefersReducedMotion();
  // O canvas só aceita fitBounds/animações depois que o estilo carrega (onLoad).
  const [loaded, setLoaded] = useState(false);

  const originLL = hasCoords(origin)
    ? { lat: origin.lat, lng: origin.lng }
    : null;
  const destinationLL = hasCoords(destination)
    ? { lat: destination.lat, lng: destination.lng }
    : null;
  const driverLL = hasCoords(driver)
    ? { lat: driver.lat, lng: driver.lng }
    : null;
  const dropoffLL = hasCoords(dropoff)
    ? { lat: dropoff.lat, lng: dropoff.lng }
    : null;

  const hasRoutePath = Array.isArray(routePath) && routePath.length >= 2;
  const hasRoutePath2 = Array.isArray(routePath2) && routePath2.length >= 2;
  const hasRoutePath3 = Array.isArray(routePath3) && routePath3.length >= 2;
  // Assinatura barata da rota (comprimento + extremos) — evita refazer o
  // fitBounds/animação a cada render quando a geometria não mudou.
  const routeKey = hasRoutePath
    ? `${routePath!.length}:${routePath![0].join(',')}:${routePath![routePath!.length - 1].join(',')}`
    : '';
  const route2Key = hasRoutePath2
    ? `${routePath2!.length}:${routePath2![0].join(',')}:${routePath2![routePath2!.length - 1].join(',')}`
    : '';
  const route3Key = hasRoutePath3
    ? `${routePath3!.length}:${routePath3![0].join(',')}:${routePath3![routePath3!.length - 1].join(',')}`
    : '';

  // Pontos que guiam o reenquadramento automático (em {lat,lng}; cálculo idêntico
  // ao do Leaflet — D3). Com rota real (S7), enquadra a GEOMETRIA inteira via os
  // dois cantos da bounding box. Com rota de aproximação (T11), a bbox cobre a
  // UNIÃO principal A→B + spawn→A — o carro nasce dentro da viewport e o fit não
  // persegue o motorista (driver fica sempre dentro da bbox fixa).
  const fitPoints = useMemo(() => {
    const points: LatLng[] = [];
    if (hasRoutePath || hasRoutePath2 || hasRoutePath3) {
      let minLat = Infinity;
      let minLng = Infinity;
      let maxLat = -Infinity;
      let maxLng = -Infinity;
      const fold = (coords: [number, number][]) => {
        for (const [lat, lng] of coords) {
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
        }
      };
      if (hasRoutePath) fold(routePath!);
      if (hasRoutePath2) fold(routePath2!);
      if (hasRoutePath3) fold(routePath3!);
      points.push({ lat: minLat, lng: minLng }, { lat: maxLat, lng: maxLng });
    } else {
      if (originLL) points.push(originLL);
      if (destinationLL) points.push(destinationLL);
    }
    // O motorista NÃO entra no fit (armadilha T-MB4/§10): ele já anda DENTRO da
    // bbox das rotas (principal A→B + aproximação spawn→A + finalização spawn→F),
    // então incluí-lo faria o fitBounds reanimar a cada tick (140ms) — o Mapbox
    // sempre reinicia o easeTo, mesmo para os mesmos bounds, "perseguindo" o carro
    // (o Leaflet era idempotente nesse caso). A bbox é fixa por geometria.
    return points;
    // Deps cobrem a identidade dos pontos (chaves de rota + lat/lng); o cálculo
    // do bbox usa os arrays brutos, estáveis quando as chaves não mudam.
  }, [
    routeKey,
    route2Key,
    route3Key,
    originLL?.lat,
    originLL?.lng,
    destinationLL?.lat,
    destinationLL?.lng,
    mode,
  ]);

  // Linha de rota: geometria real (S7) quando houver; senão o segmento reto
  // origem→destino (fallback/estado anterior).
  const routeLine: [number, number][] | null = hasRoutePath
    ? routePath!
    : originLL && destinationLL
      ? [
          [originLL.lat, originLL.lng],
          [destinationLL.lat, destinationLL.lng],
        ]
      : null;
  const hasRouteLine = !!routeLine;

  // GeoJSON das rotas (memo na assinatura — `data` com identidade estável, para
  // não recriar a fonte a cada tick do motorista, armadilha §10/T-MB3).
  // `data` com identidade estável (chave de rota) — não recriar a fonte a cada
  // tick do motorista (armadilha §10/T-MB3). routePath2/3 mudam só com a chave.
  const routeGeo = useMemo(
    () => (routeLine ? pathToGeoJSON(routeLine) : null),
    [
      routeKey,
      originLL?.lat,
      originLL?.lng,
      destinationLL?.lat,
      destinationLL?.lng,
    ],
  );
  const route2Geo = useMemo(
    () => (hasRoutePath2 ? pathToGeoJSON(routePath2!) : null),
    [route2Key],
  );
  const route3Geo = useMemo(
    () => (hasRoutePath3 ? pathToGeoJSON(routePath3!) : null),
    [route3Key],
  );

  // Hint on-map (S4): só no modo request e enquanto o ponto que o próximo clique
  // define ainda não tem pino. Some assim que o ponto é marcado.
  const hintText =
    mode !== 'request'
      ? null
      : pickRole === 'destination'
        ? destinationLL
          ? null
          : 'Clique no mapa para definir o destino'
        : originLL
          ? null
          : 'Clique no mapa para definir a origem';

  // --- Reenquadramento automático (T-MB4, substitui AutoFit). Opera nos pontos
  // em {lat,lng} e converte os 2 cantos para [lng,lat] no fitBounds. Só após o
  // onLoad (estilo carregado); 1 ponto (ou bbox degenerada) → easeTo.
  const fitSignature = useMemo(
    () =>
      fitPoints.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|'),
    [fitPoints],
  );
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || fitPoints.length === 0) return;
    if (fitPoints.length === 1) {
      map.easeTo({
        center: [fitPoints[0].lng, fitPoints[0].lat],
        zoom: Math.max(map.getZoom(), DEMO_ZOOM),
        duration: 600,
      });
      return;
    }
    let minLat = Infinity;
    let minLng = Infinity;
    let maxLat = -Infinity;
    let maxLng = -Infinity;
    for (const p of fitPoints) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    // Bounds de 1 ponto (min==max) → easeTo (evita zoom "infinito" do fitBounds).
    if (minLat === maxLat && minLng === maxLng) {
      map.easeTo({
        center: [minLng, minLat],
        zoom: Math.max(map.getZoom(), DEMO_ZOOM),
        duration: 600,
      });
      return;
    }
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: 64, maxZoom: 16, duration: 600 },
    );
  }, [fitSignature, loaded, fitPoints]);

  // --- Revalida o tamanho do canvas ao alternar fullscreen (S5, T-MB4). O
  // react-map-gl já observa o container (ResizeObserver), mas o resize explícito
  // após a transição CSS (240ms) é a rede de segurança (armadilha §10.6). Ignora
  // o mount inicial.
  const resizeMounted = useRef(false);
  useEffect(() => {
    if (!resizeMounted.current) {
      resizeMounted.current = true;
      return;
    }
    const timer = setTimeout(() => mapRef.current?.resize(), 240);
    return () => clearTimeout(timer);
  }, [resizeSignal]);

  // --- Pulso/fluxo da rota no track (T-MB3/§6.4): cicla `line-dasharray` num loop
  // rAF (principal A→B + aproximação teal). Atrás de prefers-reduced-motion. As
  // chamadas vão via getMap() (setPaintProperty não passa pelo MapRef, §D4) e cada
  // tick guarda `getLayer` (o layer some por instantes no setStyle do tema).
  useEffect(() => {
    if (reducedMotion || !loaded || mode !== 'track') return;
    const animated: string[] = [];
    if (hasRouteLine) animated.push('route-line');
    if (hasRoutePath2) animated.push('route2-line');
    if (animated.length === 0) return;
    const map = mapRef.current?.getMap();
    if (!map) return;
    let raf = 0;
    let step = -1;
    const frame = (time: number) => {
      const next = Math.floor((time / 60) % DASH_FLOW.length);
      if (next !== step) {
        step = next;
        for (const id of animated) {
          if (map.getLayer(id)) {
            try {
              map.setPaintProperty(id, 'line-dasharray', DASH_FLOW[step]);
            } catch {
              /* layer em transição (setStyle) — ignora este tick */
            }
          }
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      // Restaura o dasharray de REPOUSO de cada camada — NÃO um blanket `undefined`:
      // o principal (route-line) repousa SÓLIDO, mas a aproximação (route2-line) tem
      // tracejado declarativo de repouso (§6.3, distinção da principal). Um
      // setPaintProperty imperativo não é re-aplicado pelo react-map-gl (sem diff de
      // prop), então precisamos repor o valor certo aqui — senão a teal vira sólida.
      const resting: Record<string, number[] | undefined> = {
        'route-line': undefined,
        'route2-line': routeEstimated2 ? [2, 10] : [4, 9],
      };
      for (const id of animated) {
        if (map.getLayer(id)) {
          try {
            map.setPaintProperty(id, 'line-dasharray', resting[id]);
          } catch {
            /* layer em transição (setStyle) — ignora */
          }
        }
      }
    };
  }, [
    reducedMotion,
    loaded,
    mode,
    hasRouteLine,
    routeKey,
    hasRoutePath2,
    route2Key,
    routeEstimated2,
  ]);

  // --- "Desenhar" a rota no request (T-MB3/§6.4): revela a linha do início ao fim
  // animando `line-trim-offset` [p,1] (p:0→1) em ~600ms. Polimento — degrada para
  // rota completa sob reduced-motion / OSRM estimado (linha tracejada estática).
  useEffect(() => {
    if (reducedMotion || !loaded) return;
    if (!(mode === 'request' && hasRoutePath && !routeEstimated)) return;
    const map = mapRef.current?.getMap();
    if (!map || !map.getLayer('route-line')) return;
    let raf = 0;
    let start = 0;
    const DURATION = 600;
    const setTrim = (value: [number, number]) => {
      if (map.getLayer('route-line')) {
        try {
          map.setPaintProperty('route-line', 'line-trim-offset', value);
        } catch {
          /* ignore */
        }
      }
    };
    setTrim([0, 1]); // começa escondida
    const frame = (time: number) => {
      if (!start) start = time;
      const p = Math.min(1, (time - start) / DURATION);
      setTrim([p, 1]);
      if (p < 1) raf = requestAnimationFrame(frame);
      else setTrim([0, 0]); // totalmente visível
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      setTrim([0, 0]); // garante a rota visível ao limpar
    };
  }, [reducedMotion, loaded, mode, hasRoutePath, routeEstimated, routeKey]);

  // --- Paint das camadas de rota (§6.3). O track NÃO embute dasharray (o loop rAF
  // é dono dele); o request estimado embute o tracejado estático [3,4].
  const routePaint: LayerProps['paint'] = {
    'line-color': ROUTE_COLOR,
    'line-width': 4,
    'line-opacity': 0.9,
    ...(mode === 'request' && routeEstimated
      ? { 'line-dasharray': [3, 4] }
      : {}),
  };
  const approachPaint: LayerProps['paint'] = {
    'line-color': APPROACH_COLOR,
    'line-width': 3,
    'line-opacity': 0.72,
    // O fluxo (rAF) assume o dasharray; sob reduced-motion fica este estático.
    'line-dasharray': routeEstimated2 ? [2, 10] : [4, 9],
  };
  const finishingPaint: LayerProps['paint'] = {
    'line-color': FINISHING_COLOR,
    'line-width': 3,
    'line-opacity': 0.6,
    'line-dasharray': routeEstimated3 ? [2, 10] : [3, 8],
  };
  const lineLayout: LayerProps['layout'] = {
    'line-cap': 'round',
    'line-join': 'round',
  };

  const showDriverTip =
    mode === 'track' &&
    (!!driverTipTitle || typeof driverEtaMinutes === 'number');

  // Degradação sem token (§7.3): mensagem clara, nunca tela branca. (Hooks acima já
  // rodaram — o token é constante, então a contagem de hooks é estável.)
  if (!MAPBOX_TOKEN) {
    return (
      <div
        className={[
          'ridemap',
          `ridemap--${mode}`,
          'ridemap--notoken',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        role="status"
      >
        <p>
          Mapa indisponível: defina <code>VITE_MAPBOX_TOKEN</code>.
        </p>
      </div>
    );
  }

  return (
    <div
      className={['ridemap', `ridemap--${mode}`, className]
        .filter(Boolean)
        .join(' ')}
    >
      <Map
        ref={mapRef}
        reuseMaps
        mapboxAccessToken={MAPBOX_TOKEN}
        mapStyle={theme === 'night' ? MAP_STYLE_NIGHT : MAP_STYLE_DAY}
        initialViewState={{ longitude: center.lng, latitude: center.lat, zoom }}
        style={{ width: '100%', height: '100%' }}
        attributionControl={false}
        onLoad={() => setLoaded(true)}
        onClick={(event) =>
          mode === 'request' &&
          onPick?.({ lat: event.lngLat.lat, lng: event.lngLat.lng })
        }
      >
        {/* Zoom no canto inferior-DIREITO (ambos os modos): forma um grupo coeso com
            o card on-map logo acima dele (harmonia da referência). Escala no
            inferior-esquerdo. */}
        <NavigationControl showCompass={false} position="bottom-right" />
        <ScaleControl unit="metric" position="bottom-left" />
        {/* Atribuição obrigatória (§7.6): logo + © não podem ser ocultados no free
            tier. Vai para o inferior-ESQUERDO (com logo/escala) p/ liberar o canto
            inferior-direito ao grupo card + zoom. Créditos dos serviços [EXT]. */}
        <AttributionControl
          position="bottom-left"
          customAttribution={['Rotas: OSRM', 'Geocoding: Nominatim']}
        />

        {/* --- Rotas (empilhamento: finalização → aproximação → principal; a última
            renderiza por cima, espelhando a ordem do Leaflet). GeoJSON em [lng,lat]. */}
        {mode === 'track' && route3Geo && (
          <Source id="route3" type="geojson" data={route3Geo}>
            <Layer
              id="route3-line"
              type="line"
              layout={lineLayout}
              paint={finishingPaint}
            />
          </Source>
        )}
        {mode === 'track' && route2Geo && (
          <Source id="route2" type="geojson" data={route2Geo}>
            <Layer
              id="route2-line"
              type="line"
              layout={lineLayout}
              paint={approachPaint}
            />
          </Source>
        )}
        {routeGeo && (
          <Source id="route" type="geojson" data={routeGeo}>
            <Layer
              id="route-line"
              type="line"
              layout={lineLayout}
              paint={routePaint}
            />
          </Source>
        )}

        {/* --- Marcadores A/B (gota, ponta inferior → anchor="bottom"). Arrastáveis
            só no request; onDragEnd devolve a nova coord (e.lngLat → {lat,lng}). */}
        {originLL && (
          <Marker
            longitude={originLL.lng}
            latitude={originLL.lat}
            anchor="bottom"
            draggable={mode === 'request'}
            onDragEnd={(event) =>
              onDrag?.('origin', {
                lat: event.lngLat.lat,
                lng: event.lngLat.lng,
              })
            }
          >
            <OriginPin />
          </Marker>
        )}
        {destinationLL && (
          <Marker
            longitude={destinationLL.lng}
            latitude={destinationLL.lat}
            anchor="bottom"
            draggable={mode === 'request'}
            onDragEnd={(event) =>
              onDrag?.('destination', {
                lat: event.lngLat.lat,
                lng: event.lngLat.lng,
              })
            }
          >
            <DestinationPin />
          </Marker>
        )}

        {/* Marcador F [SIM] (T-PF-T11): drop-off da outra corrida. Só no track. */}
        {mode === 'track' && dropoffLL && (
          <Marker
            longitude={dropoffLL.lng}
            latitude={dropoffLL.lat}
            anchor="bottom"
          >
            <DropoffPin />
          </Marker>
        )}

        {/* Motorista — só no track. [SIM]: posição interpolada, não é GPS. O balão
            (Popup permanente) é ancorado nas MESMAS coords → segue o carro ao se
            mover; sem botão de fechar; some no terminal. Título/ETA variam por fase. */}
        {mode === 'track' && driverLL && (
          <>
            <Marker
              longitude={driverLL.lng}
              latitude={driverLL.lat}
              anchor="center"
            >
              <DriverMarker arrived={driverArrived} />
            </Marker>
            {showDriverTip && (
              <Popup
                longitude={driverLL.lng}
                latitude={driverLL.lat}
                anchor="bottom"
                offset={16}
                closeButton={false}
                closeOnClick={false}
                focusAfterOpen={false}
                className="ridemap__driver-tip"
              >
                <span className="ridemap__driver-tip-title">
                  {driverTipTitle ?? 'Motorista a caminho'}
                </span>
                {typeof driverEtaMinutes === 'number' ? (
                  <span className="ridemap__driver-tip-eta tnum">
                    chega em {formatDuration(driverEtaMinutes)}
                  </span>
                ) : null}
              </Popup>
            )}
          </>
        )}
      </Map>

      {/* Overlays on-map (S4): irmãos do canvas, dentro do stacking isolado de
          .request__map/.track__map — não sobrepõem o painel. pointer-events: none
          deixa o clique/zoom do mapa passar por baixo. */}
      {hintText ? (
        <div className="ridemap__hint" role="status">
          {hintText}
        </div>
      ) : null}

      {mode === 'request' && showFleetCard ? (
        <aside className="ridemap__fleet" aria-label="Frota local disponível">
          <p className="ridemap__fleet-title">
            <span className="ridemap__fleet-dot" aria-hidden="true" />
            Frota local disponível
          </p>
          <p className="ridemap__fleet-sub">Delegação via Core se necessário</p>
        </aside>
      ) : null}

      {mode === 'track' ? (
        <aside
          className="ridemap__track-card"
          aria-label="Acompanhamento da corrida"
        >
          <p className="ridemap__track-title">
            {trackTitle ?? 'Corrida local · RideBridge'}
          </p>
          <p className="ridemap__track-sub">Acompanhamento em tempo real</p>
          <p
            className="ridemap__track-conn"
            style={{
              ['--conn-color' as string]:
                connectionChip[connection ?? 'offline'].color,
            }}
          >
            <span className="ridemap__track-dot" aria-hidden="true" />
            {connectionChip[connection ?? 'offline'].label}
          </p>
          {driverLL ? (
            <p className="ridemap__track-sim">
              <Navigation size={12} aria-hidden="true" />
              Posição do motorista simulada (demo)
            </p>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
