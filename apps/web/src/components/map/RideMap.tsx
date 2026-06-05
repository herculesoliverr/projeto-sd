import { useEffect, useMemo, useRef } from 'react';
// ARMADILHA (§15.1): este import é OBRIGATÓRIO — sem o CSS do Leaflet o mapa
// renderiza quebrado (tiles desalinhados, controles sem estilo).
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import type { Marker as LeafletMarker } from 'leaflet';
import { MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { GeoPoint } from '@ridefleet/shared';
import { destinationIcon, driverIcon, originIcon } from './markers';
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
  mode: RideMapMode;
  /**
   * Clique no mapa (modo 'request'). A página chamadora decide se o ponto vira
   * origem (1º) ou destino (2º) — o mapa só reporta a coordenada (§6.1).
   */
  onPick?: (point: LatLng) => void;
  /** Arrasto de um pino A/B — devolve a nova coordenada (§6.1). */
  onDrag?: (role: DragRole, point: LatLng) => void;
  /** Centro inicial. Default: cidade da demo (Patos de Minas/MG, §16.8). */
  center?: LatLng;
  zoom?: number;
  className?: string;
};

/** Centro/zoom iniciais da demo — Patos de Minas/MG (§16.8). */
export const DEMO_CENTER: LatLng = { lat: -18.5789, lng: -46.5181 };
export const DEMO_ZOOM = 14;

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '© OpenStreetMap contributors';

function hasCoords(point?: GeoPoint | null): point is GeoPoint & { lat: number; lng: number } {
  return !!point && typeof point.lat === 'number' && typeof point.lng === 'number';
}

/** Captura cliques no mapa e reporta a coordenada (modo 'request'). */
function ClickToPick({ onPick }: { onPick?: (point: LatLng) => void }) {
  useMapEvents({
    click(event) {
      onPick?.({ lat: event.latlng.lat, lng: event.latlng.lng });
    },
  });
  return null;
}

type DraggableMarkerProps = {
  position: LatLng;
  role: DragRole;
  icon: L.DivIcon;
  draggable: boolean;
  onDrag?: (role: DragRole, point: LatLng) => void;
};

function DraggableMarker({ position, role, icon, draggable, onDrag }: DraggableMarkerProps) {
  const ref = useRef<LeafletMarker>(null);
  const handlers = useMemo(
    () => ({
      dragend() {
        const marker = ref.current;
        if (!marker) return;
        const next = marker.getLatLng();
        onDrag?.(role, { lat: next.lat, lng: next.lng });
      },
    }),
    [role, onDrag],
  );

  return (
    <Marker
      ref={ref}
      position={[position.lat, position.lng]}
      icon={icon}
      draggable={draggable}
      eventHandlers={handlers}
    />
  );
}

/**
 * Reenquadra o mapa quando os pontos relevantes mudam: 1 ponto → recentra;
 * 2+ → `fitBounds`. Depende de uma assinatura estável das coordenadas para
 * não disparar a cada render.
 */
function AutoFit({ points }: { points: LatLng[] }) {
  const map = useMap();
  const signature = points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');

  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], Math.max(map.getZoom(), DEMO_ZOOM), {
        animate: true,
      });
      return;
    }
    const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [64, 64], maxZoom: 16, animate: true });
    // `signature` cobre a identidade dos pontos; `map` é estável.
  }, [signature, map]);

  return null;
}

/**
 * Mapa interativo real (Leaflet + OpenStreetMap, decisão F1) reutilizado por
 * Solicitar (§6.1, mode='request') e Acompanhar (§6.2, mode='track').
 * Sem token/billing — tiles públicos do OSM.
 */
export function RideMap({
  origin,
  destination,
  driver,
  mode,
  onPick,
  onDrag,
  center = DEMO_CENTER,
  zoom = DEMO_ZOOM,
  className,
}: RideMapProps) {
  const originLL = hasCoords(origin) ? { lat: origin.lat, lng: origin.lng } : null;
  const destinationLL = hasCoords(destination) ? { lat: destination.lat, lng: destination.lng } : null;
  const driverLL = hasCoords(driver) ? { lat: driver.lat, lng: driver.lng } : null;

  // Pontos que guiam o reenquadramento automático.
  const fitPoints = useMemo(() => {
    const points: LatLng[] = [];
    if (originLL) points.push(originLL);
    if (destinationLL) points.push(destinationLL);
    if (mode === 'track' && driverLL) points.push(driverLL);
    return points;
  }, [
    originLL?.lat,
    originLL?.lng,
    destinationLL?.lat,
    destinationLL?.lng,
    driverLL?.lat,
    driverLL?.lng,
    mode,
  ]);

  const routeLine: [number, number][] | null =
    originLL && destinationLL
      ? [
          [originLL.lat, originLL.lng],
          [destinationLL.lat, destinationLL.lng],
        ]
      : null;

  return (
    <div className={['ridemap', className].filter(Boolean).join(' ')}>
      <MapContainer
        center={[center.lat, center.lng]}
        zoom={zoom}
        scrollWheelZoom
        className="ridemap__canvas"
      >
        <TileLayer url={OSM_TILE_URL} attribution={OSM_ATTRIBUTION} />

        {mode === 'request' && <ClickToPick onPick={onPick} />}
        <AutoFit points={fitPoints} />

        {originLL && (
          <DraggableMarker
            position={originLL}
            role="origin"
            icon={originIcon}
            draggable={mode === 'request'}
            onDrag={onDrag}
          />
        )}
        {destinationLL && (
          <DraggableMarker
            position={destinationLL}
            role="destination"
            icon={destinationIcon}
            draggable={mode === 'request'}
            onDrag={onDrag}
          />
        )}

        {/* Linha de rota origem → destino (§6.2). No modo track recebe o pulso. */}
        {routeLine && (
          <Polyline
            positions={routeLine}
            // Leaflet aplica `color` como atributo SVG `stroke` (não resolve CSS
            // var), então usamos o hex da marca direto (§10, laranja #F04E23).
            pathOptions={{
              color: '#f04e23',
              weight: 4,
              opacity: 0.9,
              className:
                mode === 'track' ? 'ridemap__route ridemap__route--pulse' : 'ridemap__route',
            }}
          />
        )}

        {/* Motorista — só no modo track. [SIM]: posição interpolada, não é GPS. */}
        {mode === 'track' && driverLL && (
          <Marker position={[driverLL.lat, driverLL.lng]} icon={driverIcon} />
        )}
      </MapContainer>
    </div>
  );
}
