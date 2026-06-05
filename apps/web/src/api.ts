import {
  type CreateDriverDto,
  type CreateRideDto,
  type Driver,
  type DriverAvailability,
  type HealthResponse,
  type Passenger,
  type Ride,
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
  getHealth() {
    return request<HealthResponse>('/health');
  },
};
