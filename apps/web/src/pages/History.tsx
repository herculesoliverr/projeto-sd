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
} from 'lucide-react';
import { RideStatus } from '@ridefleet/shared';
import type { CSSProperties } from 'react';
import type { Ride } from '@ridefleet/shared';
import { Badge, Button, Card, EmptyState, Skeleton } from '../components/ui';
import { FleetTag } from '../components/history/FleetTag';
import { SegTabs } from '../components/history/SegTabs';
import { rideStatusColor, rideStatusLabels } from '../lib/labels';
import { useRide } from '../context/RideContext';
import './History.css';

type Filter = 'all' | 'local' | 'delegated';

const PAGE_SIZE = 10;

/** Delegada = veio de OU foi para outro serviço da federação (§6.3). */
function isDelegated(ride: Ride): boolean {
  return Boolean(ride.delegatedFromService || ride.delegatedToService);
}

// Datas/horários a partir do `createdAt` REAL — Intl pt-BR (§6.3 / armadilha).
const dayFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

function formatWhen(iso: string): { day: string; time: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { day: '—', time: '' };
  return { day: dayFmt.format(date), time: timeFmt.format(date) };
}

const EMPTY_BY_FILTER: Record<Filter, { title: string; description: string }> = {
  all: {
    title: 'Nenhuma corrida ainda',
    description: 'Quando você pedir uma corrida, ela aparece aqui com a origem da frota.',
  },
  local: {
    title: 'Nenhuma corrida local ainda',
    description: 'Corridas atendidas pela própria frota RideBridge aparecem aqui.',
  },
  delegated: {
    title: 'Nenhuma corrida delegada ainda',
    description: 'Quando uma corrida for delegada a um parceiro da federação, ela aparece aqui.',
  },
};

function SummaryTile({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="history-tile" style={{ ['--tile-color' as string]: color } as CSSProperties}>
      <span className="history-tile__value tnum">{value}</span>
      <span className="history-tile__label">{label}</span>
    </div>
  );
}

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
    return { completed, inTransit, cancelled, total: rides.length, local, delegated };
  }, [rides]);

  // Mais recentes primeiro, por `createdAt` real.
  const sorted = useMemo(
    () => [...rides].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [rides],
  );

  const filtered = useMemo(() => {
    if (filter === 'all') return sorted;
    if (filter === 'delegated') return sorted.filter(isDelegated);
    return sorted.filter((ride) => !isDelegated(ride));
  }, [sorted, filter]);

  const shown = filtered.slice(0, visible);
  const hasMore = filtered.length > visible;

  function openRide(ride: Ride) {
    setActiveRide(ride);
    navigate('/acompanhar');
  }

  const offline = connection === 'offline';

  return (
    <div className="history">
      <section className="history__list" aria-label="Histórico de corridas">
        <header className="history__head">
          <div className="history__head-title">
            <HistoryIcon size={20} aria-hidden="true" />
            <h1>Histórico de corridas</h1>
          </div>
          <SegTabs
            ariaLabel="Filtrar corridas"
            value={filter}
            onChange={setFilter}
            tabs={[
              { value: 'all', label: 'Todas', count: counts.total },
              { value: 'local', label: 'Locais', count: counts.local },
              { value: 'delegated', label: 'Delegadas', count: counts.delegated },
            ]}
          />
        </header>

        {loading && rides.length === 0 ? (
          <div className="history__skeletons">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="history-row history-row--skeleton">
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
              <strong>Não foi possível carregar o histórico</strong>
              <span>A API parece estar fora do ar. Verifique a conexão e tente de novo.</span>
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
                  <Button onClick={() => navigate('/solicitar')}>Pedir corrida</Button>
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
            <ul className="history__rows">
              {shown.map((ride) => {
                const when = formatWhen(ride.createdAt);
                return (
                  <li key={ride.id}>
                    <Card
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
                          <span className="history-row__pin history-row__pin--a" aria-hidden="true">
                            A
                          </span>
                          <span className="history-row__loc">{ride.origin.label}</span>
                          <ArrowRight className="history-row__arrow" size={15} aria-hidden="true" />
                          <span className="history-row__pin history-row__pin--b" aria-hidden="true">
                            B
                          </span>
                          <span className="history-row__loc">{ride.destination.label}</span>
                        </div>
                        <FleetTag ride={ride} />
                      </div>

                      <div className="history-row__meta">
                        <Badge color={rideStatusColor[ride.status]} dot>
                          {rideStatusLabels[ride.status]}
                        </Badge>
                        <span className="history-row__when tnum">
                          {when.day}
                          {when.time ? ` · ${when.time}` : ''}
                        </span>
                      </div>

                      <ChevronRight className="history-row__chev" size={18} aria-hidden="true" />
                    </Card>
                  </li>
                );
              })}
            </ul>

            {hasMore ? (
              <div className="history__more">
                <Button variant="ghost" onClick={() => setVisible((value) => value + PAGE_SIZE)}>
                  Carregar mais ({filtered.length - visible} restantes)
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <aside className="history__side" aria-label="Resumo">
        <Card className="history-summary">
          <h2 className="history-summary__title">Resumo</h2>
          <div className="history-summary__tiles">
            <SummaryTile label="Concluídas" value={counts.completed} color="var(--success)" />
            <SummaryTile label="Em trânsito" value={counts.inTransit} color="var(--bridge-orange)" />
            <SummaryTile label="Canceladas" value={counts.cancelled} color="var(--danger)" />
            <SummaryTile label="Total" value={counts.total} color="var(--graphite)" />
          </div>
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
              Cada corrida mostra de qual frota veio o motorista. Veja saúde, leilão e delegação ao vivo.
            </span>
            <Button variant="ghost" size="sm" onClick={() => navigate('/federacao')}>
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
