import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  History as HistoryIcon,
  Navigation,
  RotateCw,
  Satellite,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import type { CSSProperties } from 'react';
import type { Ride } from '@ridefleet/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PillSelect,
  Skeleton,
} from '../components/ui';
import { FleetTag } from '../components/history/FleetTag';
import {
  delegationInfo,
  rideStatusColor,
  rideStatusLabels,
} from '../lib/labels';
import { useRide } from '../context/RideContext';
import './History.css';

type Filter = 'all' | 'local' | 'delegated';

const PAGE_SIZE = 10;

/** Delegada = veio de OU foi para outro serviço da federação (§6.3). */
function isDelegated(ride: Ride): boolean {
  return Boolean(ride.delegatedFromService || ride.delegatedToService);
}

// Datas/horários a partir do `createdAt` REAL — Intl pt-BR (§6.3 / armadilha).
const dayFmt = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
});
const timeFmt = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
});

function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : timeFmt.format(date);
}

/** Chave de calendário local (YYYY-MM-DD) — agrupa por DIA, não por 24h. */
function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

type DayGroup = {
  key: string;
  label: string;
  isToday: boolean;
  rides: Ride[];
};

/**
 * Agrupa corridas (já ordenadas, mais recentes primeiro) por dia de calendário —
 * âncora temporal que dá ritmo à lista (§6 P1). Rótulo relativo: Hoje/Ontem/data.
 */
function groupByDay(rides: Ride[]): DayGroup[] {
  const now = new Date();
  const todayKey = dayKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = dayKey(yesterday);

  const groups: DayGroup[] = [];
  const byKey = new Map<string, DayGroup>();
  for (const ride of rides) {
    const date = new Date(ride.createdAt);
    const invalid = Number.isNaN(date.getTime());
    const key = invalid ? 'unknown' : dayKey(date);
    let group = byKey.get(key);
    if (!group) {
      const label = invalid
        ? 'Data desconhecida'
        : key === todayKey
          ? `Hoje · ${dayFmt.format(date)}`
          : key === yesterdayKey
            ? `Ontem · ${dayFmt.format(date)}`
            : dayFmt.format(date);
      group = { key, label, isToday: key === todayKey, rides: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.rides.push(ride);
  }
  return groups;
}

const EMPTY_BY_FILTER: Record<Filter, { title: string; description: string }> =
  {
    all: {
      title: 'Nenhuma corrida ainda',
      description:
        'Quando você pedir uma corrida, ela aparece aqui com a origem da frota.',
    },
    local: {
      title: 'Nenhuma corrida local ainda',
      description:
        'Corridas atendidas pela própria frota RideBridge aparecem aqui.',
    },
    delegated: {
      title: 'Nenhuma corrida delegada ainda',
      description:
        'Quando uma corrida for delegada a um parceiro da federação, ela aparece aqui.',
    },
  };

export function History() {
  const navigate = useNavigate();
  const { rides, loading, connection, setActiveRide, refresh } = useRide();

  const [filter, setFilter] = useState<Filter>('all');
  const [visible, setVisible] = useState(PAGE_SIZE);

  // "Carregar mais" reinicia ao trocar de categoria (§6.3).
  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [filter]);

  // Contagens REAIS derivadas de `rides` — têm de bater com os dados (§10.7).
  const counts = useMemo(() => {
    let completed = 0;
    let inTransit = 0;
    let cancelled = 0;
    let local = 0;
    let delegated = 0;
    for (const ride of rides) {
      if (ride.status === RideStatus.COMPLETED) completed += 1;
      if (ride.status === RideStatus.IN_TRANSIT) inTransit += 1;
      if (ride.status === RideStatus.CANCELLED) cancelled += 1;
      if (isDelegated(ride)) delegated += 1;
      else local += 1;
    }
    return {
      completed,
      inTransit,
      cancelled,
      total: rides.length,
      local,
      delegated,
    };
  }, [rides]);

  // Mais recentes primeiro, por `createdAt` real.
  const sorted = useMemo(
    () =>
      [...rides].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
    [rides],
  );

  const filtered = useMemo(() => {
    if (filter === 'all') return sorted;
    if (filter === 'delegated') return sorted.filter(isDelegated);
    return sorted.filter((ride) => !isDelegated(ride));
  }, [sorted, filter]);

  const shown = filtered.slice(0, visible);
  const hasMore = filtered.length > visible;
  const groups = useMemo(() => groupByDay(shown), [shown]);

  function openRide(ride: Ride) {
    setActiveRide(ride);
    navigate('/acompanhar');
  }

  const offline = connection === 'offline';

  // Barra de composição honesta do Resumo (§6 P1): segmentos proporcionais ao
  // total REAL. "Outras" cobre o resto (solicitada/confirmada/delegada/falhou)
  // para a barra nunca mentir a proporção.
  const others = Math.max(
    0,
    counts.total - counts.completed - counts.inTransit - counts.cancelled,
  );
  const compositionSegments = [
    {
      key: 'completed',
      label: 'Concluídas',
      value: counts.completed,
      color: 'var(--success)',
    },
    {
      key: 'transit',
      label: 'Em trânsito',
      value: counts.inTransit,
      color: 'var(--bridge-orange)',
    },
    {
      key: 'cancelled',
      label: 'Canceladas',
      value: counts.cancelled,
      color: 'var(--danger)',
    },
    {
      key: 'others',
      label: 'Outras',
      value: others,
      color: 'var(--border-strong)',
    },
  ];
  const compositionTotal = counts.total || 1;

  return (
    <div className="history">
      <section className="history__list" aria-label="Histórico de corridas">
        <header className="history__head">
          <div className="history__head-title">
            <HistoryIcon size={20} aria-hidden="true" />
            <h1>Histórico de corridas</h1>
          </div>
          <PillSelect
            ariaLabel="Filtrar corridas"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Todas', count: counts.total },
              { value: 'local', label: 'Locais', count: counts.local },
              {
                value: 'delegated',
                label: 'Delegadas',
                count: counts.delegated,
              },
            ]}
          />
        </header>

        {/* Offline com lista cacheada (§6 P2): faixa não-bloqueante, sem derrubar a lista. */}
        {offline && rides.length > 0 ? (
          <div className="history__stale" role="status">
            <WifiOff size={14} aria-hidden="true" />
            <span>Offline — mostrando o último histórico carregado.</span>
            <button
              type="button"
              className="history__stale-btn"
              onClick={() => void refresh()}
            >
              Atualizar
            </button>
          </div>
        ) : null}

        {loading && rides.length === 0 ? (
          <div className="history__skeletons">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="history-row--skeleton">
                <div className="history-row__main">
                  <Skeleton width="70%" height={16} />
                  <Skeleton width={140} height={20} />
                </div>
                <Skeleton width={96} height={24} />
              </Card>
            ))}
          </div>
        ) : rides.length === 0 && offline ? (
          <Card className="history__error">
            <AlertTriangle size={22} aria-hidden="true" />
            <div className="history__error-text">
              <strong>Não foi possível atualizar o histórico</strong>
              <span>
                A API não respondeu. Verifique a conexão e tente de novo.
              </span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void refresh()}>
              <RotateCw size={15} aria-hidden="true" />
              Tentar de novo
            </Button>
          </Card>
        ) : shown.length === 0 ? (
          <Card>
            <EmptyState
              icon={HistoryIcon}
              title={EMPTY_BY_FILTER[filter].title}
              description={EMPTY_BY_FILTER[filter].description}
              action={
                filter === 'all' ? (
                  <Button onClick={() => navigate('/solicitar')}>
                    Pedir corrida
                  </Button>
                ) : (
                  <Button variant="ghost" onClick={() => setFilter('all')}>
                    Ver todas
                  </Button>
                )
              }
            />
          </Card>
        ) : (
          <>
            {/* Timeline agrupada por dia (§6 P1): cabeçalho sticky + linhas densas
                dentro de UM card por grupo — sem cartão clonado por item. */}
            <ul className="history__days">
              {groups.map((group) => (
                <li
                  key={group.key}
                  className={[
                    'history-day',
                    group.isToday ? 'history-day--today' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <h3 className="history-day__label">{group.label}</h3>
                  <ul className="history-day__rows">
                    {group.rides.map((ride) => {
                      const info = delegationInfo(ride);
                      const time = formatTime(ride.createdAt);
                      return (
                        <li key={ride.id}>
                          <div
                            className="history-row"
                            role="button"
                            tabIndex={0}
                            onClick={() => openRide(ride)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                openRide(ride);
                              }
                            }}
                          >
                            <div className="history-row__main">
                              <div className="history-row__route">
                                {/* Pin A herda a cor da frota (§6 assinatura 2):
                                    a federação fica visível na geometria — o
                                    FleetTag textual segue como sinal redundante. */}
                                <span
                                  className="history-row__pin history-row__pin--a"
                                  style={
                                    {
                                      ['--fleet-color' as string]: info.color,
                                    } as CSSProperties
                                  }
                                  aria-hidden="true"
                                >
                                  A
                                </span>
                                <span className="history-row__loc">
                                  {ride.origin.label}
                                </span>
                                <ArrowRight
                                  className="history-row__arrow"
                                  size={15}
                                  aria-hidden="true"
                                />
                                <span
                                  className="history-row__pin history-row__pin--b"
                                  aria-hidden="true"
                                >
                                  B
                                </span>
                                <span className="history-row__loc history-row__loc--dest">
                                  {ride.destination.label}
                                </span>
                              </div>
                              <FleetTag ride={ride} />
                            </div>

                            <div className="history-row__meta">
                              <Badge color={rideStatusColor[ride.status]} dot>
                                {rideStatusLabels[ride.status]}
                              </Badge>
                              {time ? (
                                <span className="history-row__when tnum">
                                  {time}
                                </span>
                              ) : null}
                            </div>

                            <ChevronRight
                              className="history-row__chev"
                              size={18}
                              aria-hidden="true"
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>

            {hasMore ? (
              <div className="history__more">
                <span className="history__more-count tnum">
                  Mostrando {shown.length} de {filtered.length}
                </span>
                <Button
                  variant="ghost"
                  onClick={() => setVisible((value) => value + PAGE_SIZE)}
                >
                  Carregar mais
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <aside className="history__side" aria-label="Resumo">
        <Card className="history-summary">
          <h2 className="history-summary__title">Resumo</h2>

          {/* Barra de composição honesta (§6 P1): um único número dominante (Total)
              + proporção Concluídas/Em trânsito/Canceladas numa barra só. */}
          <p className="history-summary__total">
            <span className="history-summary__total-num tnum">
              {counts.total}
            </span>
            <span className="history-summary__total-label">
              {counts.total === 1 ? 'corrida' : 'corridas'}
            </span>
          </p>

          <div
            className="history-summary__bar"
            role="img"
            aria-label={`Composição: ${counts.completed} concluídas, ${counts.inTransit} em trânsito, ${counts.cancelled} canceladas, ${others} outras`}
          >
            {compositionSegments
              .filter((seg) => seg.value > 0)
              .map((seg) => (
                <span
                  key={seg.key}
                  className="history-summary__bar-seg"
                  style={{
                    width: `${(seg.value / compositionTotal) * 100}%`,
                    background: seg.color,
                  }}
                />
              ))}
          </div>

          <ul className="history-summary__legend">
            {compositionSegments.map((seg) => (
              <li
                key={seg.key}
                style={
                  { ['--seg-color' as string]: seg.color } as CSSProperties
                }
              >
                <span
                  className="history-summary__legend-dot"
                  aria-hidden="true"
                />
                <span className="history-summary__legend-num tnum">
                  {seg.value}
                </span>
                {seg.label}
              </li>
            ))}
          </ul>

          <p className="history-summary__note">
            <CheckCircle2 size={13} aria-hidden="true" />
            Contagens reais de <code>GET /api/rides</code>.
          </p>
        </Card>

        <Card className="history-transparency">
          <span className="history-transparency__icon" aria-hidden="true">
            <ShieldCheck size={20} />
          </span>
          <div className="history-transparency__body">
            <strong>Transparência da federação</strong>
            <span>
              Cada corrida mostra de qual frota veio o motorista. Veja saúde,
              leilão e delegação ao vivo.
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/federacao')}
            >
              <Satellite size={15} aria-hidden="true" />
              Abrir Federação
            </Button>
          </div>
        </Card>

        <p className="history-side__legend">
          <Navigation size={12} aria-hidden="true" />
          Clique em uma corrida para acompanhá-la no mapa.
        </p>
      </aside>
    </div>
  );
}
