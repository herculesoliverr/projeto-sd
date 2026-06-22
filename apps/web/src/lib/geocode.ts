/**
 * Client Nominatim (OSM) — autocomplete de endereços + reverse geocode (T-PF-S6).
 *
 * Serviço público OSM **sem token** (decisão F9 / FRONTEND_SPEC §6.1). Sempre com
 * **fallback** silencioso: CORS/timeout/offline → devolve `[]`/`null` e a UI mantém
 * o comportamento atual (texto digitado vira rótulo, coordenada vira label).
 *
 * Etiqueta de uso (política do Nominatim): debounce + ≤1 req/s ficam por conta do
 * chamador (AddressField). O `User-Agent` não é setável via `fetch` no browser
 * (header proibido); o `Referer` é enviado automaticamente e identifica a origem.
 */

/** Sugestão de endereço pronta para a UI. */
export type GeoSuggestion = {
  /** Rótulo curto exibido em destaque (ex.: "Avenida Getúlio Vargas, Centro"). */
  label: string;
  /** Endereço completo do Nominatim (secundário, para desambiguar). */
  full: string;
  lat: number;
  lng: number;
};

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const TIMEOUT_MS = 4000;

/**
 * Centro da demo (Patos de Minas/MG — espelha `DEMO_CENTER` em RideMap.tsx, §16.8).
 * Mantido local para não acoplar a lib ao componente de mapa (e ao Leaflet).
 */
const DEMO_LAT = -18.5789;
const DEMO_LNG = -46.5181;
/** Margem (graus) do viewbox enviesado para a região da demo. */
const VIEW_MARGIN = 0.3;

/** viewbox do Nominatim = `lonMin,latMax,lonMax,latMin` (longitude primeiro). */
function demoViewbox(): string {
  return [
    DEMO_LNG - VIEW_MARGIN,
    DEMO_LAT + VIEW_MARGIN,
    DEMO_LNG + VIEW_MARGIN,
    DEMO_LAT - VIEW_MARGIN,
  ].join(',');
}

/** fetch com timeout próprio (AbortController) + sinal externo opcional. */
async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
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
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Nominatim ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

type NominatimAddress = {
  road?: string;
  pedestrian?: string;
  suburb?: string;
  neighbourhood?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
};

type NominatimItem = {
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: NominatimAddress;
};

/** Monta um rótulo curto "Logradouro, Bairro/Cidade" a partir do `address`. */
function shortLabel(item: NominatimItem): string {
  const a = item.address ?? {};
  const primary =
    item.name ||
    a.road ||
    a.pedestrian ||
    a.suburb ||
    a.neighbourhood ||
    a.city ||
    a.town ||
    a.village;
  const secondary =
    a.suburb ||
    a.neighbourhood ||
    a.city ||
    a.town ||
    a.village ||
    a.municipality;
  if (primary && secondary && primary !== secondary)
    return `${primary}, ${secondary}`;
  if (primary) return primary;
  // Fallback: as duas primeiras partes do display_name.
  return (item.display_name ?? '').split(',').slice(0, 2).join(',').trim();
}

function toSuggestion(item: NominatimItem): GeoSuggestion | null {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const full = item.display_name ?? '';
  return { label: shortLabel(item) || full, full, lat, lng };
}

/**
 * Autocomplete de endereço. Devolve até 5 sugestões na região da demo (viewbox
 * enviesado, mas não restrito). Query < 3 chars ou qualquer falha → `[]`.
 */
export async function searchAddress(
  query: string,
  signal?: AbortSignal,
): Promise<GeoSuggestion[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const params = new URLSearchParams({
    q,
    format: 'jsonv2',
    limit: '5',
    'accept-language': 'pt-BR',
    countrycodes: 'br',
    viewbox: demoViewbox(),
    bounded: '0',
    addressdetails: '1',
  });
  try {
    const data = await fetchJson(
      `${NOMINATIM}/search?${params.toString()}`,
      signal,
    );
    if (!Array.isArray(data)) return [];
    return data
      .map((item) => toSuggestion(item as NominatimItem))
      .filter((s): s is GeoSuggestion => s !== null);
  } catch {
    // CORS/timeout/offline → fallback silencioso (sem console vermelho).
    return [];
  }
}

/**
 * Reverse geocode: coordenada → nome de rua legível. Falha/timeout → `null`
 * (o chamador mantém o rótulo de coordenada como fallback).
 */
export async function reverseGeocode(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<string | null> {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    format: 'jsonv2',
    'accept-language': 'pt-BR',
    zoom: '18',
    addressdetails: '1',
  });
  try {
    const data = (await fetchJson(
      `${NOMINATIM}/reverse?${params.toString()}`,
      signal,
    )) as NominatimItem;
    const label = shortLabel(data);
    return (
      label ||
      (typeof data.display_name === 'string' ? data.display_name : null)
    );
  } catch {
    return null;
  }
}
