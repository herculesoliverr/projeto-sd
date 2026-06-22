import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Car,
  CheckCircle2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import type { DelegationInfo } from '../../lib/labels';
import { connectionChip, isTerminal, rideStatusLabels } from '../../lib/labels';
import { formatDuration } from '../../lib/format';
import type { ConnectionMode } from '../../context/RideContext';

type RideStatusHeroProps = {
  status: RideStatus;
  /** ETA já resolvido pela página (`etaMinutes ?? 8`, §6.2 / T-BE3). */
  etaMinutes: number;
  /** Delegação REAL da corrida (`delegationInfo(ride)`). */
  info: DelegationInfo;
  /** Conexão de tempo real derivada do socket + saúde (§8). */
  connection: ConnectionMode;
  /** Estimativa de preço em reais (C-BE-08). Exibe quando não-nulo. */
  priceEstimate?: number | null;
};

/** Ícone da delegação — cor NUNCA sozinha (cor + ícone, §9.3). */
const DELEG_ICON = {
  local: Building2,
  in: ArrowDownLeft,
  out: ArrowUpRight,
} as const;

/** Linha de apoio curta e coerente com o status (texto humano, não técnico). */
function supportLine(status: RideStatus): string {
  switch (status) {
    case RideStatus.REQUESTED:
      return 'Procurando o melhor motorista para você.';
    case RideStatus.MATCHED:
    case RideStatus.CONFIRMED:
      return 'Motorista a caminho do ponto de embarque.';
    case RideStatus.IN_TRANSIT:
      return 'A caminho do seu destino.';
    case RideStatus.COMPLETED:
      return 'Você chegou. Boa viagem!';
    case RideStatus.CANCELLED:
      return 'Esta corrida foi cancelada.';
    case RideStatus.DELEGATED_OUT:
      return 'Buscando um parceiro pela federação.';
    case RideStatus.FAILED:
      return 'Não foi possível concluir esta corrida.';
    default:
      return '';
  }
}

/**
 * Status hero card do topo do painel (T-PF-T5) — promove o ETA da pill flutuante
 * do mapa para um card-herói: ícone do carro + headline do status + "Chega em N"
 * (laranja, grande, com formatação progressiva de `formatDuration`) + linha de
 * apoio + chips de frota e conexão. ETA some em estado terminal (sem fantasma).
 */
export function RideStatusHero({
  status,
  etaMinutes,
  info,
  connection,
  priceEstimate,
}: RideStatusHeroProps) {
  const terminal = isTerminal(status);
  const completed = status === RideStatus.COMPLETED;
  const DelegIcon = DELEG_ICON[info.kind];
  const conn = connectionChip[connection];
  // O "~" da estimativa vive no PREFIXO ("Chega em ~") — o valor grande fica limpo.
  const duration = formatDuration(etaMinutes);
  const approx = duration.startsWith('~');
  const durationValue = approx ? duration.slice(1) : duration;

  return (
    // Live region (§0.5): o status muda via WebSocket sem interação — leitor de
    // tela precisa ouvir a transição sem mover o foco.
    <section
      className="track-hero"
      aria-label="Status da corrida"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="track-hero__icon" aria-hidden="true">
        <Car size={22} />
      </span>
      <div className="track-hero__body">
        <p className="track-hero__status">
          {completed ? <CheckCircle2 size={17} aria-hidden="true" /> : null}
          {rideStatusLabels[status]}
        </p>

        {!terminal ? (
          <p className="track-hero__eta">
            <span className="track-hero__eta-pre">
              {approx ? 'Chega em ~' : 'Chega em '}
            </span>
            <strong className="track-hero__eta-value tnum">
              {durationValue}
            </strong>
          </p>
        ) : null}

        <p className="track-hero__sub">{supportLine(status)}</p>

        {priceEstimate != null ? (
          <p className="track-hero__price">
            Estimativa de preço:{' '}
            <strong className="tnum">
              R$ {priceEstimate.toFixed(2).replace('.', ',')}
            </strong>
          </p>
        ) : null}

        <div className="track-hero__divider" aria-hidden="true" />

        <div className="track-hero__chips">
          <span
            className="track-hero__chip track-hero__chip--fleet"
            style={{ ['--chip-color' as string]: info.color }}
          >
            <DelegIcon size={13} aria-hidden="true" />
            {info.label}
          </span>
          <span
            className="track-hero__chip track-hero__chip--conn"
            style={{ ['--chip-color' as string]: conn.color }}
          >
            {conn.offline ? (
              <WifiOff size={13} aria-hidden="true" />
            ) : (
              <Wifi size={13} aria-hidden="true" />
            )}
            <span className="track-hero__dot" aria-hidden="true" />
            {conn.label}
          </span>
        </div>
      </div>
    </section>
  );
}
