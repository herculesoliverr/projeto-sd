import L from 'leaflet';

/**
 * Ícones customizados do RideMap (T-FE1 / §6.1 / §6.2).
 *
 * ARMADILHA conhecida (§15.1): os ícones default do Leaflet quebram sob Vite
 * porque os caminhos de asset (marker-icon.png/marker-shadow.png) não resolvem
 * no bundle. A solução adotada aqui é usar `L.divIcon` 100% em HTML/CSS — sem
 * nenhum asset de imagem — o que ainda casa melhor com a marca RideBridge
 * (laranja #F04E23, §10) do que corrigir `L.Icon.Default`.
 */

export type MarkerRole = 'origin' | 'destination' | 'driver';

/** Pino "gota" estilizado com uma letra (A = origem, B = destino). */
function pinIcon(role: 'origin' | 'destination', label: string): L.DivIcon {
  return L.divIcon({
    className: 'ridemap-divicon',
    html: `<div class="ridemap-pin ridemap-pin--${role}"><span class="ridemap-pin__label">${label}</span></div>`,
    // tamanho da "gota" e âncora na ponta inferior do pino
    iconSize: [30, 40],
    iconAnchor: [15, 38],
  });
}

export const originIcon = pinIcon('origin', 'A');
export const destinationIcon = pinIcon('destination', 'B');

/**
 * Marcador do motorista: disco com seta de navegação (lucide "navigation"
 * inline — não-CDN) e um anel de pulso animado.
 *
 * [SIM] — a POSIÇÃO/movimento do motorista é SIMULADA no front (interpolação
 * em T-FE4). O backend não emite GPS contínuo; nada aqui reflete localização
 * real. Ver §6.2 e decisão F1.
 */
export const driverIcon: L.DivIcon = L.divIcon({
  className: 'ridemap-divicon',
  html: `
    <div class="ridemap-driver" aria-label="Motorista (posição simulada)">
      <span class="ridemap-driver__pulse"></span>
      <span class="ridemap-driver__dot">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none"
             stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="3 11 22 2 13 21 11 13 3 11"></polygon>
        </svg>
      </span>
    </div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
});
