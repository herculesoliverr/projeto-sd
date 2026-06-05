import { ArrowRight, Clock, Cpu } from 'lucide-react';
import { useRide } from '../../context/RideContext';
import { rideStatusLabels } from '../../lib/labels';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';
import { SdCard } from './SdCard';
import { SdState } from './SdState';

/**
 * §7.2 — Linha causal (relógios de Lamport, REQ 5) — agora REAL (T-BE4).
 *
 * Timeline de `RideEvent` da corrida ATIVA, vinda de `GET /api/rides/:id/events`,
 * que já devolve os eventos ordenados pelo relógio de Lamport (`logicalTimestamp`,
 * com fallback em `createdAt` — a mesma regra que o antigo `sortByLamport`). O
 * número de Lamport fica em destaque (`.tnum`); a origem do evento mostra que a
 * ordem causal (`happened-before`) é reconstruída mesmo entre serviços diferentes.
 */
function timeLabel(iso: string): string {
  // Hora local legível (com segundos) só para contexto — o que ordena é Lamport.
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
  const rideId = activeRide?.id;

  // Sem corrida ativa não há o que buscar — o fetcher resolve vazio (sem chamada).
  const { data, loading, error, reload } = useApiResource(
    () => (rideId ? api.getRideEvents(rideId) : Promise.resolve([])),
    [rideId],
  );
  const events = data ?? [];

  return (
    <SdCard icon={Clock} title="Linha causal — relógios de Lamport" req="REQ 5" real wide>
      <p className="lamport__hint">
        Eventos ordenados pelo relógio lógico de <strong>Lamport</strong> — reconstrói a ordem
        causal (<code>happened-before</code>) mesmo entre serviços diferentes.
        {rideId ? (
          <>
            {' '}Corrida: <code className="lamport__ride">{rideId}</code>.
          </>
        ) : null}
      </p>

      {!rideId ? (
        <SdState loading={false} error={null} empty emptyLabel="Sem corrida ativa — abra uma corrida para ver sua linha causal.">
          {null}
        </SdState>
      ) : (
        <SdState
          loading={loading}
          error={error}
          empty={events.length === 0}
          emptyLabel="Esta corrida ainda não registrou eventos."
          onRetry={reload}
        >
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
        </SdState>
      )}
    </SdCard>
  );
}
