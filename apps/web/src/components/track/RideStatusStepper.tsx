import { AlertTriangle, ArrowUpRight, Check, XCircle } from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';

type RideStatusStepperProps = {
  status: RideStatus;
};

type StepDef = {
  status: RideStatus;
  label: string;
  subtitle: string;
};

/** Saga linear do passageiro (§11). Terminais/Delegada têm tratamento à parte. */
const STEPS: StepDef[] = [
  { status: RideStatus.REQUESTED, label: 'Solicitada', subtitle: 'Procurando o melhor motorista' },
  { status: RideStatus.MATCHED, label: 'Motorista encontrado', subtitle: 'Um motorista aceitou sua corrida' },
  { status: RideStatus.CONFIRMED, label: 'Confirmada', subtitle: 'Motorista a caminho do embarque' },
  { status: RideStatus.IN_TRANSIT, label: 'Em trânsito', subtitle: 'A caminho do seu destino' },
  { status: RideStatus.COMPLETED, label: 'Concluída', subtitle: 'Você chegou. Boa viagem!' },
];

const LINEAR_ORDER = STEPS.map((step) => step.status);

type StepState = 'done' | 'current' | 'idle';

/**
 * Stepper da saga (§6.2 / §11). Cada passo done/current/idle com subtítulo PT-BR.
 * Estados terminais Cancelada/Falhou encerram a saga (banner); Delegada tem
 * tratamento próprio (a transparência fica no DelegationBadge).
 */
export function RideStatusStepper({ status }: RideStatusStepperProps) {
  const currentIndex = LINEAR_ORDER.indexOf(status);

  // --- Estados fora da trilha linear ---
  if (status === RideStatus.DELEGATED_OUT) {
    return (
      <div className="stepper">
        <div className="stepper__banner stepper__banner--deleg" role="status">
          <ArrowUpRight size={18} aria-hidden="true" />
          <div>
            <strong>Corrida sendo delegada</strong>
            <span>A frota local está cheia — um parceiro da federação vai assumir. Acompanhe pelo destaque acima.</span>
          </div>
        </div>
      </div>
    );
  }

  const interrupted = status === RideStatus.CANCELLED || status === RideStatus.FAILED;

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
            <strong>{status === RideStatus.CANCELLED ? 'Corrida cancelada' : 'Corrida falhou'}</strong>
            <span>A saga foi encerrada. Solicite uma nova corrida quando quiser.</span>
          </div>
        </div>
      ) : null}

      <ol className={['stepper__list', interrupted ? 'stepper__list--dim' : ''].filter(Boolean).join(' ')}>
        {STEPS.map((step, index) => {
          const state = stateFor(index);
          return (
            <li key={step.status} className={`stepper__step stepper__step--${state}`}>
              <span className="stepper__marker" aria-hidden="true">
                {state === 'done' ? <Check size={14} /> : <span className="stepper__dot" />}
              </span>
              <span className="stepper__text">
                <span className="stepper__label">{step.label}</span>
                <span className="stepper__sub">{step.subtitle}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
