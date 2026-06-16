import { describe, expect, it } from 'vitest';
import {
  DriverAvailability,
  RideStatus,
  ServiceHealthStatus,
} from '@ridefleet/shared';
import {
  delegationInfo,
  driverAvailabilityLabels,
  healthStatusColor,
  healthStatusLabels,
  isTerminal,
  rideStatusColor,
  rideStatusLabels,
} from './labels';

describe('delegationInfo (§6.2/§6.3)', () => {
  it('prioritises incoming delegation (in) over everything', () => {
    const info = delegationInfo({
      delegatedFromService: 'partner-citygo',
      delegatedToService: 'partner-comfortcar', // ignorado quando há "from"
    });
    expect(info.kind).toBe('in');
    expect(info.service).toBe('partner-citygo'); // slug cru preservado na lógica
    // §6.3: o texto exibe o nome humanizado; o slug cru NUNCA vaza no label.
    expect(info.label).toBe('Motorista da Frota Partner Citygo');
    expect(info.label).not.toContain('partner-citygo');
  });

  it('reports outgoing delegation (out) when only delegatedToService is set', () => {
    const info = delegationInfo({
      delegatedFromService: null,
      delegatedToService: 'core-pending',
    });
    expect(info.kind).toBe('out');
    expect(info.service).toBe('core-pending');
  });

  it('falls back to local fleet when neither is set', () => {
    const info = delegationInfo({
      delegatedFromService: null,
      delegatedToService: null,
    });
    expect(info.kind).toBe('local');
    expect(info.label).toBe('Frota local RideBridge');
    expect(info.service).toBeUndefined();
  });

  it('always carries a colour token (cor + texto, nunca cor sozinha — §9.3)', () => {
    for (const info of [
      delegationInfo({ delegatedFromService: 'x', delegatedToService: null }),
      delegationInfo({ delegatedFromService: null, delegatedToService: 'y' }),
      delegationInfo({ delegatedFromService: null, delegatedToService: null }),
    ]) {
      expect(info.color).toMatch(/^var\(--/);
      expect(info.label.length).toBeGreaterThan(0);
    }
  });
});

describe('isTerminal / TERMINAL_STATUSES (§9.2)', () => {
  it('marks COMPLETED/CANCELLED/FAILED as terminal', () => {
    expect(isTerminal(RideStatus.COMPLETED)).toBe(true);
    expect(isTerminal(RideStatus.CANCELLED)).toBe(true);
    expect(isTerminal(RideStatus.FAILED)).toBe(true);
  });

  it('keeps live states non-terminal', () => {
    for (const s of [
      RideStatus.REQUESTED,
      RideStatus.MATCHED,
      RideStatus.CONFIRMED,
      RideStatus.IN_TRANSIT,
      RideStatus.DELEGATED_OUT,
    ]) {
      expect(isTerminal(s)).toBe(false);
    }
  });
});

describe('label/colour maps are exhaustive (no missing enum key)', () => {
  it('covers every RideStatus', () => {
    for (const s of Object.values(RideStatus)) {
      expect(rideStatusLabels[s]).toBeTruthy();
      expect(rideStatusColor[s]).toMatch(/^var\(--/);
    }
  });

  it('covers every ServiceHealthStatus', () => {
    for (const s of Object.values(ServiceHealthStatus)) {
      expect(healthStatusLabels[s]).toBeTruthy();
      expect(healthStatusColor[s]).toMatch(/^var\(--/);
    }
  });

  it('covers every DriverAvailability', () => {
    for (const a of Object.values(DriverAvailability)) {
      expect(driverAvailabilityLabels[a]).toBeTruthy();
    }
  });
});
