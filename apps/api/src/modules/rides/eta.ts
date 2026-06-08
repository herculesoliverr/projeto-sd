import { type GeoPoint } from '@ridefleet/shared';

/**
 * Heurística de ETA (M9 / T-BE3). Sem um serviço de roteamento, estimamos o
 * tempo de chegada pela distância em linha reta (haversine) entre origem e
 * destino dividida por uma velocidade média urbana. Endereços da demo podem vir
 * só com `label` (sem `lat`/`lng`), então caímos em um default quando não há
 * coordenadas utilizáveis. Decisão registrada em `docs/decisions.md`.
 *
 * Extraído de `rides.service.ts` para testabilidade pura (§18 / T-QA2): mesmas
 * funções, mesmo comportamento — só passaram a viver num módulo isolado.
 */
export const AVERAGE_URBAN_SPEED_KMH = 30; // trânsito urbano típico (~30 km/h)
export const DEFAULT_ETA_MINUTES = 8; // espelha o fallback do front (Track.tsx) sem coords
export const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * Distância em km entre dois `GeoPoint` pela fórmula de haversine. Retorna
 * `null` quando qualquer coordenada está ausente/inválida — `lat`/`lng` são
 * opcionais e as colunas Json são tipadas frouxamente (`as any`), então
 * validamos contra `undefined`/`NaN` antes de calcular.
 */
export function haversineKm(a: GeoPoint, b: GeoPoint): number | null {
  const { lat: lat1, lng: lng1 } = a;
  const { lat: lat2, lng: lng2 } = b;
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return null;
  }
  const dLat = toRadians((lat2 as number) - (lat1 as number));
  const dLng = toRadians((lng2 as number) - (lng1 as number));
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1 as number)) *
      Math.cos(toRadians(lat2 as number)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/**
 * Estima o ETA (minutos inteiros) de origem→destino. Cai no default quando não
 * há coordenadas ou quando a distância degenera (0/NaN), garantindo um valor
 * não-nulo e positivo conforme o aceite da T-BE3.
 */
export function estimateEtaMinutes(
  origin: GeoPoint,
  destination: GeoPoint,
): number {
  const distanceKm = haversineKm(origin, destination);
  if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return DEFAULT_ETA_MINUTES;
  }
  const minutes = Math.round((distanceKm / AVERAGE_URBAN_SPEED_KMH) * 60);
  return minutes > 0 ? minutes : DEFAULT_ETA_MINUTES;
}
