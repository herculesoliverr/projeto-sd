import {
  CheckCircle2,
  FlaskConical,
  Flag,
  Info,
  Loader2,
  Play,
  Split,
} from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import { Button } from '../ui';
import { isTerminal } from '../../lib/labels';

export type DemoAction = 'confirm' | 'start' | 'complete' | 'cancel';

type DemoActionsProps = {
  status: RideStatus;
  /** Ação em andamento (mostra spinner e bloqueia as demais). */
  pending: DemoAction | null;
  onAdvance: (action: DemoAction) => void;
  /** Toggle da simulação de delegação [SIM] (visual, sem backend). */
  simulate: boolean;
  onToggleSimulate: () => void;
};

const DEMO_TOOLTIP =
  'Controles de demonstração — avançam a saga real para a banca; não aparecem para o passageiro final';

/**
 * "Controle (demo)" (§6.2 / §6.4) — seção visualmente SEGREGADA da UX do passageiro
 * (T-PF-T9: rebatizada de "Modo demo / controle da banca"). Confirmar/Iniciar/Concluir
 * avançam a saga real (endpoints existentes); habilitam conforme o status atual.
 * "Simular delegação" é [SIM] do front (não há endpoint — armadilha §6.2). "Cancelar
 * corrida" saiu daqui para a ação primária do passageiro (renderizada no `Track`, T9).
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
    <section className="demobox" aria-label="Controle de demonstração">
      <header className="demobox__head">
        <FlaskConical size={15} aria-hidden="true" />
        <span>Controle (demo)</span>
        <span
          className="demobox__info"
          role="img"
          aria-label={DEMO_TOOLTIP}
          title={DEMO_TOOLTIP}
        >
          <Info size={14} aria-hidden="true" />
        </span>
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
    </section>
  );
}
