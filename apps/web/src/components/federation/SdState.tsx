import { AlertTriangle, Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Skeleton } from '../ui';

type SdStateProps = {
  /** Primeira carga (mostra skeleton). Re-fetches silenciosos não acendem isto. */
  loading: boolean;
  error: string | null;
  /** Não há dado a exibir (lista vazia / nulo). */
  empty?: boolean;
  emptyLabel?: string;
  onRetry?: () => void;
  children: ReactNode;
};

/**
 * Estados obrigatórios da §9.2 dentro de um SdCard: loading → skeleton; erro SEM
 * dado → mensagem + "tentar de novo"; vazio → nota discreta; senão renderiza o
 * conteúdo. O erro só "toma a tela" quando não há dado — um blip num re-fetch
 * silencioso mantém o último dado conhecido visível (§8, degradação graciosa).
 */
export function SdState({
  loading,
  error,
  empty,
  emptyLabel = 'Nada para mostrar ainda.',
  onRetry,
  children,
}: SdStateProps) {
  if (loading) {
    return (
      <div className="sd-state sd-state--loading">
        <Skeleton height={16} width="70%" />
        <Skeleton height={16} />
        <Skeleton height={16} width="85%" />
      </div>
    );
  }
  if (error && empty) {
    return (
      <div className="sd-state sd-state--error" role="alert">
        <AlertTriangle size={16} aria-hidden="true" />
        <span className="sd-state__text">{error}</span>
        {onRetry ? (
          <Button variant="ghost" size="sm" onClick={onRetry}>
            Tentar de novo
          </Button>
        ) : null}
      </div>
    );
  }
  if (empty) {
    return (
      <div className="sd-state sd-state--empty">
        <Inbox size={16} aria-hidden="true" />
        <span className="sd-state__text">{emptyLabel}</span>
      </div>
    );
  }
  return <>{children}</>;
}
