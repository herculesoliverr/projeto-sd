import { Radio, RefreshCw, WifiOff } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useRide } from '../context/RideContext';
import type { ConnectionMode } from '../context/RideContext';

/** Cor + ÍCONE + rótulo por modo de conexão (nunca cor sozinha, §9.3). */
const CONN_META: Record<
  ConnectionMode,
  {
    label: string;
    title: string;
    color: string;
    icon: LucideIcon;
    live?: boolean;
  }
> = {
  websocket: {
    label: 'Tempo real',
    title: 'Conectado por WebSocket — atualizações empurradas em tempo real.',
    color: 'var(--success)',
    icon: Radio,
    live: true,
  },
  polling: {
    label: 'Periódico',
    title:
      'WebSocket indisponível — atualizando por polling a cada ~2,5s (fallback).',
    color: 'var(--amber)',
    icon: RefreshCw,
  },
  offline: {
    label: 'Offline',
    title: 'Sem conexão com a API.',
    color: 'var(--danger)',
    icon: WifiOff,
  },
};

/**
 * Indicador discreto de conexão (§8 / T-FE8): WebSocket (tempo real) vs. polling
 * (fallback) vs. offline. Lê o `connection` derivado do `RideContext` — que já
 * combina o estado do socket com a saúde da API — então reflete a degradação
 * automática sem o componente saber dos detalhes.
 */
export function ConnectionIndicator() {
  const { connection } = useRide();
  const meta = CONN_META[connection];
  const Icon = meta.icon;

  return (
    <span
      className={`conn-indicator conn-indicator--${connection}`}
      style={{ ['--conn-color' as string]: meta.color }}
      role="status"
      title={meta.title}
      aria-label={meta.title}
    >
      <Icon
        size={13}
        aria-hidden="true"
        className={
          meta.live ? 'conn-indicator__icon is-live' : 'conn-indicator__icon'
        }
      />
      <span className="conn-indicator__label">{meta.label}</span>
    </span>
  );
}
