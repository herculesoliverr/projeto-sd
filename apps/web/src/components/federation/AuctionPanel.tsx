import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Database,
  FlaskConical,
  Gavel,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from '../ui';
import { rideStatusLabels } from '../../lib/labels';
import { rideTag } from '../../lib/format';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';
import { useScrollFade } from '../../lib/useScrollFade';
import { haversineKm } from '../../lib/osrm';
import { useRide } from '../../context/RideContext';
import { SdCard } from './SdCard';
import { SdState } from './SdState';

const BASE_RATE = 5.0;
const PER_KM_RATE = 2.5;

/** Cor + ÍCONE por situação da tentativa de delegação (nunca cor sozinha, §9.3). */
const ATTEMPT_META: Record<
  string,
  { label: string; color: string; icon: LucideIcon }
> = {
  PENDING: { label: 'Pendente', color: 'var(--amber)', icon: Clock3 },
  SUBMITTED: { label: 'Enviada', color: 'var(--success)', icon: CheckCircle2 },
  FAILED: { label: 'Falhou', color: 'var(--danger)', icon: XCircle },
};

function attemptMeta(status: string) {
  return (
    ATTEMPT_META[status] ?? {
      label: status,
      color: 'var(--muted)',
      icon: Clock3,
    }
  );
}

/** Quantas tentativas mostrar antes de "Ver todas" — o resumo responde primeiro (§5 P1). */
const PREVIEW_COUNT = 3;

/**
 * §7.3 — Delegação ao Core — agora REAL (T-BE6).
 *
 * Histórico real das NOSSAS tentativas de delegar corridas ao Core por overflow
 * (`GET /api/federation/delegations`): PENDING/SUBMITTED/FAILED e motivo.
 * Esta é a fatia honesta do "leilão" que um spoke possui. As PROPOSTAS dos
 * parceiros e o VENCEDOR do leilão são a visão do Core (não exposta a este
 * spoke) — não as fabricamos nem exibimos (§10.7); o slot fantasma abaixo
 * declara essa ausência com forma.
 *
 * T-FE9: dois blocos visuais acima da tabela — motor de preço [REAL] e
 * diagrama scatter-gather [SIM]+[REAL].
 */
export function AuctionPanel() {
  const { data, loading, error, reload } = useApiResource(
    () => api.getDelegations(),
    [],
    {
      intervalMs: 5000,
    },
  );
  const [expanded, setExpanded] = useState(false);
  // Tabela rola dentro do card quando expandida: barra escondida + fade só na
  // base (preserva o thead sticky) via utilitário global `.scroll-fade`.
  const scrollRef = useScrollFade<HTMLDivElement>('bottom');
  const attempts = data ?? [];
  // `getDelegations` já vem mais-recente-primeiro (FRONTEND_SPEC §11) — não reordenar.
  const hasMore = attempts.length > PREVIEW_COUNT;
  const shown = expanded ? attempts : attempts.slice(0, PREVIEW_COUNT);

  // ── Bloco 1: motor de preço [REAL] ─────────────────────────────────────────
  const { activeRide } = useRide();
  const priceInfo = useMemo(() => {
    const o = activeRide?.origin;
    const d = activeRide?.destination;
    if (o?.lat == null || o?.lng == null || d?.lat == null || d?.lng == null)
      return null;
    const distKm =
      Math.round(
        haversineKm({ lat: o.lat, lng: o.lng }, { lat: d.lat, lng: d.lng }) *
          100,
      ) / 100;
    return {
      distKm,
      price: Math.round((BASE_RATE + PER_KM_RATE * distKm) * 100) / 100,
      etaMin: Math.round((distKm / 30) * 60),
    };
  }, [activeRide]);

  // ── Bloco 2: scatter-gather — fases de animação ─────────────────────────────
  // Fases: 0=scatter (Core envia), 1=proposta (preço visível), 2=seleção (status).
  // prefers-reduced-motion → pula direto para fase 2 (estado final estático).
  const [sgPhase, setSgPhase] = useState<0 | 1 | 2>(0);
  useEffect(() => {
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    if (reduced) {
      setSgPhase(2);
      return;
    }
    const t1 = setTimeout(() => setSgPhase(1), 500);
    const t2 = setTimeout(() => setSgPhase(2), 1000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  const latest = attempts[0] ?? null;
  // Seleção só é exibida na fase 2 para não antecipar o resultado.
  const selStatus = sgPhase === 2 ? (latest?.status ?? null) : null;

  // Resumo agregado (§5 P1): "quantas, quantas falharam, por quê" sem expandir.
  const summary = useMemo(() => {
    let failed = 0;
    let submitted = 0;
    let pending = 0;
    const reasons = new Map<string, number>();
    for (const attempt of attempts) {
      if (attempt.status === 'FAILED') {
        failed += 1;
        if (attempt.failureReason) {
          reasons.set(
            attempt.failureReason,
            (reasons.get(attempt.failureReason) ?? 0) + 1,
          );
        }
      } else if (attempt.status === 'SUBMITTED') submitted += 1;
      else pending += 1;
    }
    let topReason: string | null = null;
    let topCount = 0;
    for (const [reason, count] of reasons) {
      if (count > topCount) {
        topReason = reason;
        topCount = count;
      }
    }
    return { failed, submitted, pending, topReason };
  }, [attempts]);

  // Destino repetido sai do corpo para a nota (§5 P1) — só quando é único.
  const targets = useMemo(
    () => [...new Set(attempts.map((a) => a.targetService).filter(Boolean))],
    [attempts],
  );
  const singleTarget = targets.length === 1 ? targets[0] : null;

  return (
    <SdCard
      icon={Gavel}
      title="Delegação ao Core — tentativas reais"
      req="REQ 3"
      real
    >
      <p className="sd-note">
        Histórico <strong>real</strong> das tentativas deste serviço de delegar
        corridas ao Core (overflow). As{' '}
        <strong>propostas dos parceiros e o vencedor do leilão</strong> são a
        visão do Core e não são expostas a este spoke — por isso não aparecem
        aqui.
        {singleTarget ? (
          <>
            {' '}
            Todas as tentativas vão para o Core em{' '}
            <strong>{singleTarget}</strong>.
          </>
        ) : null}
      </p>

      {/* ── Bloco 1: breakdown do motor de preço [REAL] (T-FE9) ──────── */}
      <div className="auction__price">
        <div className="auction__price-head">
          <span className="sd-card__real">
            <Database size={11} aria-hidden="true" />
            dado real
            <code>[REAL]</code>
          </span>
          <span className="auction__price-caption">
            Fórmula idêntica ao backend — C-BE-08
          </span>
        </div>
        {priceInfo ? (
          <p className="auction__price-calc">
            <span className="tnum">
              {priceInfo.distKm.toFixed(2).replace('.', ',')} km
            </span>
            <span className="auction__price-sep" aria-hidden="true">
              →
            </span>
            <span>
              R$ 5,00 + R$ 2,50 ×{' '}
              <span className="tnum">
                {priceInfo.distKm.toFixed(2).replace('.', ',')}
              </span>
            </span>
            <span className="auction__price-sep" aria-hidden="true">
              =
            </span>
            <strong className="tnum auction__price-result">
              R$ {priceInfo.price.toFixed(2).replace('.', ',')}
            </strong>
            <span className="auction__price-sep" aria-hidden="true">
              ·
            </span>
            <span className="auction__price-eta tnum">
              ETA {priceInfo.etaMin} min
            </span>
          </p>
        ) : (
          <p className="auction__price-placeholder">
            Solicite uma corrida para ver a proposta calculada pelo motor de
            preço.
          </p>
        )}
      </div>

      {/* ── Bloco 2: diagrama scatter-gather [SIM]+[REAL] (T-FE9) ──────── */}
      <div className="auction__sg" data-phase={sgPhase}>
        <div className="auction__sg-head">
          <span className="auction__sg-title">Scatter-gather do leilão</span>
          <span className="auction__sg-sim-badge">
            <FlaskConical size={10} aria-hidden="true" />
            grupos <code>[SIM]</code>
          </span>
          <span className="auction__sg-real-badge">
            <Database size={10} aria-hidden="true" />
            nosso nó <code>[REAL]</code>
          </span>
        </div>
        <div
          className="auction__sg-cols"
          role="img"
          aria-label="Diagrama scatter-gather: Core envia proposta de preço aos grupos; nossa proposta e resultado do leilão"
        >
          {/* Grupos desconhecidos — visão do Core, nunca exposta (§10.7) */}
          <div className="auction__sg-ghosts" aria-hidden="true">
            {[1, 2].map((n) => (
              <div key={n} className="auction__sg-ghost">
                <div className="auction__sg-ghost-label">
                  <FlaskConical size={11} aria-hidden="true" />
                  <span>Grupo {n}</span>
                  <code className="auction__sg-ghost-sim">[SIM]</code>
                </div>
                <div className="auction__sg-ghost-value">
                  {sgPhase >= 1 ? '—' : '···'}
                </div>
                <div className="auction__sg-ghost-caption">
                  visão do Core (não exposta)
                </div>
              </div>
            ))}
          </div>

          {/* Core — mediador do leilão */}
          <div className="auction__sg-core" aria-hidden="true">
            <div className="auction__sg-scatter">
              <span
                className={[
                  'auction__sg-arrow',
                  selStatus === 'PENDING' ? 'auction__sg-arrow--pending' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                ←
              </span>
              <span
                className={[
                  'auction__sg-arrow',
                  selStatus === 'PENDING' ? 'auction__sg-arrow--pending' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                →
              </span>
            </div>
            <div className="auction__sg-core-node">
              <span>Core</span>
              <span>mediador</span>
            </div>
          </div>

          {/* RideBridge — nosso nó [REAL] */}
          <div className="auction__sg-ours-wrap">
            <div className="auction__sg-ours" data-sel={selStatus ?? 'none'}>
              <div className="auction__sg-ours-label">
                <Database size={11} aria-hidden="true" />
                RideBridge
                <code>[REAL]</code>
              </div>
              <div
                className={[
                  'auction__sg-ours-prices',
                  sgPhase >= 1 ? 'is-visible' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {priceInfo ? (
                  <>
                    <div className="auction__sg-ours-price tnum">
                      R$ {priceInfo.price.toFixed(2).replace('.', ',')}
                    </div>
                    <div className="auction__sg-ours-eta tnum">
                      ETA {priceInfo.etaMin} min
                    </div>
                  </>
                ) : (
                  <div className="auction__sg-ours-price">—</div>
                )}
              </div>
              {selStatus === 'SUBMITTED' && (
                <div className="auction__sg-ours-win">✓ Vencemos</div>
              )}
              {selStatus === 'FAILED' && (
                <div className="auction__sg-ours-fail">
                  {latest?.failureReason
                    ? latest.failureReason.length > 32
                      ? `${latest.failureReason.slice(0, 32)}…`
                      : latest.failureReason
                    : 'Falhou'}
                </div>
              )}
              {selStatus === 'PENDING' && (
                <div className="auction__sg-ours-pending">Aguardando…</div>
              )}
            </div>
          </div>
        </div>
      </div>

      <SdState
        loading={loading}
        error={error}
        empty={attempts.length === 0}
        emptyLabel="Nenhuma delegação ainda — zere a frota no Controle da Frota e peça uma corrida para forçar overflow."
        onRetry={reload}
      >
        <p className="auction__summary" role="status">
          <strong className="tnum">{attempts.length}</strong>
          {attempts.length === 1 ? 'tentativa' : 'tentativas'} ·{' '}
          <strong className="tnum">{summary.failed}</strong> falharam
          {summary.topReason ? ` (${summary.topReason})` : ''} ·{' '}
          <strong className="tnum">{summary.submitted}</strong> enviadas
          {summary.pending > 0 ? (
            <>
              {' '}
              · <strong className="tnum">{summary.pending}</strong> pendentes
            </>
          ) : null}
        </p>

        <div
          ref={scrollRef}
          className={[
            'auction__scroll',
            'scroll-fade',
            expanded ? 'is-expanded' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          // Região rolável precisa ser alcançável por teclado quando expandida (§5 a11y).
          tabIndex={expanded ? 0 : undefined}
          aria-label={
            expanded
              ? 'Tabela de tentativas de delegação (região rolável)'
              : undefined
          }
        >
          <table className="auction">
            <thead>
              <tr>
                <th scope="col">Corrida</th>
                <th scope="col">Tentativa</th>
                {singleTarget ? null : <th scope="col">Destino</th>}
                <th scope="col">Motivo</th>
                <th scope="col">Status da corrida</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((attempt) => {
                const meta = attemptMeta(attempt.status);
                const Icon = meta.icon;
                return (
                  <tr key={attempt.id}>
                    <td>
                      <code className="auction__ride" title={attempt.rideId}>
                        {rideTag(attempt.rideId)}
                      </code>
                    </td>
                    <td>
                      <Badge color={meta.color} dot>
                        <Icon size={12} aria-hidden="true" />
                        {meta.label}
                      </Badge>
                    </td>
                    {singleTarget ? null : (
                      <td>{attempt.targetService ?? '—'}</td>
                    )}
                    <td className="auction__reason">
                      {attempt.failureReason ?? '—'}
                    </td>
                    <td>
                      {attempt.rideStatus
                        ? rideStatusLabels[attempt.rideStatus]
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {hasMore ? (
          <button
            type="button"
            className="auction__toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? (
              <>
                Mostrar menos
                <ChevronUp size={14} aria-hidden="true" />
              </>
            ) : (
              <>
                Ver todas as tentativas ({attempts.length})
                <ChevronDown size={14} aria-hidden="true" />
              </>
            )}
          </button>
        ) : null}

        {/* Ausência declarada com forma (§5 assinatura 3): onde o vencedor
            apareceria — honestidade de fronteira de serviço, não dado fabricado. */}
        <div className="auction__ghost">
          <Trophy size={15} aria-hidden="true" />
          <span>
            <strong>Proposta vencedora</strong> — visão do Core (não exposta a
            este spoke).
          </span>
        </div>
      </SdState>
    </SdCard>
  );
}
