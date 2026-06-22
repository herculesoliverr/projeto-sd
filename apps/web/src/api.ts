import {
  type CircuitBreakerSnapshot,
  type CreateDriverDto,
  type CreateRideDto,
  type DelegationAttemptView,
  type Driver,
  type DriverAvailability,
  type HealthResponse,
  type LockView,
  type Passenger,
  type Ride,
  type RideCausalAuditView,
  type RideEvent,
  type RideFlowStats,
  type UpdateDriverDto,
} from '@ridefleet/shared';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return response.json() as Promise<T>;
}

export const api = {
  createPassenger(data: Pick<Passenger, 'name' | 'phone'>) {
    return request<Passenger>('/api/passengers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  listDrivers() {
    return request<Driver[]>('/api/drivers');
  },
  createDriver(data: CreateDriverDto) {
    return request<Driver>('/api/drivers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  updateDriver(id: string, data: UpdateDriverDto) {
    return request<Driver>(`/api/drivers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  updateDriverAvailability(id: string, availability: DriverAvailability) {
    return request<Driver>(`/api/drivers/${id}/availability`, {
      method: 'PATCH',
      body: JSON.stringify({ availability }),
    });
  },
  async deleteDriver(id: string): Promise<void> {
    // DELETE pode responder 204 sem corpo — não forçar response.json().
    const response = await fetch(`${API_BASE_URL}/api/drivers/${id}`, {
      method: 'DELETE',
    });
    if (!response.ok) {
      throw new Error(await response.text());
    }
  },
  listRides() {
    return request<Ride[]>('/api/rides');
  },
  requestRide(data: CreateRideDto) {
    return request<Ride>('/api/rides', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  getRide(id: string) {
    return request<Ride>(`/api/rides/${id}`);
  },
  confirmRide(id: string) {
    return request<Ride>(`/api/rides/${id}/confirm`, { method: 'POST' });
  },
  startRide(id: string) {
    return request<Ride>(`/api/rides/${id}/start`, { method: 'POST' });
  },
  completeRide(id: string) {
    return request<Ride>(`/api/rides/${id}/complete`, { method: 'POST' });
  },
  /** Cancela uma corrida não-terminal de posse local (T-BE2). `reason` é opcional (logado). */
  cancelRide(id: string, reason?: string) {
    return request<Ride>(`/api/rides/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(reason ? { reason } : {}),
    });
  },
  /** Log causal de uma corrida, já ordenado por relógio de Lamport no backend (T-BE4). */
  getRideEvents(id: string) {
    return request<RideEvent[]>(`/api/rides/${id}/events`);
  },
  /** KPIs de domínio: locais vs delegadas (in/out), agregados do banco (T-BE5). */
  getRideFlowStats() {
    return request<RideFlowStats>('/api/rides/stats');
  },
  /** Histórico real de tentativas de delegação ao Core (§7.3 / T-BE6), mais recente primeiro. */
  getDelegations() {
    return request<DelegationAttemptView[]>('/api/federation/delegations');
  },
  /** Estado real do circuit breaker client-side sobre o Core (§7.5 / T-BE6). */
  getBreakers() {
    return request<CircuitBreakerSnapshot[]>('/api/federation/breakers');
  },
  getHealth() {
    return request<HealthResponse>('/health');
  },
  getLocks() {
    return request<LockView[]>('/api/federation/locks');
  },
  /** Log causal cross-serviço de uma corrida (GAP-4 / REQ 5). */
  getRideCausalAudit(coreRideUuid: string) {
    return request<RideCausalAuditView>(
      `/api/federation/rides/${coreRideUuid}/audit`,
    );
  },
};
