import { useMemo } from 'react';
import { AlertTriangle, ArrowUpRight, Check, XCircle } from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';

type RideStatusStepperProps = {
  status: RideStatus;
  /** Corrida ativa — fonte dos horários REAIS dos passos (RideEvents, T-PF-T6). */
  rideId: string;
};

type StepDef = {
  status: RideStatus;
  label: string;
};

/** Saga linear do passageiro (§11). Terminais/Delegada têm tratamento à parte. */
const STEPS: StepDef[] = [
  { status: RideStatus.REQUESTED, label: 'Solicitada' },
  { status: RideStatus.MATCHED, label: 'Motorista encontrado' },
  { status: RideStatus.CONFIRMED, label: 'Confirmada' },
  { status: RideStatus.IN_TRANSIT, label: 'Em trânsito' },
  { status: RideStatus.COMPLETED, label: 'Concluída' },
];

const LINEAR_ORDER = STEPS.map((step) => step.status);

type StepState = 'done' | 'current' | 'idle';

/** HH:MM em pt-BR a partir do `createdAt` do evento — NUNCA de `Date.now()` (T6). */
const timeFmt = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
});
function formatEventTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : timeFmt.format(date);
}

/**
 * Stepper da saga (§6.2 / §11) — layout **horizontal** de 5 passos com **horário
 * real** (RideEvents, T-PF-T6) sob cada marcador concluído/atual. Cada passo é
 * done/current/idle com pulso no atual. Estados fora da trilha (Cancelada/Falhou
 * → banner + lista esmaecida; Delegada → banner próprio) seguem como antes.
 */
export function RideStatusStepper({ status, rideId }: RideStatusStepperProps) {
  const currentIndex = LINEAR_ORDER.indexOf(status);

  // Horários REAIS dos passos: busca os RideEvents UMA vez por mudança de status
  // (como Showcase/LamportTimeline), não a cada tick. Falha → sem horário (mantém
  // o stepper, sem inventar timestamp — armadilha T6).
  const { data: events } = useApiResource(
    () => api.getRideEvents(rideId),
    [rideId, status],
  );

  // Para cada status-alvo, o horário do PRIMEIRO evento cujo `nextStatus` bate.
  // Eventos vêm ordenados por Lamport (T-BE4); o primeiro é o que estreou o estado.
  const timeByStatus = useMemo(() => {
    const map: Partial<Record<RideStatus, string>> = {};
    for (const ev of events ?? []) {
      if (ev.nextStatus && map[ev.nextStatus] === undefined) {
        const time = formatEventTime(ev.createdAt);
        if (time) map[ev.nextStatus] = time;
      }
    }
    return map;
  }, [events]);

  // --- Estados fora da trilha linear ---
  if (status === RideStatus.DELEGATED_OUT) {
    return (
      <div className="stepper">
        <div className="stepper__banner stepper__banner--deleg" role="status">
          <ArrowUpRight size={18} aria-hidden="true" />
          <div>
            <strong>Corrida sendo delegada</strong>
            <span>
              A frota local está cheia — um parceiro da federação vai assumir.
              Acompanhe pelo destaque acima.
            </span>
          </div>
        </div>
      </div>
    );
  }

  const interrupted =
    status === RideStatus.CANCELLED || status === RideStatus.FAILED;

  function stateFor(index: number): StepState {
    if (interrupted) return 'idle';
    if (index < currentIndex) return 'done';
    if (index === currentIndex) return 'current';
    return 'idle';
  }

  return (
    <div className="stepper">
      {interrupted ? (
        <div
          className={`stepper__banner stepper__banner--${status === RideStatus.CANCELLED ? 'cancelled' : 'failed'}`}
          role="status"
        >
          {status === RideStatus.CANCELLED ? (
            <XCircle size={18} aria-hidden="true" />
          ) : (
            <AlertTriangle size={18} aria-hidden="true" />
          )}
          <div>
            <strong>
              {status === RideStatus.CANCELLED
                ? 'Corrida cancelada'
                : 'Corrida falhou'}
            </strong>
            <span>
              A saga foi encerrada — peça outra em “Solicitar nova corrida”,
              logo abaixo.
            </span>
          </div>
        </div>
      ) : null}

      <ol
        className={[
          'stepper__list',
          'stepper__list--h',
          interrupted ? 'stepper__list--dim' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {STEPS.map((step, index) => {
          const state = stateFor(index);
          const time = timeByStatus[step.status];
          return (
            <li
              key={step.status}
              className={`stepper__step stepper__step--${state}`}
              aria-current={state === 'current' ? 'step' : undefined}
            >
              <span className="stepper__marker" aria-hidden="true">
                {state === 'done' ? (
                  <Check size={14} />
                ) : (
                  <span className="stepper__dot" />
                )}
              </span>
              <span className="stepper__text">
                <span className="stepper__label">{step.label}</span>
                {time ? (
                  <span className="stepper__time tnum">{time}</span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
