import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Car, Loader2, Send, Users } from 'lucide-react';
import { DriverAvailability, ServiceHealthStatus } from '@ridefleet/shared';
import type { GeoPoint } from '@ridefleet/shared';
import { RideMap, type DragRole, type LatLng } from '../components/map/RideMap';
import { AddressField } from '../components/request/AddressField';
import { Button, useToast } from '../components/ui';
import { useRide } from '../context/RideContext';
import { api } from '../api';
import './Request.css';

/** Rótulo legível a partir de coordenadas (fallback sem geocoding, §6.1). */
function coordLabel(point: LatLng): string {
  return `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
}

function hasCoords(point: GeoPoint | null): point is GeoPoint & { lat: number; lng: number } {
  return !!point && typeof point.lat === 'number' && typeof point.lng === 'number';
}

/** GeoPoint final enviado à API — garante um rótulo não-vazio. */
function toGeoPoint(point: GeoPoint & { lat: number; lng: number }): GeoPoint {
  const label = point.label.trim();
  return { label: label || coordLabel(point), lat: point.lat, lng: point.lng };
}

export function Request() {
  const navigate = useNavigate();
  const toast = useToast();
  const { health, drivers, setActiveRide, upsertRide, refreshFleetStatus } = useRide();

  const [origin, setOrigin] = useState<GeoPoint | null>(null);
  const [destination, setDestination] = useState<GeoPoint | null>(null);
  // Próximo papel a definir pelo clique no mapa (1º origem, 2º destino, §6.1).
  const [pickRole, setPickRole] = useState<DragRole>('origin');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Contador [REAL]: prioriza /health; cai para a frota AVAILABLE do contexto.
  const availableDrivers =
    health?.availableDrivers ??
    drivers.filter((driver) => driver.availability === DriverAvailability.AVAILABLE).length;

  // Pré-aviso de delegação [DEP/SIM] (§6.1).
  const willDelegate =
    availableDrivers === 0 || health?.status === ServiceHealthStatus.DEGRADED;

  function setterFor(role: DragRole) {
    return role === 'origin' ? setOrigin : setDestination;
  }

  /** Define lat/lng de um ponto preservando o rótulo já digitado, se houver. */
  function applyCoords(role: DragRole, point: LatLng) {
    setterFor(role)((prev) => {
      const label = prev?.label?.trim() ? prev.label : coordLabel(point);
      return { label, lat: point.lat, lng: point.lng };
    });
  }

  /** Atualiza apenas o rótulo de texto (digitação no AddressField). */
  function applyLabel(role: DragRole, text: string) {
    setterFor(role)((prev) => ({ label: text, lat: prev?.lat, lng: prev?.lng }));
  }

  function handlePick(point: LatLng) {
    applyCoords(pickRole, point);
    // Avança origem → destino só quando o destino ainda não tem pino.
    if (pickRole === 'origin' && !hasCoords(destination)) {
      setPickRole('destination');
    }
  }

  function handleDrag(role: DragRole, point: LatLng) {
    applyCoords(role, point);
  }

  function useMyLocation(role: DragRole) {
    if (!('geolocation' in navigator)) {
      toast.push('Geolocalização indisponível neste navegador.', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setterFor(role)({
          label: 'Minha localização',
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        if (role === 'origin' && !hasCoords(destination)) setPickRole('destination');
      },
      () => toast.push('Não foi possível obter sua localização.', 'warning'),
    );
  }

  function pickOnMap(role: DragRole) {
    setPickRole(role);
    toast.push(
      `Clique no mapa para definir ${role === 'origin' ? 'a origem' : 'o destino'}.`,
      'info',
    );
  }

  const canSubmit =
    name.trim().length > 0 && hasCoords(origin) && hasCoords(destination) && !submitting;

  async function handleSubmit() {
    if (!hasCoords(origin) || !hasCoords(destination) || !name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      // ARMADILHA (§6.1): SEMPRE criar o passageiro ANTES da corrida.
      const passenger = await api.createPassenger({
        name: name.trim(),
        phone: phone.trim() || undefined,
      });
      const ride = await api.requestRide({
        passengerId: passenger.id,
        origin: toGeoPoint(origin),
        destination: toGeoPoint(destination),
      });
      setActiveRide(ride);
      upsertRide(ride);
      void refreshFleetStatus();
      toast.push('Corrida solicitada! Acompanhe em tempo real.', 'success');
      navigate('/acompanhar');
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : 'Falha ao solicitar a corrida.';
      setError(message);
      toast.push('Não foi possível solicitar a corrida.', 'danger');
    } finally {
      setSubmitting(false);
    }
  }

  const nothingPicked = !hasCoords(origin) && !hasCoords(destination);

  return (
    <div className="request">
      <div className="request__map">
        <RideMap
          mode="request"
          origin={origin}
          destination={destination}
          onPick={handlePick}
          onDrag={handleDrag}
        />
      </div>

      <form
        className="request__panel"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <header className="request__head">
          <h2>Solicitar corrida</h2>
          <span className="request__drivers" title="Motoristas disponíveis na frota local">
            <Users size={14} aria-hidden="true" />
            <strong className="tnum">{availableDrivers}</strong> livres
          </span>
        </header>

        {willDelegate ? (
          <div className="request__warn" role="status">
            <AlertTriangle size={18} aria-hidden="true" />
            <span>
              Sem motoristas livres na frota local agora. Sua corrida pode ser delegada a um
              parceiro.
            </span>
          </div>
        ) : null}

        <AddressField
          label="Origem"
          marker="A"
          accent="var(--bridge-orange)"
          value={origin?.label ?? ''}
          hasPin={hasCoords(origin)}
          onChange={(text) => applyLabel('origin', text)}
          onUseMyLocation={() => useMyLocation('origin')}
          onPickOnMap={() => pickOnMap('origin')}
          placeholder="De onde você sai?"
        />

        <AddressField
          label="Destino"
          marker="B"
          accent="var(--graphite)"
          value={destination?.label ?? ''}
          hasPin={hasCoords(destination)}
          onChange={(text) => applyLabel('destination', text)}
          onUseMyLocation={() => useMyLocation('destination')}
          onPickOnMap={() => pickOnMap('destination')}
          placeholder="Para onde vamos?"
        />

        {nothingPicked ? (
          <p className="request__hint">
            Clique no mapa para marcar <strong>origem</strong> (1º clique) e{' '}
            <strong>destino</strong> (2º clique). Arraste os pinos A/B para ajustar.
          </p>
        ) : null}

        <div className="request__field">
          <label className="request__flabel" htmlFor="request-name">
            Passageiro <span aria-hidden="true">*</span>
          </label>
          <input
            id="request-name"
            className="request__text"
            type="text"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nome de quem vai embarcar"
            autoComplete="name"
          />
        </div>

        <div className="request__field">
          <label className="request__flabel" htmlFor="request-phone">
            Telefone <span className="request__optional">(opcional)</span>
          </label>
          <input
            id="request-phone"
            className="request__text"
            type="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="(00) 00000-0000"
            autoComplete="tel"
          />
        </div>

        {error ? (
          <p className="request__error" role="alert">
            {error}
          </p>
        ) : null}

        <Button type="submit" block disabled={!canSubmit}>
          {submitting ? (
            <>
              <Loader2 size={18} className="request__spin" aria-hidden="true" />
              Solicitando…
            </>
          ) : (
            <>
              <Send size={18} aria-hidden="true" />
              Solicitar corrida
            </>
          )}
        </Button>

        {!nothingPicked && !canSubmit && !submitting ? (
          <p className="request__need">
            <Car size={14} aria-hidden="true" />
            {!name.trim()
              ? 'Informe o nome do passageiro.'
              : 'Defina origem e destino no mapa para continuar.'}
          </p>
        ) : null}
      </form>
    </div>
  );
}
