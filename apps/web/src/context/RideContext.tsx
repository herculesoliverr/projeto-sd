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
import { getSocket, subscribeToRide, unsubscribeFromRide } from '../lib/socket';

/** Forma da conexão de tempo real — derivada do socket + saúde da API (§8). */
export type ConnectionMode = 'polling' | 'websocket' | 'offline';

/**
 * Cadência do fallback de polling (§8) quando o WebSocket NÃO está conectado.
 * Mesmo espírito do Track (2,5s p/ a corrida ativa), porém aqui re-busca o
 * working set inteiro (corridas + frota + saúde), então um passo mais espaçado.
 */
const FALLBACK_POLL_MS = 5000;

type RideContextValue = {
  activeRide: Ride | null;
  rides: Ride[];
  drivers: Driver[];
  health: HealthResponse | null;
  /** WS quando o socket está conectado; senão polling se a API responde; senão offline. */
  connection: ConnectionMode;
  loading: boolean;

  setActiveRide: (ride: Ride | null) => void;
  /** Insere/atualiza uma corrida em `rides` e, se for a ativa, em `activeRide`. */
  upsertRide: (ride: Ride) => void;
  setDrivers: (drivers: Driver[]) => void;
  /** Recarrega apenas frota e saúde operacional, sem acionar skeletons globais. */
  refreshFleetStatus: () => Promise<void>;
  /** Recarrega corridas, motoristas e saúde da API. */
  refresh: () => Promise<void>;
};

const RideContext = createContext<RideContextValue | null>(null);

export function RideProvider({ children }: { children: ReactNode }) {
  const [activeRide, setActiveRide] = useState<Ride | null>(null);
  const [rides, setRides] = useState<Ride[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  // Reachability da API REST (último /health) e do socket — combinados em `connection`.
  const [apiReachable, setApiReachable] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);

  const upsertRide = useCallback((ride: Ride) => {
    setRides((current) => {
      const exists = current.some((item) => item.id === ride.id);
      return exists
        ? current.map((item) => (item.id === ride.id ? ride : item))
        : [ride, ...current];
    });
    setActiveRide((current) =>
      current && current.id === ride.id ? ride : current,
    );
  }, []);

  const refreshFleetStatus = useCallback(async () => {
    const [driverList, healthResult] = await Promise.allSettled([
      api.listDrivers(),
      api.getHealth(),
    ]);
    if (driverList.status === 'fulfilled') setDrivers(driverList.value);
    if (healthResult.status === 'fulfilled') {
      setHealth(healthResult.value);
      setApiReachable(true);
    } else {
      setApiReachable(false);
    }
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
        setApiReachable(true);
      } else {
        setApiReachable(false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // Igual ao `refresh`, mas SEM acionar `loading` (sem repiscar skeletons):
  // usado pelo fallback de polling (§8), que roda a cada poucos segundos.
  const refreshSilently = useCallback(async () => {
    const [rideList, driverList, healthResult] = await Promise.allSettled([
      api.listRides(),
      api.listDrivers(),
      api.getHealth(),
    ]);
    if (rideList.status === 'fulfilled') setRides(rideList.value);
    if (driverList.status === 'fulfilled') setDrivers(driverList.value);
    if (healthResult.status === 'fulfilled') {
      setHealth(healthResult.value);
      setApiReachable(true);
    } else {
      setApiReachable(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // --- WebSocket (T-FE8): eventos empurrados com fallback automático ao polling.
  // Conecta direto à instância (socket.ts); `socketConnected` alimenta `connection`;
  // `ride.updated` traz o `Ride` completo (mesma forma do GET /api/rides/:id, T-BE1).
  useEffect(() => {
    const socket = getSocket();
    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);
    const onRideUpdated = (ride: Ride) => {
      if (ride && typeof ride.id === 'string') {
        upsertRide(ride);
        void refreshFleetStatus();
      }
    };
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on('ride.updated', onRideUpdated);
    // Estado inicial caso o socket já esteja conectado quando o efeito monta.
    setSocketConnected(socket.connected);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
      socket.off('ride.updated', onRideUpdated);
    };
  }, [upsertRide, refreshFleetStatus]);

  // --- Sala da corrida ativa: emite `ride.subscribe {rideId}` ao conectar/trocar de
  // corrida e `ride.unsubscribe` na saída. Re-assina ao reconectar (socketConnected).
  const activeRideId = activeRide?.id;
  useEffect(() => {
    if (!activeRideId || !socketConnected) return;
    subscribeToRide(activeRideId);
    return () => unsubscribeFromRide(activeRideId);
  }, [activeRideId, socketConnected]);

  // --- Fallback de polling (§8): enquanto o socket NÃO está conectado, re-busca o
  // working set (corridas + frota + saúde) a cada 5s, em silêncio (sem skeleton).
  // Desliga sozinho quando o WS conecta — WS e polling NUNCA correm juntos. É isto
  // que mantém Frota/Histórico/status das corridas vivos quando o WebSocket não
  // sobe (atrás do LB, dispositivo remoto, etc.) sem depender de recarregar a página.
  useEffect(() => {
    if (socketConnected) return;
    const timer = window.setInterval(() => {
      void refreshSilently();
    }, FALLBACK_POLL_MS);
    return () => window.clearInterval(timer);
  }, [socketConnected, refreshSilently]);

  // Conexão efetiva (§8): WS conectado → tempo real; senão API no ar → polling; senão offline.
  const connection: ConnectionMode = socketConnected
    ? 'websocket'
    : apiReachable
      ? 'polling'
      : 'offline';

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
      refreshFleetStatus,
      refresh,
    }),
    [
      activeRide,
      rides,
      drivers,
      health,
      connection,
      loading,
      upsertRide,
      refreshFleetStatus,
      refresh,
    ],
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
