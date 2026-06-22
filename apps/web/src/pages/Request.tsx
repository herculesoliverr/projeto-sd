import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpDown,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Route,
  Send,
  Users,
} from 'lucide-react';
import { DriverAvailability, ServiceHealthStatus } from '@ridefleet/shared';
import type { GeoPoint } from '@ridefleet/shared';
import { RideMap, type DragRole, type LatLng } from '../components/map/RideMap';
import { AddressField } from '../components/request/AddressField';
import { Button, useToast } from '../components/ui';
import { useRide } from '../context/RideContext';
import { api } from '../api';
import { reverseGeocode } from '../lib/geocode';
import { estimateDurationMin, fetchRoute, haversineKm } from '../lib/osrm';
import { formatDistance, formatDuration } from '../lib/format';
import './Request.css';

/** Rótulo legível a partir de coordenadas (fallback sem geocoding, §6.1). */
function coordLabel(point: LatLng): string {
  return `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
}

/**
 * Máscara de telefone BR progressiva: preenche `()` e `-` enquanto digita.
 * Fixo (10 dígitos) → (00) 0000-0000; celular (11) → (00) 00000-0000.
 */
function formatPhone(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10)
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function hasCoords(
  point: GeoPoint | null,
): point is GeoPoint & { lat: number; lng: number } {
  return (
    !!point && typeof point.lat === 'number' && typeof point.lng === 'number'
  );
}

/** GeoPoint final enviado à API — garante um rótulo não-vazio. */
function toGeoPoint(point: GeoPoint & { lat: number; lng: number }): GeoPoint {
  const label = point.label.trim();
  return { label: label || coordLabel(point), lat: point.lat, lng: point.lng };
}

export function Request() {
  const navigate = useNavigate();
  const toast = useToast();
  const { health, drivers, setActiveRide, upsertRide, refreshFleetStatus } =
    useRide();

  const [origin, setOrigin] = useState<GeoPoint | null>(null);
  const [destination, setDestination] = useState<GeoPoint | null>(null);
  // Próximo papel a definir pelo clique no mapa (1º origem, 2º destino, §6.1).
  const [pickRole, setPickRole] = useState<DragRole>('origin');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Rota real sobre as ruas (T-PF-S7): geometria + distância + duração do OSRM.
  // `estimated` = caiu no fallback (linha reta + ETA por haversine).
  type RouteInfo = {
    coordinates: [number, number][];
    distanceKm: number;
    durationMin: number;
    estimated: boolean;
  };
  const [route, setRoute] = useState<RouteInfo | null>(null);

  // Expandir o mapa (T-PF-S5): em vez do fullscreen do navegador (que tomaria a
  // tela do SO), o /solicitar quebra a coluna central e ocupa toda a largura
  // ABAIXO do header (que continua visível) — via classe `.is-expanded`
  // (position:fixed da altura do header pra baixo). `panelCollapsed` esconde o
  // painel deixando só o mapa. Estado local, não persiste.
  const [expanded, setExpanded] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);

  // Esc recolhe o mapa expandido.
  useEffect(() => {
    if (!expanded) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setExpanded(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  // Sequência por papel para descartar respostas de reverse geocode obsoletas
  // (arrasto em rajada / chamadas concorrentes) — só a última vence (T-PF-S6).
  const reverseSeq = useRef<{ origin: number; destination: number }>({
    origin: 0,
    destination: 0,
  });

  // Localização inicial (T-PF-S6): se o usuário permitir `navigator.geolocation`,
  // pré-preenche a ORIGEM com a posição atual + reverse geocode; o mapa recentra
  // nela (via AutoFit, já que origin vira um fitPoint). Negativa/erro/sem suporte
  // → mantém DEMO_CENTER silenciosamente (sem toast, sem console vermelho).
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        setOrigin((prev) =>
          prev
            ? prev
            : { label: coordLabel(point), lat: point.lat, lng: point.lng },
        );
        setPickRole((role) => (role === 'origin' ? 'destination' : role));
        const seq = (reverseSeq.current.origin += 1);
        void reverseGeocode(point.lat, point.lng).then((name) => {
          if (!name || reverseSeq.current.origin !== seq) return;
          setOrigin((prev) =>
            prev && prev.lat === point.lat && prev.lng === point.lng
              ? { label: name, lat: point.lat, lng: point.lng }
              : prev,
          );
        });
      },
      () => {
        /* permissão negada / indisponível → DEMO_CENTER silencioso */
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
    // Mount-only: pré-preenchimento de boas-vindas (não reage a mudanças de estado).
  }, []);

  // Contador [REAL]: prioriza /health; cai para a frota AVAILABLE do contexto.
  const availableDrivers =
    health?.availableDrivers ??
    drivers.filter(
      (driver) => driver.availability === DriverAvailability.AVAILABLE,
    ).length;

  // Pré-aviso de delegação [DEP/SIM] (§6.1).
  const willDelegate =
    availableDrivers === 0 || health?.status === ServiceHealthStatus.DEGRADED;

  // Busca a rota viária sempre que origem E destino têm pino (T-PF-S7).
  // Debounce 450ms (arrasto em rajada) + AbortController. Falha/timeout/offline
  // → fallback linha reta + ETA por haversine (marcado como estimativa).
  const originLat = origin?.lat;
  const originLng = origin?.lng;
  const destLat = destination?.lat;
  const destLng = destination?.lng;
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
    const timer = setTimeout(() => {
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
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [originLat, originLng, destLat, destLng]);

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
    setterFor(role)((prev) => ({
      label: text,
      lat: prev?.lat,
      lng: prev?.lng,
    }));
  }

  /**
   * Aplica uma coordenada vinda do mapa (clique/arrasto/geolocalização) e busca
   * o **nome da rua** via reverse geocode (T-PF-S6), substituindo o rótulo de
   * coordenada provisório. Respostas obsoletas são descartadas via `reverseSeq`.
   */
  function applyPointFromMap(role: DragRole, point: LatLng) {
    applyCoords(role, point);
    const seq = (reverseSeq.current[role] += 1);
    void reverseGeocode(point.lat, point.lng).then((name) => {
      if (!name || reverseSeq.current[role] !== seq) return;
      setterFor(role)({ label: name, lat: point.lat, lng: point.lng });
    });
  }

  /** Escolha de uma sugestão do Nominatim (T-PF-S6): já vem com label + lat/lng. */
  function selectSuggestion(
    role: DragRole,
    point: { label: string; lat: number; lng: number },
  ) {
    // Invalida qualquer reverse em voo: a sugestão já traz o rótulo definitivo.
    reverseSeq.current[role] += 1;
    setterFor(role)({ label: point.label, lat: point.lat, lng: point.lng });
    if (role === 'origin' && !hasCoords(destination))
      setPickRole('destination');
  }

  function handlePick(point: LatLng) {
    applyPointFromMap(pickRole, point);
    // Avança origem → destino só quando o destino ainda não tem pino.
    if (pickRole === 'origin' && !hasCoords(destination)) {
      setPickRole('destination');
    }
  }

  function handleDrag(role: DragRole, point: LatLng) {
    applyPointFromMap(role, point);
  }

  function useMyLocation(role: DragRole) {
    if (!('geolocation' in navigator)) {
      toast.push('Geolocalização indisponível neste navegador.', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        applyPointFromMap(role, {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        if (role === 'origin' && !hasCoords(destination))
          setPickRole('destination');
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

  const phoneDigits = phone.replace(/\D/g, '');
  const phoneValid = phoneDigits.length === 0 || phoneDigits.length >= 10;
  const canSubmit =
    name.trim().length > 0 &&
    hasCoords(origin) &&
    hasCoords(destination) &&
    phoneValid &&
    !submitting;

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
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Falha ao solicitar a corrida.';
      setError(message);
      toast.push('Não foi possível solicitar a corrida.', 'danger');
    } finally {
      setSubmitting(false);
    }
  }

  const nothingPicked = !hasCoords(origin) && !hasCoords(destination);

  // Stepper (T-PF-S1): indicador visual de progresso, NÃO um wizard — todos os
  // campos seguem editáveis. Rota concluída = A e B com pino; Passageiro = nome
  // preenchido; Confirmar habilitado = canSubmit.
  const routeDone = hasCoords(origin) && hasCoords(destination);
  const passengerDone = name.trim().length > 0;
  type StepState = 'todo' | 'active' | 'done';
  const steps: { label: string; state: StepState }[] = [
    { label: 'Rota', state: routeDone ? 'done' : 'active' },
    {
      label: 'Passageiro',
      state: passengerDone ? 'done' : routeDone ? 'active' : 'todo',
    },
    { label: 'Confirmar', state: canSubmit ? 'active' : 'todo' },
  ];

  // Card de disponibilidade (T-PF-S3): status operacional via health.status,
  // contagem [REAL] de motoristas livres e pipeline informativo de federação.
  const statusKind =
    health?.status === ServiceHealthStatus.DOWN
      ? 'down'
      : health?.status === ServiceHealthStatus.DEGRADED
        ? 'degraded'
        : 'ok';
  const statusLabel =
    statusKind === 'down'
      ? 'Indisponível'
      : statusKind === 'degraded'
        ? 'Degradado'
        : 'Operacional';

  return (
    <div
      className={['request', expanded ? 'is-expanded' : '']
        .filter(Boolean)
        .join(' ')}
      data-expanded={expanded}
    >
      <div className="request__map">
        <RideMap
          mode="request"
          origin={origin}
          destination={destination}
          pickRole={pickRole}
          showFleetCard
          resizeSignal={expanded}
          routePath={route?.coordinates ?? null}
          routeEstimated={route?.estimated ?? false}
          onPick={handlePick}
          onDrag={handleDrag}
        />
      </div>

      {/* Expandir/recolher o mapa (T-PF-S5) — canto superior direito. */}
      <button
        type="button"
        className="request__fsbtn"
        onClick={() => setExpanded((value) => !value)}
        aria-pressed={expanded}
        aria-label={expanded ? 'Recolher o mapa' : 'Expandir o mapa'}
        title={expanded ? 'Recolher o mapa' : 'Expandir o mapa'}
      >
        {expanded ? (
          <Minimize2 size={18} aria-hidden="true" />
        ) : (
          <Maximize2 size={18} aria-hidden="true" />
        )}
      </button>

      {/* Painel colapsado → botão flutuante para reabrir (T-PF-S5). */}
      {panelCollapsed ? (
        <button
          type="button"
          className="request__reopen"
          onClick={() => setPanelCollapsed(false)}
          aria-label="Abrir o painel de solicitação"
        >
          <PanelLeft size={16} aria-hidden="true" />
          Solicitar
        </button>
      ) : (
        <form
          className="request__panel"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmit();
          }}
        >
          <header className="request__head">
            <div className="request__head-row">
              <h2 className="request__title">Para onde vamos?</h2>
              <button
                type="button"
                className="request__collapse"
                onClick={() => setPanelCollapsed(true)}
                aria-label="Recolher o painel"
                title="Recolher o painel"
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
            </div>
            <p className="request__sub">
              Defina sua rota. Se a frota local lotar, buscamos uma frota
              parceira automaticamente.
            </p>
          </header>

          {/* Stepper visual (T-PF-S1): indicador de progresso, não navegação.
            Namespace próprio (.rstep) — .stepper já pertence ao /acompanhar. */}
          <ol className="rstep" aria-label="Progresso da solicitação">
            {steps.map((step, index) => (
              <li
                key={step.label}
                className="rstep__item"
                data-state={step.state}
              >
                <span className="rstep__badge" aria-hidden="true">
                  {step.state === 'done' ? <Check size={12} /> : index + 1}
                </span>
                <span className="rstep__label">{step.label}</span>
                {index < steps.length - 1 ? (
                  <ChevronRight
                    className="rstep__sep"
                    size={14}
                    aria-hidden="true"
                  />
                ) : null}
              </li>
            ))}
          </ol>

          {/* Card de disponibilidade + pipeline de federação (T-PF-S3). */}
          <section
            className="avail"
            data-status={statusKind}
            aria-label="Disponibilidade da frota"
          >
            <div className="avail__row">
              <span className="avail__status">
                <span className="avail__dot" aria-hidden="true" />
                <strong>{statusLabel}</strong>
              </span>
              <span
                className="avail__count"
                title="Motoristas disponíveis na frota local"
              >
                <Users size={14} aria-hidden="true" />
                <strong className="tnum">{availableDrivers}</strong> motoristas
                livres
              </span>
            </div>

            <p
              className="avail__forecast"
              data-delegate={willDelegate}
              role="status"
            >
              {willDelegate ? (
                <>
                  <AlertTriangle size={15} aria-hidden="true" />
                  Pode ser delegado a um parceiro
                </>
              ) : (
                <>
                  <Check size={15} aria-hidden="true" />
                  Atendimento local provável
                </>
              )}
            </p>

            <div
              className="avail__pipe"
              role="img"
              aria-label="Roteamento previsto: local, depois Core, depois parceira"
            >
              <span className="avail__seg" data-active={!willDelegate}>
                Local
              </span>
              <ChevronRight size={13} className="avail__arrow" />
              <span className="avail__seg" data-active={willDelegate}>
                Core
              </span>
              <ChevronRight size={13} className="avail__arrow" />
              <span className="avail__seg" data-active={willDelegate}>
                Parceira
              </span>
            </div>
          </section>

          <div className="request__section">
            <p className="request__section-title">Rota</p>

            <div className="request__route-fields">
              <AddressField
                label="Origem"
                marker="A"
                accent="var(--bridge-orange)"
                value={origin?.label ?? ''}
                hasPin={hasCoords(origin)}
                onChange={(text) => applyLabel('origin', text)}
                onSelectSuggestion={(point) =>
                  selectSuggestion('origin', point)
                }
                onUseMyLocation={() => useMyLocation('origin')}
                onPickOnMap={() => pickOnMap('origin')}
                placeholder="Digite ou clique no mapa"
              />

              {/* Inverter origem ↔ destino: botão circular ancorado à direita,
                centrado no vão entre os dois campos (padrão Maps/Uber) — claro
                e acionável, em vez de solto no meio do card. */}
              <button
                type="button"
                className="request__swap"
                onClick={() => {
                  const o = origin;
                  setOrigin(destination);
                  setDestination(o);
                }}
                aria-label="Inverter origem e destino"
              >
                <ArrowUpDown size={16} aria-hidden="true" />
              </button>

              <AddressField
                label="Destino"
                marker="B"
                accent="var(--graphite)"
                value={destination?.label ?? ''}
                hasPin={hasCoords(destination)}
                onChange={(text) => applyLabel('destination', text)}
                onSelectSuggestion={(point) =>
                  selectSuggestion('destination', point)
                }
                onUseMyLocation={() => useMyLocation('destination')}
                onPickOnMap={() => pickOnMap('destination')}
                placeholder="Endereço de destino"
              />
            </div>

            {/* Distância + ETA da rota real (T-PF-S7). "~ rota estimada" quando
              caiu no fallback reto (OSRM indisponível). */}
            {route ? (
              <p
                className="request__route"
                data-estimated={route.estimated}
                role="status"
              >
                <Route size={15} aria-hidden="true" />
                <span>
                  <strong className="tnum">
                    {formatDistance(route.distanceKm)}
                  </strong>
                  {' · '}
                  <span className="tnum">
                    {formatDuration(route.durationMin)}
                  </span>
                  {route.estimated ? (
                    <span className="request__route-est">
                      {' '}
                      · ~ rota estimada
                    </span>
                  ) : null}
                </span>
              </p>
            ) : null}

            {/* Estimativa de preço (C-BE-08): bandeirada R$5 + R$2,50/km, calculada
              client-side pela mesma fórmula do backend (haversine via rota já obtida). */}
            {route ? (
              <p className="request__price-estimate" role="status">
                <strong className="tnum">
                  ~R${' '}
                  {(5.0 + 2.5 * route.distanceKm).toFixed(2).replace('.', ',')}
                </strong>
                <span className="request__price-label">
                  {' '}
                  estimativa de preço
                </span>
              </p>
            ) : null}

            {/* Card cinza explicativo (único lugar que informa a seleção pelo mapa).
              As ações "Usar minha localização" / "Definir no mapa" seguem no
              dropdown de cada campo (a11y por teclado). */}
            <p className="request__maphint">
              <Info size={15} aria-hidden="true" />
              <span>
                Clique no mapa para marcar a <strong>origem</strong> (1º clique)
                e o <strong>destino</strong> (2º clique). Arraste os pinos A/B
                para ajustar.
              </span>
            </p>
          </div>

          <div className="request__section">
            <p className="request__section-title">Passageiro</p>

            <div className="request__field">
              <label className="request__flabel" htmlFor="request-name">
                Nome <span aria-hidden="true">*</span>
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
                inputMode="numeric"
                maxLength={15}
                value={phone}
                onChange={(event) => setPhone(formatPhone(event.target.value))}
                placeholder="(00) 00000-0000"
                autoComplete="tel"
              />
            </div>
          </div>

          {error ? (
            <p className="request__error" role="alert">
              {error}
            </p>
          ) : null}

          <Button type="submit" block disabled={!canSubmit}>
            {submitting ? (
              <>
                <Loader2
                  size={18}
                  className="request__spin"
                  aria-hidden="true"
                />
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
                : !hasCoords(origin) || !hasCoords(destination)
                  ? 'Defina origem e destino no mapa para continuar.'
                  : 'Telefone incompleto.'}
            </p>
          ) : null}
        </form>
      )}
    </div>
  );
}
