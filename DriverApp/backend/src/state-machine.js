import { conflict } from './errors.js';

export const TRIP_STATUSES = Object.freeze([
  'PENDING', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED',
]);
export const DRIVER_TRANSITION_TARGETS = Object.freeze([
  'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED',
]);

const transitions = Object.freeze({
  PENDING: new Set(['ACCEPTED']),
  ACCEPTED: new Set(['ARRIVED', 'CANCELLED']),
  ARRIVED: new Set(['IN_PROGRESS', 'CANCELLED']),
  IN_PROGRESS: new Set(['COMPLETED', 'CANCELLED']),
  COMPLETED: new Set(),
  CANCELLED: new Set(),
});

export const isTerminalStatus = status => status === 'COMPLETED' || status === 'CANCELLED';

export function assertTransitionAllowed(fromStatus, toStatus) {
  if (!transitions[fromStatus]?.has(toStatus)) {
    throw conflict(
      'INVALID_TRIP_TRANSITION',
      `Trip cannot transition from ${String(fromStatus)} to ${String(toStatus)}`,
      { fromStatus, toStatus },
    );
  }
}
