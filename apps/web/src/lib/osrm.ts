/**
 * Client OSRM (OSM) — rota **sobre as ruas** entre dois pontos (T-PF-S7).
 *
 * Serviço público OSM **sem token** (`router.project-osrm.org`, decisão F9 /
 * FRONTEND_SPEC §6.1). Sempre com **fallback**: falha/timeout/offline → `null`, e
 * o chamador desenha a linha reta atual + ETA por haversine (estimativa).
 *
 * ARMADILHA: o OSRM espera **`lng,lat`** (longitude primeiro) na URL — inverter
 * manda a rota pro oceano. O GeoJSON devolvido também é `[lng, lat]`; convertemos
 * para `[lat, lng]` (ordem do Leaflet) ao montar a geometria.
 */

export type LatLng = { lat: number; lng: number };

/** Resultado de uma rota: geometria (já em `[lat, lng]`) + distância + duração. */
export type RouteResult = {
  /** Coordenadas da rota em ordem Leaflet `[lat, lng]`. */
  coordinates: [number, number][];
  /** Distância em quilômetros. */
  distanceKm: number;
  /** Duração estimada em minutos. */
  durationMin: number;
};

const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';
const TIMEOUT_MS = 4000;
/** Velocidade média urbana p/ o ETA estimado do fallback (espelha o back, M9). */
const AVERAGE_URBAN_SPEED_KMH = 30;
const EARTH_RADIUS_KM = 6371;

type OsrmGeometry = { coordinates?: [number, number][] };
type OsrmRoute = {
  geometry?: OsrmGeometry;
  distance?: number;
  duration?: number;
};
type OsrmResponse = { code?: string; routes?: OsrmRoute[] };

/**
 * Busca a rota viária origem → destino. Devolve `null` em qualquer falha
 * (rede/timeout/resposta inválida) para o chamador cair no fallback reto.
 */
export async function fetchRoute(
  origin: LatLng,
  destination: LatLng,
  signal?: AbortSignal,
): Promise<RouteResult | null> {
  // lng,lat — longitude PRIMEIRO (armadilha clássica do OSRM).
  const coords = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
  const url = `${OSRM_BASE}/${coords}?overview=full&geometries=geojson`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  if (signal) {
    if (signal.aborted) controller.abort();
    else
      signal.addEventListener('abort', () => controller.abort(), {
        once: true,
      });
  }

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const data = (await response.json()) as OsrmResponse;
    const route = data.routes?.[0];
    const geometry = route?.geometry?.coordinates;
    if (!route || !Array.isArray(geometry) || geometry.length < 2) return null;
    // GeoJSON [lng, lat] → Leaflet [lat, lng].
    const coordinates = geometry.map(
      ([lng, lat]) => [lat, lng] as [number, number],
    );
    return {
      coordinates,
      distanceKm: (route.distance ?? 0) / 1000,
      durationMin: (route.duration ?? 0) / 60,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Distância em linha reta (km) entre dois pontos (Haversine). */
export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** ETA estimado (min) a partir de uma distância em km e a velocidade urbana média. */
export function estimateDurationMin(distanceKm: number): number {
  return (distanceKm / AVERAGE_URBAN_SPEED_KMH) * 60;
}
