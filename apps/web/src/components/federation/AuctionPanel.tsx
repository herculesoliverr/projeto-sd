import { CheckCircle2, Clock3, Gavel, XCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from '../ui';
import { rideStatusLabels } from '../../lib/labels';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';
import { SdCard } from './SdCard';
import { SdState } from './SdState';

/** Cor + ÍCONE por situação da tentativa de delegação (nunca cor sozinha, §9.3). */
const ATTEMPT_META: Record<string, { label: string; color: string; icon: LucideIcon }> = {
  PENDING: { label: 'Pendente', color: 'var(--amber)', icon: Clock3 },
  SUBMITTED: { label: 'Enviada', color: 'var(--success)', icon: CheckCircle2 },
  FAILED: { label: 'Falhou', color: 'var(--danger)', icon: XCircle },
};

function attemptMeta(status: string) {
  return ATTEMPT_META[status] ?? { label: status, color: 'var(--muted)', icon: Clock3 };
}

/** Recorta o id (uuid) para caber na tabela, preservando o valor no `title`. */
function shortId(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}

/**
 * §7.3 — Delegação ao Core — agora REAL (T-BE6).
 *
 * Histórico real das NOSSAS tentativas de delegar corridas ao Core por overflow
 * (`GET /api/federation/delegations`): PENDING/SUBMITTED/FAILED, destino e motivo.
 * Esta é a fatia honesta do "leilão" que um spoke possui. As PROPOSTAS dos
 * parceiros e o VENCEDOR do leilão são a visão do Core (BLOCKED_BY_CORE) — não
 * temos acesso a elas, então NÃO as fabricamos nem exibimos (§10.7).
 */
export function AuctionPanel() {
  const { data, loading, error, reload } = useApiResource(() => api.getDelegations(), [], {
    intervalMs: 5000,
  });
  const attempts = data ?? [];

  return (
    <SdCard icon={Gavel} title="Delegação ao Core — tentativas reais" req="REQ 3" real wide>
      <p className="sd-note">
        Histórico <strong>real</strong> das tentativas deste serviço de delegar corridas ao Core
        (overflow). As <strong>propostas dos parceiros e o vencedor do leilão</strong> são a visão
        do Core e não nos são expostas (BLOCKED_BY_CORE) — por isso não aparecem aqui.
      </p>

      <SdState
        loading={loading}
        error={error}
        empty={attempts.length === 0}
        emptyLabel="Nenhuma delegação ainda — zere a frota no Controle da Frota e peça uma corrida para forçar overflow."
        onRetry={reload}
      >
        <table className="auction">
          <thead>
            <tr>
              <th scope="col">Corrida</th>
              <th scope="col">Tentativa</th>
              <th scope="col">Destino</th>
              <th scope="col">Motivo</th>
              <th scope="col">Status da corrida</th>
            </tr>
          </thead>
          <tbody>
            {attempts.map((attempt) => {
              const meta = attemptMeta(attempt.status);
              const Icon = meta.icon;
              return (
                <tr key={attempt.id}>
                  <td>
                    <code className="auction__ride" title={attempt.rideId}>
                      {shortId(attempt.rideId)}
                    </code>
                  </td>
                  <td>
                    <Badge color={meta.color} dot>
                      <Icon size={12} aria-hidden="true" />
                      {meta.label}
                    </Badge>
                  </td>
                  <td>{attempt.targetService ?? '—'}</td>
                  <td className="auction__reason">{attempt.failureReason ?? '—'}</td>
                  <td>{attempt.rideStatus ? rideStatusLabels[attempt.rideStatus] : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </SdState>
    </SdCard>
  );
}
