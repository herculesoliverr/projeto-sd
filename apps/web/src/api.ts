import {
  type CreateRideDto,
  type Driver,
  type Passenger,
  type Ride,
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
};
