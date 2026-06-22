import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CarFront,
  ChevronRight,
  GitFork,
  MapPin,
  RadioTower,
  Users,
} from 'lucide-react';
import { ServiceHealthStatus } from '@ridefleet/shared';
import { AmbientLayer } from '../components/home/AmbientLayer';
import { Showcase } from '../components/home/Showcase';
import { Button } from '../components/ui';
import { useRide } from '../context/RideContext';
import {
  healthStatusColor,
  healthStatusLabels,
  rideStatusLabels,
} from '../lib/labels';
import './Home.css';

const TAGLINE =
  'O RideBridge conecta frotas locais e parceiras para garantir que sua corrida nunca pare. Se não houver motoristas disponíveis na sua região, delegamos automaticamente para frotas parceiras e você acompanha tudo em tempo real.';

export function Home() {
  const navigate = useNavigate();
  const { health, loading, activeRide, drivers, refresh } = useRide();

  // Valores ao vivo (§10.7) — nunca fabricamos números. Enquanto /health não
  // chega, caímos para a contagem local de motoristas e status DOWN explícito.
  const isLoading = loading && !health;
  const status = health?.status ?? ServiceHealthStatus.DOWN;
  const availableDrivers =
    health?.availableDrivers ??
    drivers.filter((driver) => driver.availability === 'AVAILABLE').length;

  return (
    <div className="home">
      <AmbientLayer />

      <div className="home-inner">
        <div className="hero2">
          <div className="hero-l">
            <span className="hero-badge">
              <RadioTower size={15} strokeWidth={2.2} aria-hidden="true" />
              Transporte federado em tempo real
            </span>

            <h1>
              Quando a frota local lota,
              <br />
              <span className="accent">a corrida continua.</span>
            </h1>

            <p className="hero-tag">{TAGLINE}</p>

            {/* Reafirmação da promessa em estado degradado/0-livres (§2 P1): o hero
                reconcilia "a corrida continua" com a realidade — não é alerta de erro. */}
            {availableDrivers === 0 && status !== ServiceHealthStatus.UP ? (
              <p className="hero-reassure">
                <GitFork size={15} aria-hidden="true" />
                Frota local sem carros livres agora — sua corrida é delegada a
                um parceiro automaticamente.
              </p>
            ) : null}

            <div className="hero-ctas">
              <Button size="lg" onClick={() => navigate('/solicitar')}>
                <MapPin size={18} aria-hidden="true" />
                Pedir corrida
              </Button>
              <Button
                size="lg"
                variant="ghost"
                onClick={() => navigate('/federacao')}
              >
                <GitFork size={18} aria-hidden="true" />
                Ver painel da federação
              </Button>
            </div>

            {/* Vitais reais da federação (§7.1) — complementam (não repetem) o
                header: latência, fila de corridas e profundidade de delegação. */}
            <div className="hero-ind">
              {health ? (
                <>
                  <span className="hero-ind__item">
                    <span
                      className="hero-ind__dot"
                      style={{ ['--dot' as string]: 'var(--urban-teal)' }}
                      aria-hidden="true"
                    />
                    Latência{' '}
                    <span className="tnum">
                      {health.recentAverageLatencyMs}
                    </span>{' '}
                    ms
                  </span>
                  <span className="hero-ind__sep" aria-hidden="true" />
                  <span className="hero-ind__item">
                    <span
                      className="hero-ind__dot"
                      style={{ ['--dot' as string]: 'var(--urban-teal)' }}
                      aria-hidden="true"
                    />
                    <span className="tnum">{health.pendingRideQueueSize}</span>{' '}
                    na fila
                  </span>
                  <span className="hero-ind__sep" aria-hidden="true" />
                  <span className="hero-ind__item">
                    <span
                      className="hero-ind__dot"
                      style={{ ['--dot' as string]: 'var(--urban-teal)' }}
                      aria-hidden="true"
                    />
                    <span className="tnum">
                      {health.inboundQueueSize + health.outboundQueueSize}
                    </span>{' '}
                    em delegação
                  </span>
                </>
              ) : isLoading ? (
                <span className="hero-ind__item">
                  <span
                    className="hero-ind__dot hero-ind__dot--pulse"
                    style={{ ['--dot' as string]: 'var(--muted)' }}
                    aria-hidden="true"
                  />
                  Conectando à federação…
                </span>
              ) : (
                // Fallback com recuperação (§2 P2): ícone âmbar + retry funcional.
                <span className="hero-ind__item">
                  <AlertTriangle
                    size={14}
                    className="hero-ind__warn"
                    aria-hidden="true"
                  />
                  Dados da federação indisponíveis
                  <button
                    type="button"
                    className="hero-ind__retry"
                    onClick={() => void refresh()}
                  >
                    Tentar novamente
                  </button>
                </span>
              )}
            </div>
          </div>

          <Showcase />
        </div>

        <div className="home-cards">
          <button
            type="button"
            className="hcard"
            onClick={() => navigate('/federacao')}
          >
            <span className="hc-ic hc-ic--teal">
              <Activity size={22} aria-hidden="true" />
            </span>
            <span className="hc-body">
              <span className="hc-title">Status do serviço</span>
              <span
                className="hc-badge"
                style={{
                  ['--badge-color' as string]: healthStatusColor[status],
                }}
              >
                <span className="hc-badge__dot" aria-hidden="true" />
                {isLoading ? 'Verificando…' : healthStatusLabels[status]}
              </span>
              <span className="hc-text">
                {status === ServiceHealthStatus.UP
                  ? 'Todos os sistemas funcionando normalmente.'
                  : status === ServiceHealthStatus.DEGRADED
                    ? 'Operando com capacidade reduzida.'
                    : 'Não foi possível confirmar a saúde da federação.'}
              </span>
            </span>
            <span className="hc-chev" aria-hidden="true">
              <ChevronRight size={20} />
            </span>
          </button>

          <button
            type="button"
            className="hcard"
            onClick={() => navigate('/federacao')}
          >
            <span className="hc-ic hc-ic--orange">
              <Users size={22} aria-hidden="true" />
            </span>
            <span className="hc-body">
              <span className="hc-title">Motoristas disponíveis</span>
              <span
                className="hc-num tnum"
                style={
                  availableDrivers === 0 ? { color: 'var(--amber)' } : undefined
                }
              >
                {availableDrivers}
              </span>
              <span className="hc-text">
                {availableDrivers === 0
                  ? 'Sem motoristas livres — novas corridas são delegadas a parceiros.'
                  : availableDrivers === 1
                    ? '1 motorista livre no momento na rede federada.'
                    : `${availableDrivers} motoristas livres no momento na rede federada.`}
              </span>
            </span>
            <span className="hc-chev" aria-hidden="true">
              <ChevronRight size={20} />
            </span>
          </button>

          {activeRide ? (
            <button
              type="button"
              className="hcard"
              onClick={() => navigate('/acompanhar')}
            >
              <span className="hc-ic hc-ic--blue">
                <CarFront size={22} aria-hidden="true" />
              </span>
              <span className="hc-body">
                <span className="hc-title">Corrida ativa</span>
                <span className="hc-main">
                  {rideStatusLabels[activeRide.status]}
                </span>
                <span className="hc-text">
                  {activeRide.etaMinutes != null &&
                  activeRide.etaMinutes > 0 ? (
                    <>
                      Previsão de chegada: <b>{activeRide.etaMinutes} min</b>.
                    </>
                  ) : (
                    'Acompanhe os eventos da corrida em tempo real.'
                  )}
                </span>
              </span>
              <span className="hc-chev" aria-hidden="true">
                <ChevronRight size={20} />
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="hcard"
              onClick={() => navigate('/solicitar')}
            >
              <span className="hc-ic hc-ic--blue">
                <CarFront size={22} aria-hidden="true" />
              </span>
              <span className="hc-body">
                <span className="hc-title">Corrida ativa</span>
                <span className="hc-main">Nenhuma no momento</span>
                <span className="hc-text">
                  Peça uma corrida e acompanhe a delegação em tempo real.
                </span>
              </span>
              <span className="hc-chev" aria-hidden="true">
                <ChevronRight size={20} />
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
