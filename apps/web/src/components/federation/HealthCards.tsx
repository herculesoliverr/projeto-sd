import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Clock3,
  Hourglass,
  RotateCw,
  UserRound,
  XCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ServiceHealthStatus } from '@ridefleet/shared';
import type { HealthResponse } from '@ridefleet/shared';
import type { CSSProperties } from 'react';
import { Badge, Button, Card, Skeleton } from '../ui';
import { healthStatusColor, healthStatusLabels } from '../../lib/labels';

type HealthCardsProps = {
  health: HealthResponse | null;
  loading: boolean;
  offline: boolean;
  onRetry: () => void;
};

/** Ícone do semáforo por status — cor + ÍCONE, nunca cor sozinha (§9.3). */
const STATUS_ICON: Record<ServiceHealthStatus, LucideIcon> = {
  [ServiceHealthStatus.UP]: CheckCircle2,
  [ServiceHealthStatus.DEGRADED]: AlertTriangle,
  [ServiceHealthStatus.DOWN]: XCircle,
};

function Kpi({
  icon: Icon,
  label,
  value,
  unit,
  color,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  unit?: string;
  color: string;
}) {
  return (
    <Card className="fed-kpi" style={{ ['--kpi-color' as string]: color } as CSSProperties}>
      <span className="fed-kpi__icon" aria-hidden="true">
        <Icon size={18} />
      </span>
      <div className="fed-kpi__body">
        <span className="fed-kpi__label">{label}</span>
        <span className="fed-kpi__value tnum">
          {value}
          {unit ? <span className="fed-kpi__unit">{unit}</span> : null}
        </span>
      </div>
    </Card>
  );
}

/**
 * KPIs de saúde da Federação (§7.1 [REAL]) — tudo de `/health`.
 * Status com semáforo (cor + ícone), motoristas livres, latência média e filas.
 * Counters de domínio "locais vs delegadas" (M4/T-BE5) são OMITIDOS — não fabricar (§10.7).
 */
export function HealthCards({ health, loading, offline, onRetry }: HealthCardsProps) {
  if (loading && !health) {
    return (
      <div className="fed-health">
        {Array.from({ length: 5 }).map((_, i) => (
          <Card key={i} className="fed-kpi">
            <Skeleton width={40} height={40} />
            <div className="fed-kpi__body">
              <Skeleton width="60%" height={12} />
              <Skeleton width={48} height={22} />
            </div>
          </Card>
        ))}
      </div>
    );
  }

  if (!health || offline) {
    return (
      <Card className="fed-health__error">
        <AlertTriangle size={22} aria-hidden="true" />
        <div className="fed-health__error-text">
          <strong>Não foi possível ler a saúde do serviço</strong>
          <span>
            <code>GET /health</code> não respondeu. Verifique a API e tente de novo.
          </span>
        </div>
        <Button variant="ghost" size="sm" onClick={onRetry}>
          <RotateCw size={15} aria-hidden="true" />
          Tentar de novo
        </Button>
      </Card>
    );
  }

  const StatusIcon = STATUS_ICON[health.status];
  const statusColor = healthStatusColor[health.status];

  return (
    <div className="fed-health">
      <Card
        className="fed-kpi fed-kpi--status"
        style={{ ['--kpi-color' as string]: statusColor } as CSSProperties}
      >
        <span className="fed-kpi__icon" aria-hidden="true">
          <StatusIcon size={18} />
        </span>
        <div className="fed-kpi__body">
          <span className="fed-kpi__label">Status do serviço</span>
          <Badge color={statusColor} dot>
            {healthStatusLabels[health.status]}
          </Badge>
        </div>
      </Card>

      <Kpi
        icon={UserRound}
        label="Motoristas livres"
        value={health.availableDrivers}
        color="var(--bridge-orange)"
      />
      <Kpi
        icon={Clock3}
        label="Latência média"
        value={Math.round(health.recentAverageLatencyMs)}
        unit="ms"
        color="var(--urban-teal)"
      />
      <Kpi
        icon={ArrowDownToLine}
        label="Fila de entrada"
        value={health.inboundQueueSize}
        color="var(--info)"
      />
      <Kpi
        icon={ArrowUpFromLine}
        label="Fila de saída"
        value={health.outboundQueueSize}
        color="var(--amber)"
      />
      <Kpi
        icon={Hourglass}
        label="Corridas pendentes"
        value={health.pendingRideQueueSize}
        color="var(--graphite)"
      />

      <p className="fed-health__legend">
        <Activity size={13} aria-hidden="true" />
        Dados reais de <code>GET /health</code>.
      </p>
    </div>
  );
}
