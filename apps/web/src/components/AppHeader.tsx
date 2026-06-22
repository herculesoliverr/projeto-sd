import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Clock,
  House,
  Navigation,
  Route,
  UserRound,
} from 'lucide-react';
import { ServiceHealthStatus } from '@ridefleet/shared';
import { useRide } from '../context/RideContext';
import { healthStatusColor, healthStatusLabels } from '../lib/labels';
import { BridgeMark } from './BridgeMark';
import { ConnectionIndicator } from './ConnectionIndicator';

const NAV_ITEMS = [
  { to: '/', label: 'Início', icon: House, end: true },
  { to: '/solicitar', label: 'Solicitar', icon: Navigation, end: false },
  { to: '/acompanhar', label: 'Acompanhar', icon: Route, end: false },
  { to: '/historico', label: 'Histórico', icon: Clock, end: false },
  { to: '/federacao', label: 'Federação', icon: Activity, end: false },
];

/** Classe da pill de status (Operacional/Degradado/Indisponível) — §7.1. */
const STATUS_PILL_CLASS: Record<ServiceHealthStatus, string> = {
  [ServiceHealthStatus.UP]: 'is-up',
  [ServiceHealthStatus.DEGRADED]: 'is-degraded',
  [ServiceHealthStatus.DOWN]: 'is-down',
};

export function AppHeader() {
  const { health, drivers } = useRide();
  const navigate = useNavigate();
  const location = useLocation();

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

      <span className="app-header__spacer" />

      {/* Navegação compacta (≤1060px) — substitui a nav desktop (§9.3). */}
      <select
        className="app-navmobile"
        value={location.pathname}
        onChange={(event) => navigate(event.target.value)}
        aria-label="Navegação"
      >
        {NAV_ITEMS.map(({ to, label }) => (
          <option key={to} value={to}>
            {label}
          </option>
        ))}
      </select>

      {/* Cluster de status (§5 / §8) — conexão real, saúde [REAL], frota livre. */}
      <div className="app-statpills">
        <ConnectionIndicator />

        <button
          type="button"
          className={`app-spill app-spill--status ${STATUS_PILL_CLASS[status]}`}
          style={{ ['--health-color' as string]: healthStatusColor[status] }}
          onClick={() => navigate('/federacao')}
          title="Abrir Painel da Federação"
        >
          <span className="app-spill__dot" aria-hidden="true" />
          {healthStatusLabels[status]}
        </button>

        <span
          className="app-spill app-spill--free"
          aria-label={`${availableDrivers} motoristas livres`}
        >
          <UserRound size={14} aria-hidden="true" />
          <strong className="tnum">{availableDrivers}</strong> livres
        </span>
      </div>
    </header>
  );
}
