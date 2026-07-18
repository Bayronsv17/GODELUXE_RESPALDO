/**
 * Utilities for displaying and consuming route distances.
 *
 * `react-native-maps-directions` exposes the route total in kilometres and
 * minutes, while Google Directions legs and steps use metres and seconds.
 * Keep all app-facing route metrics in metres/minutes so callers never need
 * to infer a unit from the source field.
 */

export const METERS_PER_KILOMETER = 1000;

export interface GoogleDirectionsValue {
  value?: number | null;
  text?: string | null;
}

export interface GoogleDirectionsStep {
  distance?: GoogleDirectionsValue | null;
  html_instructions?: string | null;
  maneuver?: string | null;
}

export interface GoogleDirectionsLeg {
  distance?: GoogleDirectionsValue | null;
  duration?: GoogleDirectionsValue | null;
  duration_in_traffic?: GoogleDirectionsValue | null;
  steps?: readonly GoogleDirectionsStep[] | null;
}

/**
 * Minimal response shape emitted by `react-native-maps-directions`.
 *
 * `distance` is in kilometres and `duration` is in minutes. The nested Google
 * Directions fields retain their native units: metres and seconds.
 */
export interface GoogleDirectionsResult {
  distance?: number | null;
  duration?: number | null;
  legs?: readonly GoogleDirectionsLeg[] | null;
}

export interface RouteMetrics {
  /** Remaining route distance in metres. */
  remainingMeters: number | null;
  /** Remaining route time in minutes. */
  durationMinutes: number | null;
  /** Distance to the next navigation instruction in metres. */
  nextManeuverMeters: number | null;
  /** Sanitized text of the next navigation instruction. */
  instruction: string | null;
  /** Google Directions maneuver identifier for the next instruction. */
  maneuver: string | null;
}

const asFiniteNonNegativeNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

const asOptionalText = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;

  const normalized = value.trim();
  return normalized || null;
};

const emptyRouteMetrics = (): RouteMetrics => ({
  remainingMeters: null,
  durationMinutes: null,
  nextManeuverMeters: null,
  instruction: null,
  maneuver: null,
});

/** Converts a kilometre value to metres, preserving unavailable values as null. */
export const kilometersToMeters = (kilometers: number | null | undefined): number | null => {
  const safeKilometers = asFiniteNonNegativeNumber(kilometers);
  return safeKilometers === null ? null : safeKilometers * METERS_PER_KILOMETER;
};

/** Converts a metre value to kilometres, preserving unavailable values as null. */
export const metersToKilometers = (meters: number | null | undefined): number | null => {
  const safeMeters = asFiniteNonNegativeNumber(meters);
  return safeMeters === null ? null : safeMeters / METERS_PER_KILOMETER;
};

/**
 * Formats a route distance consistently for the driver UI.
 *
 * Distances below one kilometre are shown in metres. From one kilometre on,
 * kilometres are shown with exactly one decimal place.
 */
export const formatDistanceMeters = (
  meters: number | null | undefined,
  fallback = '—',
): string => {
  const safeMeters = asFiniteNonNegativeNumber(meters);
  if (safeMeters === null) return fallback;

  if (safeMeters < METERS_PER_KILOMETER) {
    return `${Math.round(safeMeters)} m`;
  }

  const roundedKilometers = Math.round(safeMeters / 100) / 10;
  return `${roundedKilometers.toFixed(1)} km`;
};

/** Removes Directions HTML while keeping readable instruction text for the UI. */
export const sanitizeDirectionsInstruction = (instruction: string | null | undefined): string | null => {
  if (typeof instruction !== 'string') return null;

  const sanitized = instruction
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();

  return sanitized || null;
};

const getLegDurationMinutes = (leg: GoogleDirectionsLeg): number | null => {
  const durationSeconds = asFiniteNonNegativeNumber(
    leg.duration_in_traffic?.value ?? leg.duration?.value,
  );

  return durationSeconds === null ? null : durationSeconds / 60;
};

/**
 * Extracts display-ready metrics for one Google Directions leg.
 *
 * This is used for request previews, where leg 0 is driver → pickup and leg 1
 * is pickup → destination.
 */
export const getDirectionsLegMetrics = (
  result: GoogleDirectionsResult | null | undefined,
  index: number,
): RouteMetrics => {
  const leg = result?.legs?.[index];
  if (!leg) return emptyRouteMetrics();

  const firstStep = leg.steps?.[0];

  return {
    remainingMeters: asFiniteNonNegativeNumber(leg.distance?.value),
    durationMinutes: getLegDurationMinutes(leg),
    nextManeuverMeters: asFiniteNonNegativeNumber(firstStep?.distance?.value),
    instruction: sanitizeDirectionsInstruction(firstStep?.html_instructions),
    maneuver: asOptionalText(firstStep?.maneuver),
  };
};

const sumLegMetric = (
  result: GoogleDirectionsResult,
  metric: (metrics: RouteMetrics) => number | null,
): number | null => {
  const legs = result.legs;
  if (!legs?.length) return null;

  let total = 0;
  for (let index = 0; index < legs.length; index += 1) {
    const value = metric(getDirectionsLegMetrics(result, index));
    if (value === null) return null;
    total += value;
  }

  return total;
};

/**
 * Normalizes the full `react-native-maps-directions` response into app route
 * metrics. Top-level route distance/duration are preferred because they use
 * the library's aggregate response; complete leg totals are a safe fallback.
 */
export const normalizeDirectionsResult = (
  result: GoogleDirectionsResult | null | undefined,
): RouteMetrics => {
  if (!result) return emptyRouteMetrics();

  const firstLegMetrics = getDirectionsLegMetrics(result, 0);
  const remainingMeters =
    kilometersToMeters(result.distance) ??
    sumLegMetric(result, metrics => metrics.remainingMeters);
  const durationMinutes =
    asFiniteNonNegativeNumber(result.duration) ??
    sumLegMetric(result, metrics => metrics.durationMinutes);

  return {
    ...firstLegMetrics,
    remainingMeters,
    durationMinutes,
  };
};
