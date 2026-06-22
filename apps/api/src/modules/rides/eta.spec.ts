import { describe, expect, it } from 'vitest';
import { type GeoPoint } from '@ridefleet/shared';
import {
  AVERAGE_URBAN_SPEED_KMH,
  DEFAULT_ETA_MINUTES,
  estimateEtaMinutes,
  haversineKm,
} from './eta';

// Pontos reais em Patos de Minas/MG (centro da demo, §16.8).
const pracaCidade: GeoPoint = {
  label: 'Praça do Coreto',
  lat: -18.5789,
  lng: -46.5181,
};
const rodoviaria: GeoPoint = {
  label: 'Rodoviária',
  lat: -18.5912,
  lng: -46.5076,
};
const semCoords: GeoPoint = { label: 'Endereço só texto' };

describe('haversineKm (T-BE3)', () => {
  it('computes a plausible straight-line distance between two real points', () => {
    const d = haversineKm(pracaCidade, rodoviaria);
    expect(d).not.toBeNull();
    // ~1.7 km entre os dois pontos — tolerância generosa.
    expect(d as number).toBeGreaterThan(1);
    expect(d as number).toBeLessThan(3);
  });

  it('is zero for the same point', () => {
    expect(haversineKm(pracaCidade, pracaCidade)).toBeCloseTo(0, 5);
  });

  it('is symmetric', () => {
    const ab = haversineKm(pracaCidade, rodoviaria) as number;
    const ba = haversineKm(rodoviaria, pracaCidade) as number;
    expect(ab).toBeCloseTo(ba, 9);
  });

  it('returns null when any coordinate is missing', () => {
    expect(haversineKm(pracaCidade, semCoords)).toBeNull();
    expect(haversineKm(semCoords, pracaCidade)).toBeNull();
    expect(haversineKm(semCoords, semCoords)).toBeNull();
  });

  it('returns null when a coordinate is NaN/partial', () => {
    expect(
      haversineKm(pracaCidade, { label: 'x', lat: -18.5, lng: NaN }),
    ).toBeNull();
    expect(
      haversineKm(
        { label: 'x', lat: undefined as unknown as number, lng: -46.5 },
        rodoviaria,
      ),
    ).toBeNull();
  });
});

describe('estimateEtaMinutes (T-BE3)', () => {
  it('returns the default when coordinates are absent', () => {
    expect(estimateEtaMinutes(semCoords, rodoviaria)).toBe(DEFAULT_ETA_MINUTES);
    expect(estimateEtaMinutes(pracaCidade, semCoords)).toBe(
      DEFAULT_ETA_MINUTES,
    );
  });

  it('returns the default for a degenerate (zero) distance', () => {
    expect(estimateEtaMinutes(pracaCidade, pracaCidade)).toBe(
      DEFAULT_ETA_MINUTES,
    );
  });

  it('returns a positive integer minute estimate for a real trip', () => {
    const eta = estimateEtaMinutes(pracaCidade, rodoviaria);
    expect(Number.isInteger(eta)).toBe(true);
    expect(eta).toBeGreaterThan(0);
  });

  it('is consistent with distance ÷ average speed (rounded)', () => {
    const d = haversineKm(pracaCidade, rodoviaria) as number;
    const expected = Math.round((d / AVERAGE_URBAN_SPEED_KMH) * 60);
    // a heurística pode cair no default se o arredondamento der 0, mas aqui d>1km
    expect(estimateEtaMinutes(pracaCidade, rodoviaria)).toBe(
      expected > 0 ? expected : DEFAULT_ETA_MINUTES,
    );
  });

  it('never returns a non-positive value', () => {
    // pontos muito próximos arredondam para 0 → cai no default, nunca 0/negativo
    const veryClose: GeoPoint = {
      label: 'quase',
      lat: -18.5789,
      lng: -46.51811,
    };
    expect(estimateEtaMinutes(pracaCidade, veryClose)).toBeGreaterThan(0);
  });
});
