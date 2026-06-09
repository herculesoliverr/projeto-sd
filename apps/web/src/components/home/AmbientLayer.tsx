import { useEffect, useState } from 'react';
import './AmbientLayer.css';

/**
 * AmbientLayer — camada decorativa de fundo da Home (§6.0).
 *
 * "Pacotes de delegação" percorrendo arcos entre hubs de frota da federação,
 * usando CSS `offset-path` + `@keyframes` (ver AmbientLayer.css). Os pacotes
 * usam `--urban-teal` (§10.2). É puramente decorativa: `aria-hidden`, sem
 * interação, e não representa dados reais ([SIM] visual — §10.7).
 *
 * Acessibilidade/movimento (§10.4 / armadilha T-FE2): respeita
 * `prefers-reduced-motion`. Quando o usuário prefere menos movimento,
 * NÃO renderizamos pacotes animados — os arcos e hubs ficam estáticos.
 * O media query global em base.css é apenas um backstop.
 */

type Point = { x: number; y: number };

const VIEW_W = 1200;
const VIEW_H = 520;

/** Hub central da nossa frota + hubs parceiros ao redor. */
const CENTER: Point = { x: 600, y: 285 };
const PARTNERS: Point[] = [
  { x: 150, y: 120 },
  { x: 1055, y: 140 },
  { x: 215, y: 430 },
  { x: 1010, y: 410 },
  { x: 600, y: 70 },
];

/** Arco quadrático entre dois pontos, abaulado pela perpendicular ao segmento. */
function arcPath(a: Point, b: Point, bow = 0.22): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const cx = mx - dy * bow;
  const cy = my + dx * bow;
  return `M ${a.x} ${a.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${b.y}`;
}

type PacketSpec = {
  d: string;
  /** Duração do loop (s). */
  duration: number;
  /** Atraso inicial (s) — desencontra os pacotes. */
  delay: number;
  /** Sentido: false = center→parceiro (delegação de saída), true = volta. */
  reverse: boolean;
  /** Posição estática (%) quando o movimento está desligado. */
  staticAt: number;
};

const HUBS: Point[] = [CENTER, ...PARTNERS];

const PACKETS: PacketSpec[] = PARTNERS.flatMap((partner, i): PacketSpec[] => {
  const d = arcPath(CENTER, partner, i % 2 === 0 ? 0.22 : -0.2);
  return [
    { d, duration: 7 + i * 0.9, delay: i * 1.1, reverse: false, staticAt: 32 + i * 9 },
    { d, duration: 9 + i * 0.7, delay: 2 + i * 0.8, reverse: true, staticAt: 68 - i * 7 },
  ];
});

/** Lê e observa `prefers-reduced-motion` (SSR-safe). */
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

export function AmbientLayer() {
  const reducedMotion = usePrefersReducedMotion();

  return (
    <svg
      className="ambient"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      {/* Arcos entre os hubs */}
      {PARTNERS.map((partner, i) => (
        <path
          key={`arc-${i}`}
          className="ambient__arc"
          d={arcPath(CENTER, partner, i % 2 === 0 ? 0.22 : -0.2)}
        />
      ))}

      {/* Pacotes de delegação percorrendo os arcos */}
      {PACKETS.map((packet, i) => (
        <circle
          key={`pkt-${i}`}
          className={`ambient__packet${reducedMotion ? ' is-static' : ''}`}
          r={4.5}
          style={
            reducedMotion
              ? { offsetPath: `path('${packet.d}')`, offsetDistance: `${packet.staticAt}%` }
              : {
                  offsetPath: `path('${packet.d}')`,
                  animationDuration: `${packet.duration}s`,
                  animationDelay: `${packet.delay}s`,
                  animationDirection: packet.reverse ? 'reverse' : 'normal',
                }
          }
        />
      ))}

      {/* Hubs de frota (central + parceiros) */}
      {HUBS.map((hub, i) => (
        <g key={`hub-${i}`} className={`ambient__hub${i === 0 ? ' is-center' : ''}`}>
          <circle className="ambient__hub-ring" cx={hub.x} cy={hub.y} r={i === 0 ? 16 : 11} />
          <circle className="ambient__hub-dot" cx={hub.x} cy={hub.y} r={i === 0 ? 7 : 5} />
        </g>
      ))}
    </svg>
  );
}
