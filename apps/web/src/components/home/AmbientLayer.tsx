import './AmbientLayer.css';

/**
 * AmbientLayer — net decorativo de fundo da Home (§6.0 / §10.7).
 *
 * Dois SVGs nos cantos (topo-esquerdo e base-direita) espalhados pelo fundo:
 * linhas pontilhadas conectando nós teal/laranja, evocando a topologia da
 * federação. Puramente decorativo ([SIM] visual): `aria-hidden`, sob o conteúdo,
 * sem interação e sem representar dados reais.
 *
 * Movimento: um "pulso de sinal" viaja pelas linhas (`stroke-dashoffset`), os nós
 * de marca disparam um "ping" de radar (anel que expande e some) e respiram de
 * leve — evocando corridas/pacotes roteando pela federação em tempo real. Sob
 * `prefers-reduced-motion: reduce` tudo congela e a camada volta ao net estático.
 */
export function AmbientLayer() {
  return (
    <div className="home-net" aria-hidden="true">
      <svg
        className="home-net__svg home-net__svg--tl"
        width="430"
        height="484"
        viewBox="0 0 320 360"
        fill="none"
      >
        <g stroke="#cfd6d2" strokeWidth="1.4" strokeDasharray="3 7">
          <path d="M40 300 Q120 150 230 60" />
          <path d="M40 300 Q200 260 280 200" />
          <path d="M230 60 Q270 130 280 200" />
        </g>
        {/* pulsos de sinal viajando pela rede */}
        <g fill="none" strokeWidth="2.8" strokeLinecap="round">
          <path
            className="home-net__pulse"
            pathLength={1}
            strokeDasharray="0.085 0.915"
            stroke="var(--urban-teal)"
            d="M40 300 Q120 150 230 60"
          />
          <path
            className="home-net__pulse home-net__pulse--2"
            pathLength={1}
            strokeDasharray="0.075 0.925"
            stroke="var(--bridge-orange)"
            d="M230 60 Q270 130 280 200"
          />
        </g>
        {/* pings de radar nos nós de marca */}
        <circle
          className="home-net__ping"
          cx="40"
          cy="300"
          r="5"
          stroke="var(--urban-teal)"
        />
        <circle
          className="home-net__ping home-net__ping--2"
          cx="230"
          cy="60"
          r="5"
          stroke="var(--bridge-orange)"
        />
        {/* nós */}
        <circle
          className="home-net__node"
          cx="40"
          cy="300"
          r="5.5"
          fill="var(--urban-teal)"
          opacity="0.75"
        />
        <circle
          className="home-net__node home-net__node--2"
          cx="230"
          cy="60"
          r="5.5"
          fill="var(--bridge-orange)"
          opacity="0.7"
        />
        <circle
          className="home-net__node home-net__node--3"
          cx="280"
          cy="200"
          r="4.5"
          fill="var(--urban-teal)"
          opacity="0.6"
        />
        <circle cx="120" cy="150" r="3.5" fill="#c4cbd1" />
      </svg>

      <svg
        className="home-net__svg home-net__svg--br"
        width="400"
        height="426"
        viewBox="0 0 300 320"
        fill="none"
      >
        <g stroke="#cfd6d2" strokeWidth="1.4" strokeDasharray="3 7">
          <path d="M60 40 Q180 120 260 90" />
          <path d="M60 40 Q90 220 200 280" />
          <path d="M260 90 Q280 200 200 280" />
        </g>
        {/* pulsos de sinal viajando pela rede */}
        <g fill="none" strokeWidth="2.8" strokeLinecap="round">
          <path
            className="home-net__pulse home-net__pulse--3"
            pathLength={1}
            strokeDasharray="0.085 0.915"
            stroke="var(--bridge-orange)"
            d="M60 40 Q90 220 200 280"
          />
          <path
            className="home-net__pulse home-net__pulse--2"
            pathLength={1}
            strokeDasharray="0.075 0.925"
            stroke="var(--urban-teal)"
            d="M60 40 Q180 120 260 90"
          />
        </g>
        {/* pings de radar nos nós de marca */}
        <circle
          className="home-net__ping home-net__ping--3"
          cx="60"
          cy="40"
          r="5"
          stroke="var(--bridge-orange)"
        />
        <circle
          className="home-net__ping"
          cx="200"
          cy="280"
          r="5"
          stroke="var(--bridge-orange)"
        />
        {/* nós */}
        <circle
          className="home-net__node home-net__node--2"
          cx="60"
          cy="40"
          r="5.5"
          fill="var(--bridge-orange)"
          opacity="0.7"
        />
        <circle
          className="home-net__node home-net__node--3"
          cx="260"
          cy="90"
          r="4.5"
          fill="var(--urban-teal)"
          opacity="0.65"
        />
        <circle
          className="home-net__node"
          cx="200"
          cy="280"
          r="5.5"
          fill="var(--bridge-orange)"
          opacity="0.6"
        />
      </svg>
    </div>
  );
}
