import { Ban, CheckCircle2, FlaskConical, Flag, Loader2, Play, Split } from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import { Button } from '../ui';
import { isTerminal } from '../../lib/labels';

export type DemoAction = 'confirm' | 'start' | 'complete';

type DemoActionsProps = {
  status: RideStatus;
  /** Ação em andamento (mostra spinner e bloqueia as demais). */
  pending: DemoAction | null;
  onAdvance: (action: DemoAction) => void;
  /** Toggle da simulação de delegação [SIM] (visual, sem backend). */
  simulate: boolean;
  onToggleSimulate: () => void;
};

/**
 * Modo demo (§6.2 / §6.4) — seção visualmente SEGREGADA da UX do passageiro.
 * Confirmar/Iniciar/Concluir avançam a saga real (endpoints existentes); habilitam
 * conforme o status atual. "Simular delegação" é [SIM] do front (não há endpoint —
 * armadilha §6.2). "Cancelar" fica desabilitado até T-BE2 (sem endpoint hoje).
 */
export function DemoActions({
  status,
  pending,
  onAdvance,
  simulate,
  onToggleSimulate,
}: DemoActionsProps) {
  const terminal = isTerminal(status);
  const busy = pending !== null;

  // Habilitação segue a state machine real do backend (ride-state.ts).
  const canConfirm = status === RideStatus.MATCHED;
  const canStart = status === RideStatus.CONFIRMED;
  const canComplete = status === RideStatus.IN_TRANSIT;

  function label(action: DemoAction, base: string, loading: string) {
    return pending === action ? loading : base;
  }

  return (
    <section className="demobox" aria-label="Modo demonstração">
      <header className="demobox__head">
        <FlaskConical size={15} aria-hidden="true" />
        <span>Modo demo</span>
        <span className="demobox__tag">controle da banca</span>
      </header>

      <div className="demobox__grid">
        <Button
          variant="secondary"
          size="sm"
          disabled={!canConfirm || busy || terminal}
          onClick={() => onAdvance('confirm')}
          title="Confirma uma corrida com motorista encontrado (MATCHED → CONFIRMED)"
        >
          {pending === 'confirm' ? (
            <Loader2 size={15} className="demobox__spin" aria-hidden="true" />
          ) : (
            <CheckCircle2 size={15} aria-hidden="true" />
          )}
          {label('confirm', 'Confirmar', 'Confirmando…')}
        </Button>

        <Button
          variant="secondary"
          size="sm"
          disabled={!canStart || busy || terminal}
          onClick={() => onAdvance('start')}
          title="Inicia a viagem (CONFIRMED → IN_TRANSIT)"
        >
          {pending === 'start' ? (
            <Loader2 size={15} className="demobox__spin" aria-hidden="true" />
          ) : (
            <Play size={15} aria-hidden="true" />
          )}
          {label('start', 'Iniciar', 'Iniciando…')}
        </Button>

        <Button
          variant="secondary"
          size="sm"
          disabled={!canComplete || busy || terminal}
          onClick={() => onAdvance('complete')}
          title="Conclui a corrida (IN_TRANSIT → COMPLETED)"
        >
          {pending === 'complete' ? (
            <Loader2 size={15} className="demobox__spin" aria-hidden="true" />
          ) : (
            <Flag size={15} aria-hidden="true" />
          )}
          {label('complete', 'Concluir', 'Concluindo…')}
        </Button>

        <Button
          variant={simulate ? 'primary' : 'ghost'}
          size="sm"
          disabled={terminal}
          aria-pressed={simulate}
          onClick={onToggleSimulate}
          title="Pré-visualiza o cenário de delegação de saída — simulação visual, sem chamada ao backend"
        >
          <Split size={15} aria-hidden="true" />
          {simulate ? 'Ocultar simulação' : 'Simular delegação'}
        </Button>
      </div>

      {/* Cancelar depende de T-BE2 (não há endpoint hoje) — desabilitado (§6.2). */}
      <Button
        variant="ghost"
        size="sm"
        block
        disabled
        title="Cancelamento de corrida chega em breve (depende do backend — T-BE2)"
      >
        <Ban size={15} aria-hidden="true" />
        Cancelar corrida (em breve)
      </Button>
    </section>
  );
}
