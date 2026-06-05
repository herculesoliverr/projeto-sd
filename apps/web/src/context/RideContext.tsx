import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Driver, HealthResponse, Ride } from '@ridefleet/shared';
import { api } from '../api';

/** Forma da conexão de tempo real. WS é ligado em T-FE8; hoje é sempre polling. */
export type ConnectionMode = 'polling' | 'websocket' | 'offline';

type RideContextValue = {
  activeRide: Ride | null;
  rides: Ride[];
  drivers: Driver[];
  health: HealthResponse | null;
  connection: ConnectionMode;
  loading: boolean;

  setActiveRide: (ride: Ride | null) => void;
  /** Insere/atualiza uma corrida em `rides` e, se for a ativa, em `activeRide`. */
  upsertRide: (ride: Ride) => void;
  setDrivers: (drivers: Driver[]) => void;
  setConnection: (mode: ConnectionMode) => void;
  /** Recarrega corridas, motoristas e saúde da API. */
  refresh: () => Promise<void>;
};

const RideContext = createContext<RideContextValue | null>(null);

export function RideProvider({ children }: { children: ReactNode }) {
  const [activeRide, setActiveRide] = useState<Ride | null>(null);
  const [rides, setRides] = useState<Ride[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [connection, setConnection] = useState<ConnectionMode>('polling');
  const [loading, setLoading] = useState(true);

  const upsertRide = useCallback((ride: Ride) => {
    setRides((current) => {
      const exists = current.some((item) => item.id === ride.id);
      return exists
        ? current.map((item) => (item.id === ride.id ? ride : item))
        : [ride, ...current];
    });
    setActiveRide((current) => (current && current.id === ride.id ? ride : current));
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [rideList, driverList, healthResult] = await Promise.allSettled([
        api.listRides(),
        api.listDrivers(),
        api.getHealth(),
      ]);
      if (rideList.status === 'fulfilled') setRides(rideList.value);
      if (driverList.status === 'fulfilled') setDrivers(driverList.value);
      if (healthResult.status === 'fulfilled') {
        setHealth(healthResult.value);
        setConnection('polling');
      } else {
        setConnection('offline');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo<RideContextValue>(
    () => ({
      activeRide,
      rides,
      drivers,
      health,
      connection,
      loading,
      setActiveRide,
      upsertRide,
      setDrivers,
      setConnection,
      refresh,
    }),
    [activeRide, rides, drivers, health, connection, loading, upsertRide, refresh],
  );

  return <RideContext.Provider value={value}>{children}</RideContext.Provider>;
}

export function useRide(): RideContextValue {
  const ctx = useContext(RideContext);
  if (!ctx) {
    throw new Error('useRide deve ser usado dentro de <RideProvider>');
  }
  return ctx;
}
