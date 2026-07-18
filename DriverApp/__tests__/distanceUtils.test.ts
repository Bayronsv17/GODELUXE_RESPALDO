import {
  formatDistanceMeters,
  getDirectionsLegMetrics,
  GoogleDirectionsResult,
  kilometersToMeters,
  metersToKilometers,
  normalizeDirectionsResult,
  sanitizeDirectionsInstruction,
} from '../src/utils/distanceUtils';

const directionsResult: GoogleDirectionsResult = {
  distance: 4.6,
  duration: 31,
  legs: [
    {
      distance: { value: 1200 },
      duration: { value: 600 },
      steps: [
        {
          distance: { value: 180 },
          html_instructions: '<b>Turn left</b> onto &amp; Main Street',
          maneuver: 'turn-left',
        },
      ],
    },
    {
      distance: { value: 3400 },
      duration: { value: 1200 },
      steps: [
        {
          distance: { value: 70 },
          html_instructions: 'Continue straight',
          maneuver: 'straight',
        },
      ],
    },
  ],
};

describe('distanceUtils', () => {
  it('converts between kilometres and metres without accepting invalid values', () => {
    expect(kilometersToMeters(2.34)).toBe(2340);
    expect(metersToKilometers(2340)).toBe(2.34);
    expect(kilometersToMeters(null)).toBeNull();
    expect(metersToKilometers(-1)).toBeNull();
  });

  it.each([
    [0, '0 m'],
    [999, '999 m'],
    [1000, '1.0 km'],
    [1450, '1.5 km'],
    [17890, '17.9 km'],
  ])('formats %d metres as %s', (meters, expected) => {
    expect(formatDistanceMeters(meters)).toBe(expected);
  });

  it('uses the supplied fallback for unavailable or invalid distances', () => {
    expect(formatDistanceMeters(null, 'No disponible')).toBe('No disponible');
    expect(formatDistanceMeters(Number.NaN, 'No disponible')).toBe('No disponible');
  });

  it('normalizes the complete route into remaining distance, ETA, and next maneuver', () => {
    expect(normalizeDirectionsResult(directionsResult)).toEqual({
      remainingMeters: 4600,
      durationMinutes: 31,
      nextManeuverMeters: 180,
      instruction: 'Turn left onto & Main Street',
      maneuver: 'turn-left',
    });
  });

  it('returns metrics for an individual leg for request previews', () => {
    expect(getDirectionsLegMetrics(directionsResult, 1)).toEqual({
      remainingMeters: 3400,
      durationMinutes: 20,
      nextManeuverMeters: 70,
      instruction: 'Continue straight',
      maneuver: 'straight',
    });
  });

  it('uses traffic duration and complete leg values when aggregate metrics are unavailable', () => {
    const resultWithoutTotals: GoogleDirectionsResult = {
      legs: [
        {
          distance: { value: 500 },
          duration: { value: 300 },
          duration_in_traffic: { value: 420 },
          steps: [],
        },
        {
          distance: { value: 1500 },
          duration: { value: 780 },
          steps: [],
        },
      ],
    };

    expect(normalizeDirectionsResult(resultWithoutTotals)).toEqual({
      remainingMeters: 2000,
      durationMinutes: 20,
      nextManeuverMeters: null,
      instruction: null,
      maneuver: null,
    });
  });

  it('returns null metrics instead of stale or fabricated values when Directions data is absent', () => {
    expect(normalizeDirectionsResult({ distance: Number.NaN, duration: -1, legs: [] })).toEqual({
      remainingMeters: null,
      durationMinutes: null,
      nextManeuverMeters: null,
      instruction: null,
      maneuver: null,
    });
  });

  it('sanitizes Directions HTML instructions', () => {
    expect(sanitizeDirectionsInstruction('  <div>Head&nbsp;to <b>the destination</b></div>  ')).toBe(
      'Head to the destination',
    );
    expect(sanitizeDirectionsInstruction('')).toBeNull();
  });
});
