import { NavLink, useNavigate } from 'react-router-dom';
import { Flag, History, MapPin, Radio, Satellite, UserRound } from 'lucide-react';
import { ServiceHealthStatus } from '@ridefleet/shared';
import { useRide } from '../context/RideContext';
import { healthStatusColor, healthStatusLabels } from '../lib/labels';
import { BridgeMark } from './BridgeMark';
import { ConnectionIndicator } from './ConnectionIndicator';

const NAV_ITEMS = [
  { to: '/', label: 'Início', icon: Flag, end: true },
  { to: '/solicitar', label: 'Solicitar', icon: MapPin, end: false },
  { to: '/acompanhar', label: 'Acompanhar', icon: Radio, end: false },
  { to: '/historico', label: 'Histórico', icon: History, end: false },
  { to: '/federacao', label: 'Federação', icon: Satellite, end: false },
];

export function AppHeader() {
  const { health, drivers } = useRide();
  const navigate = useNavigate();

  const status = health?.status ?? ServiceHealthStatus.DOWN;
  const availableDrivers =
    health?.availableDrivers ??
    drivers.filter((driver) => driver.availability === 'AVAILABLE').length;

  return (
    <header className="app-header">
      <NavLink to="/" className="app-brand" aria-label="RideBridge — início">
        <BridgeMark size={28} />
        <span>RideBridge</span>
      </NavLink>

      <nav className="app-nav" aria-label="Navegação principal">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `app-nav__link${isActive ? ' is-active' : ''}`
            }
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </NavLink>
        ))}
      </nav>

      <ConnectionIndicator />

      <button
        type="button"
        className="health-pill"
        style={{ ['--health-color' as string]: healthStatusColor[status] }}
        onClick={() => navigate('/federacao')}
        aria-label={`Federação ${healthStatusLabels[status]} · ${availableDrivers} motoristas livres`}
        title="Abrir Painel da Federação"
      >
        <span className="health-pill__status">
          <span className="health-pill__dot" aria-hidden="true" />
          {healthStatusLabels[status]}
        </span>
        <span className="health-pill__sep" aria-hidden="true" />
        <span className="health-pill__drivers">
          <UserRound size={14} aria-hidden="true" />
          <strong className="tnum">{availableDrivers}</strong> livres
        </span>
      </button>
    </header>
  );
}
