import { useState } from 'react';
import { GitBranch } from 'lucide-react';
import { useRide } from '../../context/RideContext';
import { api } from '../../api';
import { useApiResource } from '../../lib/useApiResource';
import { SdCard } from './SdCard';
import { SdState } from './SdState';
import type { RideCausalAuditView } from '@ridefleet/shared';

/**
 * §7.2 follow-up — Log causal cross-serviço (GAP-4 / C-FE-01).
 *
 * Consome `GET /api/federation/rides/:uuid/audit` e renderiza a timeline
 * mesclada: eventos do Core (`coreEvents`) + nossa timeline local (`localEvents`),
 * ordenados por `logicalTimestamp` crescente. Cada evento mostra `serviceId`
 * (origem), `L{n}` (relógio de Lamport), `eventType` e `payload` resumido.
 * Degrada graciosamente quando o Core está indisponível (`coreAvailable=false`).
 */

type MergedEvent = {
  key: string;
  source: 'core' | 'local';
  serviceId: string;
  logicalTimestamp: number;
  eventType: string;
  payload?: Record<string, unknown> | string | null;
};

function mergeEvents(audit: RideCausalAuditView): MergedEvent[] {
  const merged: MergedEvent[] = [
    ...audit.coreEvents.map((e, i) => ({
      key: `core-${i}-${e.logicalTimestamp}`,
      source: 'core' as const,
      serviceId: e.serviceId,
      logicalTimestamp: e.logicalTimestamp,
      eventType: e.eventType,
      payload: e.payload,
    })),
    ...audit.localEvents.map((e) => ({
      key: `local-${e.id}`,
      source: 'local' as const,
      serviceId: e.serviceOrigin,
      logicalTimestamp: Number(e.logicalTimestamp ?? 0),
      eventType: e.event,
      payload: e.nextStatus ? `→ ${e.nextStatus}` : null,
    })),
  ];
  return merged.sort((a, b) => a.logicalTimestamp - b.logicalTimestamp);
}

function payloadSummary(payload: MergedEvent['payload']): string {
  if (!payload) return '';
  if (typeof payload === 'string') return payload;
  const entries = Object.entries(payload)
    .slice(0, 3)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(' ');
  return entries;
}

export function CausalAuditPanel() {
  const { activeRide, rides } = useRide();

  const suggestedUuid =
    (activeRide?.delegatedToService && activeRide.id
      ? activeRide.id
      : rides.find((r) => r.delegatedFromService || r.delegatedToService)
          ?.id) ?? '';

  const [inputUuid, setInputUuid] = useState('');
  const [selectedUuid, setSelectedUuid] = useState('');

  const uuidToFetch = selectedUuid || suggestedUuid;

  const { data, loading, error, reload } = useApiResource(
    () =>
      uuidToFetch ? api.getRideCausalAudit(uuidToFetch) : Promise.resolve(null),
    [uuidToFetch],
  );

  const events = data ? mergeEvents(data) : [];

  return (
    <SdCard
      icon={GitBranch}
      title="Log causal cross-serviço"
      req="REQ 5 / GAP-4"
      real
    >
      <p className="lamport__hint">
        Eventos do Core + timeline local mesclados por{' '}
        <strong>relógio de Lamport</strong> — reconstrói o{' '}
        <code>happened-before</code> entre serviços.
      </p>

      <div className="causal-audit__selector">
        <input
          type="text"
          className="causal-audit__input"
          placeholder={
            suggestedUuid
              ? `UUID sugerido: ${suggestedUuid.slice(0, 8)}…`
              : 'UUID da corrida (Core)'
          }
          value={inputUuid}
          onChange={(e) => setInputUuid(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && inputUuid.trim()) {
              setSelectedUuid(inputUuid.trim());
            }
          }}
        />
        <button
          type="button"
          className="causal-audit__btn"
          onClick={() => {
            const uuid = inputUuid.trim() || suggestedUuid;
            if (uuid) setSelectedUuid(uuid);
          }}
          disabled={!inputUuid.trim() && !suggestedUuid}
        >
          Buscar
        </button>
      </div>

      {!uuidToFetch ? (
        <SdState
          loading={false}
          error={null}
          empty
          emptyLabel="Informe o UUID de uma corrida para ver o log causal."
        >
          {null}
        </SdState>
      ) : (
        <SdState
          loading={loading}
          error={error}
          empty={events.length === 0 && !loading}
          emptyLabel="Nenhum evento encontrado para este UUID."
          onRetry={reload}
        >
          {data && !data.coreAvailable && (
            <p className="causal-audit__warn">
              Core indisponível — exibindo apenas timeline local.
            </p>
          )}
          <ol className="lamport">
            {events.map((evt) => (
              <li
                key={evt.key}
                className={`lamport__row causal-audit__row--${evt.source}`}
              >
                <span
                  className="lamport__clock tnum"
                  title="Relógio de Lamport"
                  aria-label={`L${evt.logicalTimestamp}`}
                >
                  {`L${evt.logicalTimestamp}`}
                </span>
                <span className="lamport__line" aria-hidden="true">
                  <span className="lamport__dot" />
                </span>
                <div className="lamport__body">
                  <div className="lamport__top">
                    <code className="lamport__event">{evt.eventType}</code>
                    <span
                      className={`lamport__origin causal-audit__origin--${evt.source}`}
                    >
                      {evt.serviceId}
                    </span>
                  </div>
                  {evt.payload ? (
                    <div className="lamport__transition">
                      <span className="causal-audit__payload">
                        {payloadSummary(evt.payload)}
                      </span>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </SdState>
      )}
    </SdCard>
  );
}
