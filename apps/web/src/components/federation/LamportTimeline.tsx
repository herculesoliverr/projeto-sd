import { useMemo } from 'react';
import { ArrowRight, Clock, Cpu } from 'lucide-react';
import type { RideEvent } from '@ridefleet/shared';
import { useRide } from '../../context/RideContext';
import { rideStatusLabels } from '../../lib/labels';
import { SIM_LAMPORT_RIDE_ID, simLamportEvents, sortByLamport } from '../../lib/sim-data';
import { SdCard } from './SdCard';

/**
 * §7.2 — Linha causal (relógios de Lamport, REQ 5).
 *
 * Timeline de `RideEvent` ordenada pelo `logicalTimestamp` (relógio lógico),
 * reconstruindo `happened-before` mesmo entre serviços DIFERENTES (cliente,
 * Core e parceiro). O número de Lamport fica em destaque (`.tnum`).
 *
 * FONTE DE DADOS — hoje [SIM] de `sim-data.ts`. PONTO DE TROCA (§15.3 / T-BE4):
 * quando existir `GET /api/rides/:id/events`, adicione `getRideEvents(id)` em
 * `api.ts` e troque a linha marcada abaixo por:
 *     const [events, setEvents] = useState<RideEvent[]>([]);
 *     useEffect(() => { api.getRideEvents(rideId).then(setEvents); }, [rideId]);
 * usando `activeRide?.id` como `rideId` (ou um seletor de corrida). A ordenação
 * `sortByLamport` (com fallback em `createdAt`) já é a regra do backend.
 */
function timeLabel(iso: string): string {
  // Hora local legível (sem segundos) só para contexto — o que ordena é Lamport.
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(d);
}

export function LamportTimeline() {
  const { activeRide } = useRide();

  // [SIM] — trocar esta linha pelo fetch real (ver bloco acima, T-BE4).
  const events: RideEvent[] = useMemo(() => sortByLamport(simLamportEvents), []);

  // Qual corrida a timeline representaria quando ligada ao backend.
  const rideId = activeRide?.id ?? SIM_LAMPORT_RIDE_ID;

  return (
    <SdCard icon={Clock} title="Linha causal — relógios de Lamport" req="REQ 5" dep="T-BE4" wide>
      <p className="lamport__hint">
        Eventos ordenados pelo relógio lógico de <strong>Lamport</strong> — reconstrói a ordem
        causal (<code>happened-before</code>) mesmo entre serviços diferentes.
        {' '}Corrida de referência: <code className="lamport__ride">{rideId}</code>.
      </p>

      <ol className="lamport">
        {events.map((evt) => {
          const prev = evt.previousStatus ? rideStatusLabels[evt.previousStatus] : '—';
          const next = evt.nextStatus ? rideStatusLabels[evt.nextStatus] : '—';
          const noClock = evt.logicalTimestamp == null;
          return (
            <li key={evt.id} className="lamport__row">
              <span
                className={['lamport__clock', 'tnum', noClock ? 'is-empty' : '']
                  .filter(Boolean)
                  .join(' ')}
                title={noClock ? 'Sem relógio lógico — ordenado por horário (fallback)' : 'Relógio de Lamport'}
              >
                {noClock ? '—' : `L${evt.logicalTimestamp}`}
              </span>
              <span className="lamport__line" aria-hidden="true">
                <span className="lamport__dot" />
              </span>
              <div className="lamport__body">
                <div className="lamport__top">
                  <code className="lamport__event">{evt.event}</code>
                  <span className="lamport__origin">
                    <Cpu size={12} aria-hidden="true" />
                    {evt.serviceOrigin}
                  </span>
                </div>
                <div className="lamport__transition">
                  <span>{prev}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                  <span className="lamport__next">{next}</span>
                  <time className="lamport__time">{timeLabel(evt.createdAt)}</time>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </SdCard>
  );
}
