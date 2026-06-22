import { useMemo } from 'react';
import { ArrowRight, Clock, Cpu } from 'lucide-react';
import { useRide } from '../../context/RideContext';
import { rideStatusLabels } from '../../lib/labels';
import { rideTag } from '../../lib/format';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';
import { SdCard } from './SdCard';
import { SdState } from './SdState';

/**
 * §7.2 — Linha causal (relógios de Lamport, REQ 5) — agora REAL (T-BE4).
 *
 * Timeline de `RideEvent` vinda de `GET /api/rides/:id/events`, já ordenada pelo
 * relógio de Lamport (`logicalTimestamp`, fallback `createdAt`). Em repouso (sem
 * corrida ativa) o card NÃO fica vazio (§5 P1): mostra a linha causal da corrida
 * mais recente do histórico — dado igualmente [REAL]. O empty-state só sobra
 * quando não existe NENHUMA corrida.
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
  const { activeRide, rides } = useRide();

  // Sem corrida ativa: cai para a corrida mais recente do histórico (RideContext).
  const latestRide = useMemo(() => {
    if (rides.length === 0) return null;
    return [...rides].sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )[0];
  }, [rides]);

  const ride = activeRide ?? latestRide;
  const rideId = ride?.id;
  const isFallback = !activeRide && !!latestRide;

  // Sem nenhuma corrida não há o que buscar — o fetcher resolve vazio (sem chamada).
  const { data, loading, error, reload } = useApiResource(
    () => (rideId ? api.getRideEvents(rideId) : Promise.resolve([])),
    [rideId, activeRide?.status],
  );
  const events = data ?? [];

  return (
    <SdCard
      icon={Clock}
      title="Linha causal — relógios de Lamport"
      req="REQ 5"
      real
    >
      <p className="lamport__hint">
        Eventos ordenados pelo relógio lógico de <strong>Lamport</strong> —
        reconstrói a ordem causal (<code>happened-before</code>) mesmo entre
        serviços diferentes.
        {rideId ? (
          <>
            {' '}
            {isFallback ? 'Última corrida (encerrada): ' : 'Corrida: '}
            <code className="lamport__ride" title={rideId}>
              {rideTag(rideId)}
            </code>
            .
          </>
        ) : null}
      </p>

      {!rideId ? (
        <SdState
          loading={false}
          error={null}
          empty
          emptyLabel="Nenhuma corrida no histórico ainda — peça uma corrida para ver a linha causal."
        >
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
            {events.map((evt, index) => {
              const prev = evt.previousStatus
                ? rideStatusLabels[evt.previousStatus]
                : '—';
              const next = evt.nextStatus
                ? rideStatusLabels[evt.nextStatus]
                : '—';
              const noClock = evt.logicalTimestamp == null;
              // "Batida" (§5 assinatura 1): o evento mais recente pulsa UMA vez
              // quando a corrida está ativa — o relógio lógico avança ao vivo.
              const beat = !!activeRide && index === events.length - 1;
              return (
                <li key={evt.id} className="lamport__row">
                  <span
                    className={[
                      'lamport__clock',
                      'tnum',
                      noClock ? 'is-empty' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-label={
                      noClock
                        ? 'Sem relógio lógico'
                        : `Relógio de Lamport ${evt.logicalTimestamp}`
                    }
                    title={
                      noClock
                        ? 'Sem relógio lógico — ordenado por horário (fallback)'
                        : 'Relógio de Lamport'
                    }
                  >
                    {noClock ? '—' : `L${evt.logicalTimestamp}`}
                  </span>
                  <span className="lamport__line" aria-hidden="true">
                    <span
                      className={[
                        'lamport__dot',
                        beat ? 'lamport__dot--beat' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    />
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
                      <time className="lamport__time">
                        {timeLabel(evt.createdAt)}
                      </time>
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
