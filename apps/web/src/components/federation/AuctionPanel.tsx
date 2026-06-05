import { CheckCircle2, Clock3, Gavel, Trophy } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from '../ui';
import type { ProposalStatus } from '../../lib/sim-data';
import { simAuction } from '../../lib/sim-data';
import { SdCard } from './SdCard';

/** Cor + ÍCONE por situação da proposta (nunca cor sozinha, §9.3). */
const STATUS_META: Record<ProposalStatus, { label: string; color: string; icon: LucideIcon }> = {
  received: { label: 'Recebida', color: 'var(--success)', icon: CheckCircle2 },
  partial: { label: 'Parcial', color: 'var(--amber)', icon: Clock3 },
  timeout: { label: 'Timeout', color: 'var(--danger)', icon: Clock3 },
};

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * §7.3 — Leilão & propostas (REQ 3).
 *
 * Tabela de propostas por parceiro (serviço, ETA, preço) com o critério e o
 * VENCEDOR destacado; indica timeout / proposta parcial. Backend envia/recebe
 * propostas no `DelegationController`, mas a leitura ainda não é exposta —
 * dados [SIM] de `sim-data.ts` até T-BE6 (§15.3).
 */
export function AuctionPanel() {
  const { proposals, criterion, winnerServiceId } = simAuction;

  return (
    <SdCard icon={Gavel} title="Leilão & propostas" req="REQ 3" dep="T-BE6" wide>
      <p className="auction__criterion">
        Critério: <strong>{criterion}</strong>
      </p>

      <table className="auction">
        <thead>
          <tr>
            <th scope="col">Parceiro</th>
            <th scope="col" className="auction__num">ETA</th>
            <th scope="col" className="auction__num">Preço</th>
            <th scope="col">Situação</th>
          </tr>
        </thead>
        <tbody>
          {proposals.map((p) => {
            const meta = STATUS_META[p.status];
            const Icon = meta.icon;
            const isWinner = p.serviceId === winnerServiceId;
            const responded = p.status === 'received';
            return (
              <tr key={p.serviceId} className={isWinner ? 'is-winner' : ''}>
                <td>
                  <span className="auction__partner">
                    {isWinner ? (
                      <Trophy size={14} aria-hidden="true" className="auction__trophy" />
                    ) : null}
                    {p.serviceName}
                    {isWinner ? <span className="auction__winner-tag">vencedor</span> : null}
                  </span>
                </td>
                <td className="auction__num tnum">{responded ? `${p.etaMinutes} min` : '—'}</td>
                <td className="auction__num tnum">
                  {responded ? brl.format(p.priceCents / 100) : '—'}
                </td>
                <td>
                  <Badge color={meta.color} dot>
                    <Icon size={12} aria-hidden="true" />
                    {meta.label}
                  </Badge>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </SdCard>
  );
}
