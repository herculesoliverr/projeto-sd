/**
 * Marcadores do RideMap como componentes React (T-MB2 / F8).
 *
 * Portados dos antigos `L.divIcon` (markers.ts, Leaflet): retornam **o mesmo
 * HTML/CSS** já estilizado (`.ridemap-pin*` / `.ridemap-driver*`), sem nenhum
 * asset de imagem. O `<Marker>` do react-map-gl posiciona o elemento por
 * `transform` CSS e usa a prop `anchor` no lugar do antigo `iconAnchor` do
 * Leaflet — a conversão de coordenadas vive no `RideMap` (regra de ouro §5.1).
 *
 * [SIM] — a POSIÇÃO/movimento do motorista continua SIMULADA no front
 * (interpolação em `Track.tsx`); nada aqui reflete GPS real. Ver §6.2 / F8.
 */

/** Pino "gota" estilizado com uma letra (A = origem, B = destino). */
export function OriginPin() {
  return (
    <div className="ridemap-pin ridemap-pin--origin">
      <span className="ridemap-pin__label">A</span>
    </div>
  );
}

export function DestinationPin() {
  return (
    <div className="ridemap-pin ridemap-pin--destination">
      <span className="ridemap-pin__label">B</span>
    </div>
  );
}

/**
 * Pino do ponto F (T-PF-T11) — drop-off `[SIM]` da OUTRA corrida que o motorista
 * finaliza antes de me buscar. Visual neutro/esmaecido (cinza) e menor que A/B,
 * para não competir com a origem/destino reais do passageiro.
 */
export function DropoffPin() {
  return (
    <div className="ridemap-pin ridemap-pin--dropoff">
      <span className="ridemap-pin__label">F</span>
    </div>
  );
}

/** Seta de navegação (lucide "navigation" inline, não-CDN) — disco do motorista. */
function NavigationArrow() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="#fff"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="3 11 22 2 13 21 11 13 3 11" />
    </svg>
  );
}

/** "Check" da chegada (COMPLETED) — disco verde do motorista no destino. */
function ArrivedCheck() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="#fff"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

/**
 * Marcador do motorista: disco com seta de navegação e um anel de pulso animado
 * (CSS — funciona porque o `<Marker>` monta o HTML no DOM normalmente). A variante
 * `arrived` (COMPLETED, §4) troca o pulso em loop por UM anel verde de confirmação
 * que expande e some; sob `prefers-reduced-motion` ambos ficam estáticos.
 */
export function DriverMarker({ arrived = false }: { arrived?: boolean }) {
  if (arrived) {
    return (
      <div
        className="ridemap-driver ridemap-driver--arrived"
        aria-label="Motorista no destino (posição simulada)"
      >
        <span className="ridemap-driver__arrive" />
        <span className="ridemap-driver__dot">
          <ArrivedCheck />
        </span>
      </div>
    );
  }
  return (
    <div className="ridemap-driver" aria-label="Motorista (posição simulada)">
      <span className="ridemap-driver__pulse" />
      <span className="ridemap-driver__dot">
        <NavigationArrow />
      </span>
    </div>
  );
}
