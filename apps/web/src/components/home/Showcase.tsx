import { useNavigate } from 'react-router-dom';
import {
  CarFront,
  Check,
  CheckCheck,
  ExternalLink,
  Flag,
  MoveRight,
  Radio,
  Star,
  Users,
} from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import type { Ride } from '@ridefleet/shared';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';
import { useRide } from '../../context/RideContext';
import { delegationInfo, isTerminal, rideStatusLabels } from '../../lib/labels';
import { Button } from '../ui';
import { BridgeMark } from '../BridgeMark';

/**
 * Showcase — cartão-vitrine da Home (§6.0). O lado esquerdo (mapa + faixa de
 * fluxo) é um diagrama conceitual da federação (Local→Core→Parceira). O lado
 * direito é o painel de status: quando há uma corrida ATIVA, mostra dados REAIS
 * dela (motorista, relógio de Lamport e log causal de `/api/rides/:id/events`);
 * sem corrida ativa, mostra um EXEMPLO claramente rotulado ([SIM] — §10.7).
 */

// O viewBox (480×300) é esticado para preencher o frame (preserveAspectRatio
// none), então coordenadas do viewBox mapeiam linearmente para % — mantendo os
// marcadores HTML grudados nas pontas da rota.
const SCW = 480;
const SCH = 300;
const pct = (x: number, y: number): { left: string; top: string } => ({
  left: `${(x / SCW) * 100}%`,
  top: `${(y / SCH) * 100}%`,
});
// Rota concentrada no terço superior do viewBox: o rodapé fica livre para o
// degradê do mapa, onde as boxes de fluxo entram (sem sobrepor os marcadores).
const PICKUP: [number, number] = [90, 196];
const CORE: [number, number] = [240, 120];
const DEST: [number, number] = [395, 52];

function ShowcaseMap() {
  return (
    <div className="sc-mapframe">
      <svg
        viewBox={`0 0 ${SCW} ${SCH}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {/* terreno base */}
        <rect x="-20" y="-20" width="520" height="340" fill="#e9e7e1" />
        {/* landmarks: parque (esq.) + rio suave (cruza, "atravessado" pelas pontes) */}
        <path
          d="M -10 116 q 44 -20 92 2 q 30 42 -4 82 q -56 24 -90 -8 Z"
          fill="#d9e6d0"
        />
        <path
          d="M 352 -20 C 322 58 404 104 366 176 C 344 228 416 248 470 246"
          fill="none"
          stroke="#d2e3e1"
          strokeWidth="24"
          strokeLinecap="round"
        />
        {/* blocos — leve variação tonal p/ textura de quarteirões */}
        <g fill="#e2dfd7">
          <rect x="150" y="156" width="60" height="46" rx="9" />
          <rect x="40" y="38" width="56" height="40" rx="9" />
          <rect x="252" y="198" width="58" height="40" rx="9" />
        </g>
        {/* avenidas (largas, claras = asfalto) — espaçamento irregular + 1 diagonal */}
        <g stroke="#f4f2ed" strokeWidth="11" strokeLinecap="round" fill="none">
          <path d="M -20 58 H 500" />
          <path d="M -20 150 H 500" />
          <path d="M -20 238 H 500" />
          <path d="M 95 -20 V 320" />
          <path d="M 235 -20 V 320" />
          <path d="M 375 -20 V 320" />
          <path d="M -30 -16 L 520 300" />
        </g>
        {/* ruas (finas) */}
        <g stroke="#efece6" strokeWidth="5" strokeLinecap="round" fill="none">
          <path d="M -20 104 H 500" />
          <path d="M -20 194 H 500" />
          <path d="M 160 -20 V 320" />
          <path d="M 305 -20 V 320" />
          <path d="M 440 -20 V 320" />
        </g>
        {/* perna 1 — teal sólido (local → core) */}
        <path
          d={`M ${PICKUP[0]} ${PICKUP[1]} C 150 183 170 138 ${CORE[0]} ${CORE[1]}`}
          fill="none"
          stroke="var(--urban-teal)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        {/* perna 2 — laranja pontilhado (core → destino, delegada) */}
        <path
          d={`M ${CORE[0]} ${CORE[1]} C 305 104 335 70 ${DEST[0]} ${DEST[1]}`}
          fill="none"
          stroke="var(--bridge-orange)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray="1.5 9"
        />
        {/* Pacote luminoso (§2 momento-assinatura): viaja Local→Core (teal), o Core
            dá um ping laranja e o pacote segue Core→Parceira — loop ~5,6s. Tudo
            decorativo (aria-hidden no svg); some sob prefers-reduced-motion. */}
        <path
          className="sc-pkt sc-pkt--1"
          d={`M ${PICKUP[0]} ${PICKUP[1]} C 150 183 170 138 ${CORE[0]} ${CORE[1]}`}
          pathLength={1}
          fill="none"
          stroke="var(--urban-teal)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          className="sc-pkt sc-pkt--2"
          d={`M ${CORE[0]} ${CORE[1]} C 305 104 335 70 ${DEST[0]} ${DEST[1]}`}
          pathLength={1}
          fill="none"
          stroke="var(--bridge-orange)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <circle
          className="sc-core-ping"
          cx={CORE[0]}
          cy={CORE[1]}
          r="11"
          fill="none"
          stroke="var(--bridge-orange)"
          strokeWidth="2"
        />
      </svg>

      {/* embarque */}
      <div className="sc-dot sc-dot--pickup" style={pct(...PICKUP)} />
      <div className="sc-lab" style={pct(PICKUP[0] + 14, PICKUP[1] + 8)}>
        Ponto de
        <br />
        embarque
      </div>

      {/* core — nó-ponte (hub de roteamento); o nome aparece só na faixa de fluxo abaixo */}
      <div className="sc-core" style={pct(...CORE)}>
        <BridgeMark size={15} />
      </div>

      {/* destino */}
      <div className="sc-dest" style={pct(...DEST)}>
        <CarFront size={15} aria-hidden="true" />
      </div>
      <div
        className="sc-chip"
        style={{
          ...pct(DEST[0] - 96, DEST[1] - 2),
          transform: 'translateY(-50%)',
        }}
      >
        <Flag size={13} aria-hidden="true" /> Destino
      </div>
    </div>
  );
}

/** Diagrama conceitual da topologia (não depende de uma corrida específica). */
function FederationFlow() {
  return (
    <div className="sc-flow">
      <div className="sc-stop">
        <span className="sc-stop__node sc-stop__node--fleet">
          <Users size={17} aria-hidden="true" />
        </span>
        <span className="sc-stop__name">Frota Local</span>
        <span className="sc-stop__sub">Esmeralda</span>
        <span className="sc-stop__status sc-stop__status--busy">Lotada</span>
      </div>

      <MoveRight className="sc-leg" size={18} aria-hidden="true" />

      <div className="sc-stop">
        <span className="sc-stop__node sc-stop__node--core">
          <BridgeMark size={18} />
        </span>
        <span className="sc-stop__name">Core</span>
        <span className="sc-stop__sub">RideBridge</span>
        <span className="sc-stop__role">Mediação</span>
      </div>

      <MoveRight className="sc-leg sc-leg--out" size={18} aria-hidden="true" />

      <div className="sc-stop">
        <span className="sc-stop__node sc-stop__node--fleet">
          <Users size={17} aria-hidden="true" />
        </span>
        <span className="sc-stop__name">Frota Parceira</span>
        <span className="sc-stop__sub">Atlas</span>
        <span className="sc-stop__status sc-stop__status--free">
          Disponível
        </span>
      </div>
    </div>
  );
}

/** Iniciais (até 2) para o avatar — espelha o DriverCard. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Hora local (com segundos) só para contexto — o que ordena é o Lamport. */
function timeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(d);
}

/** Rótulos PT-BR dos eventos causais conhecidos; fallback no status/código. */
const EVENT_LABELS: Record<string, string> = {
  'ride.requested': 'Solicitação recebida',
  'overflow.detected': 'Frota local indisponível',
  'auction.broadcast': 'Leilão enviado aos parceiros',
  'proposal.received': 'Proposta recebida',
  'delegation.requested': 'Delegação solicitada',
  'delegation.confirmed': 'Delegada para frota parceira',
  'ride.matched': 'Motorista encontrado',
  'ride.confirmed': 'Corrida confirmada',
  'ride.started': 'Viagem iniciada',
  'ride.in_transit': 'A caminho do destino',
  'ride.completed': 'Corrida concluída',
  'ride.cancelled': 'Corrida cancelada',
};

/** Painel de status com dados REAIS da corrida ativa (§6.2 / T-BE4). */
function LiveSidePanel({ ride }: { ride: Ride }) {
  const navigate = useNavigate();
  const { drivers, connection } = useRide();
  const { data } = useApiResource(
    () => api.getRideEvents(ride.id),
    [ride.id, ride.status],
  );
  const events = data ?? [];

  const delegation = delegationInfo(ride);
  const driver = ride.assignedDriverId
    ? drivers.find((d) => d.id === ride.assignedDriverId)
    : undefined;
  const showDriver = !!driver && delegation.kind !== 'out';
  const fleet =
    delegation.kind === 'in'
      ? `Frota ${ride.delegatedFromService}`
      : 'Frota local RideBridge';

  const lastEvent = events.at(-1);
  const lamport = lastEvent?.logicalTimestamp ?? null;
  const synced = connection === 'websocket';
  const terminal = isTerminal(ride.status);

  // Cabeçalho derivado do estado real (delegação tem prioridade na narrativa).
  let HeaderIcon = Check;
  let tone = 'ok';
  let title: string;
  let subtitle: string;
  if (delegation.kind === 'out') {
    HeaderIcon = Radio;
    tone = 'searching';
    title = 'Procurando parceiro';
    subtitle = `Buscando frota parceira via ${delegation.service}.`;
  } else if (delegation.kind === 'in') {
    title = 'Delegada com sucesso';
    subtitle = `A corrida foi atribuída à frota ${ride.delegatedFromService}.`;
  } else if (ride.status === RideStatus.REQUESTED) {
    HeaderIcon = Radio;
    tone = 'searching';
    title = 'Solicitação recebida';
    subtitle = 'Procurando motorista na frota local.';
  } else {
    title = rideStatusLabels[ride.status];
    subtitle = 'Atendida pela frota local RideBridge.';
  }

  // ≤4 passos no painel (§2 P3): menos blocos empilhados, peso no que importa.
  const recent = events.slice(-4);

  return (
    <div className="sc-side">
      {/* Regra de Procedência (§2 P1): o painel ao vivo declara [REAL]. */}
      <span className="sc-tag sc-tag--live">
        <Radio size={12} aria-hidden="true" /> [REAL] · Sua corrida · ao vivo
      </span>

      <div className="sc-success">
        <span className={`sc-ck sc-ck--${tone}`}>
          <HeaderIcon size={17} strokeWidth={2.6} aria-hidden="true" />
        </span>
        <span>
          <div className="sc-st">{title}</div>
          <div className="sc-ss">{subtitle}</div>
        </span>
      </div>

      {showDriver && driver ? (
        <div className="sc-driver">
          <span className="sc-av">{initials(driver.name)}</span>
          <span className="sc-dbody">
            <span className="sc-dl">{fleet}</span>
            <span className="sc-dn">{driver.name}</span>
          </span>
          <span className="sc-plate tnum">{driver.vehiclePlate}</span>
        </div>
      ) : null}

      {lamport != null ? (
        <div className="sc-tech">
          <span className="sc-lam">
            Lamport: <strong className="tnum">{lamport}</strong>
          </span>
          <span className={`sc-sync${synced ? '' : ' sc-sync--idle'}`}>
            <CheckCheck size={13} aria-hidden="true" />{' '}
            {synced ? 'Sincronizado' : 'Periódico'}
          </span>
        </div>
      ) : null}

      {recent.length > 0 ? (
        <div className="sc-time">
          {recent.map((evt, i) => {
            const active = i === recent.length - 1 && !terminal;
            const label =
              EVENT_LABELS[evt.event] ??
              (evt.nextStatus ? rideStatusLabels[evt.nextStatus] : evt.event);
            return (
              <div
                key={evt.id}
                className={`sc-tstep ${active ? 'is-active' : 'is-done'}`}
              >
                <span className="sc-rail" />
                <span className="sc-nd">
                  {!active && (
                    <Check size={12} strokeWidth={3} aria-hidden="true" />
                  )}
                </span>
                <span className="sc-tl">{label}</span>
                <span className="sc-tt tnum">{timeLabel(evt.createdAt)}</span>
              </div>
            );
          })}
        </div>
      ) : null}

      <Button variant="ghost" block onClick={() => navigate('/acompanhar')}>
        Acompanhar corrida <ExternalLink size={15} aria-hidden="true" />
      </Button>
    </div>
  );
}

type ExampleStep = { t: string; at: string; s: 'done' | 'active' | 'idle' };
const EXAMPLE_TIMELINE: ExampleStep[] = [
  { t: 'Solicitação recebida', at: '14:32:18', s: 'done' },
  { t: 'Frota local indisponível', at: '14:32:19', s: 'done' },
  { t: 'Delegada para frota parceira', at: '14:32:20', s: 'active' },
  { t: 'A caminho do embarque', at: '14:34:01', s: 'idle' },
  { t: 'Em andamento', at: '—', s: 'idle' },
];

/** Painel de exemplo (sem corrida ativa) — conteúdo ilustrativo rotulado [SIM]. */
function ExampleSidePanel() {
  const navigate = useNavigate();
  return (
    <div className="sc-side">
      {/* Regra de Procedência (§2 P1): a corrida-exemplo declara [SIM]. */}
      <span className="sc-tag">
        <Radio size={12} aria-hidden="true" /> [SIM] · Exemplo do fluxo
      </span>

      <div className="sc-success">
        <span className="sc-ck sc-ck--ok">
          <Check size={17} strokeWidth={2.6} aria-hidden="true" />
        </span>
        <span>
          <div className="sc-st">Delegada com sucesso</div>
          <div className="sc-ss">A corrida foi atribuída à frota parceira.</div>
        </span>
      </div>

      <div className="sc-driver">
        <span className="sc-av">JS</span>
        <span className="sc-dbody">
          <span className="sc-dl">Motorista da Frota Atlas</span>
          <span className="sc-dn">João Silva</span>
        </span>
        <span className="sc-rate">
          <Star size={13} aria-hidden="true" /> 4,9
        </span>
      </div>

      <div className="sc-tech">
        <span className="sc-lam">
          Lamport: <strong className="tnum">18</strong>
        </span>
        <span className="sc-sync">
          <CheckCheck size={13} aria-hidden="true" /> Sincronizado
        </span>
      </div>

      <div className="sc-time">
        {/* ≤4 passos no painel (§2 P3). */}
        {EXAMPLE_TIMELINE.slice(-4).map((step) => (
          <div key={step.t} className={`sc-tstep is-${step.s}`}>
            <span className="sc-rail" />
            <span className="sc-nd">
              {step.s === 'done' && (
                <Check size={12} strokeWidth={3} aria-hidden="true" />
              )}
            </span>
            <span className="sc-tl">{step.t}</span>
            <span className="sc-tt tnum">{step.at}</span>
          </div>
        ))}
      </div>

      <Button variant="ghost" block onClick={() => navigate('/solicitar')}>
        Pedir corrida <ExternalLink size={15} aria-hidden="true" />
      </Button>
    </div>
  );
}

export function Showcase() {
  const { activeRide } = useRide();

  return (
    <div className="showcase">
      <div className="sc-map">
        <ShowcaseMap />
        <FederationFlow />
      </div>

      {activeRide ? <LiveSidePanel ride={activeRide} /> : <ExampleSidePanel />}
    </div>
  );
}
