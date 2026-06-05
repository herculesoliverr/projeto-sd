import { Clock } from 'lucide-react';

type EtaPillProps = {
  /**
   * Minutos estimados de chegada. A página já resolve o fallback
   * (`ride.etaMinutes ?? 8`, §6.2) — aqui só formatamos. [DEP] T-BE3.
   */
  minutes: number;
};

/** Pill "N min · ETA" (§6.2 / statline do protótipo). Números tabulares (§10.3). */
export function EtaPill({ minutes }: EtaPillProps) {
  return (
    <span className="eta-pill" title="Tempo estimado de chegada">
      <Clock size={15} aria-hidden="true" />
      <strong className="tnum">{minutes}</strong>
      <span className="eta-pill__unit">min · ETA</span>
    </span>
  );
}
