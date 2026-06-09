import { useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, MapPin, Radio, RotateCw, Satellite, Users } from 'lucide-react';
import { ServiceHealthStatus } from '@ridefleet/shared';
import { BridgeMark } from '../components/BridgeMark';
import { AmbientLayer } from '../components/home/AmbientLayer';
import { Badge, Button, Card, Skeleton } from '../components/ui';
import { useRide } from '../context/RideContext';
import { healthStatusColor, healthStatusLabels } from '../lib/labels';
import './Home.css';

const TAGLINE =
  'transporte por aplicativo em federação distribuída — quando a frota local lota, a corrida é delegada a um parceiro.';

export function Home() {
  const navigate = useNavigate();
  const { health, connection, loading, activeRide, refresh } = useRide();

  // Estados (§9.2): skeleton enquanto carrega; degradação clara se a saúde
  // não vier. Não fabricamos números — locais/delegadas ficam ocultos até
  // existirem counters reais (M4 / §10.7 / §16.7).
  const isLoading = loading && !health;
  const unavailable = !isLoading && (!health || connection === 'offline');

  const status = health?.status ?? ServiceHealthStatus.DOWN;

  return (
    <div className="home">
      <section className="home-hero">
        <AmbientLayer />

        <div className="home-hero__content">
          <BridgeMark size={72} className="home-hero__mark" />
          <h1 className="home-hero__title">RideBridge</h1>
          <p className="home-hero__tagline">{TAGLINE}</p>

          <div className="home-hero__actions">
            <Button onClick={() => navigate('/solicitar')}>
              <MapPin size={18} aria-hidden="true" />
              Pedir corrida
            </Button>
            <Button variant="ghost" onClick={() => navigate('/federacao')}>
              <Satellite size={18} aria-hidden="true" />
              Painel da Federação
            </Button>
            {activeRide ? (
              <Button variant="secondary" onClick={() => navigate('/acompanhar')}>
                <Radio size={18} aria-hidden="true" />
                Acompanhar corrida
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      <section className="home-snapshot" aria-label="Estado da federação">
        <div className="home-snapshot__head">
          <h2>Estado da federação num relance</h2>
          <span className="home-snapshot__tag">dados reais de /health</span>
        </div>

        {isLoading ? (
          <div className="home-snapshot__grid">
            <Card className="home-stat">
              <Skeleton width={120} height={14} />
              <Skeleton width={90} height={28} />
            </Card>
            <Card className="home-stat">
              <Skeleton width={140} height={14} />
              <Skeleton width={60} height={28} />
            </Card>
          </div>
        ) : unavailable ? (
          <Card className="home-snapshot__error">
            <AlertTriangle size={22} aria-hidden="true" />
            <div className="home-snapshot__error-text">
              <strong>Saúde da federação indisponível</strong>
              <span>Não foi possível ler /health. Verifique se a API está no ar.</span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void refresh()}>
              <RotateCw size={15} aria-hidden="true" />
              Tentar de novo
            </Button>
          </Card>
        ) : (
          <div className="home-snapshot__grid">
            <Card className="home-stat">
              <span className="home-stat__label">
                <Activity size={15} aria-hidden="true" />
                Status do serviço
              </span>
              <span className="home-stat__value">
                <Badge color={healthStatusColor[status]} dot>
                  {healthStatusLabels[status]}
                </Badge>
              </span>
            </Card>

            <Card className="home-stat">
              <span className="home-stat__label">
                <Users size={15} aria-hidden="true" />
                Motoristas disponíveis
              </span>
              <span className="home-stat__value tnum">{health?.availableDrivers ?? 0}</span>
            </Card>
          </div>
        )}
      </section>
    </div>
  );
}
