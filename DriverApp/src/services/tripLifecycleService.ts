import { authClient } from './amplifyConfig';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';

export type TripTransitionStatus = 'ARRIVED' | 'IN_PROGRESS' | 'CANCELLED' | 'COMPLETED';

export interface TripMutationResult {
  orderId: string;
  carId: string | null;
  status: 'ACCEPTED' | TripTransitionStatus;
  updatedAt: string;
}

const CLAIM_TRIP = /* GraphQL */ `
  mutation ClaimTrip($orderId: ID!, $carId: ID!) {
    claimTrip(orderId: $orderId, carId: $carId) {
      orderId
      carId
      status
      updatedAt
    }
  }
`;

const TRANSITION_TRIP = /* GraphQL */ `
  mutation TransitionTrip($orderId: ID!, $carId: ID!, $toStatus: OrderStatus!) {
    transitionTrip(orderId: $orderId, carId: $carId, toStatus: $toStatus) {
      orderId
      carId
      status
      updatedAt
    }
  }
`;

const ON_TRIP_TRANSITIONED = /* GraphQL */ `
  subscription OnTripTransitioned($orderId: ID!) {
    onTripTransitioned(orderId: $orderId) {
      orderId
      carId
      status
      updatedAt
    }
  }
`;

const ON_TRIP_CLAIMED = /* GraphQL */ `
  subscription OnTripClaimed($orderId: ID!) {
    onTripClaimed(orderId: $orderId) {
      orderId
      carId
      status
      updatedAt
    }
  }
`;

export const describeTripLifecycleError = (value: unknown, fallback = 'No se pudo sincronizar el viaje'): string => {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (value instanceof Error && value.message) return value.message;
  if (Array.isArray(value)) {
    const message = value
      .map(item => describeTripLifecycleError(item, ''))
      .filter(Boolean)
      .join(' | ');
    return message || fallback;
  }
  if (typeof value === 'object') {
    const error = value as any;
    const errors = error.errors ?? error.data?.errors ?? error.response?.errors ?? error.graphQLErrors;
    if (Array.isArray(errors) && errors.length > 0) {
      return errors
        .map((item: any) => item?.message ?? item?.errorType ?? describeTripLifecycleError(item, 'GraphQL error'))
        .join(' | ');
    }
    if (typeof error.message === 'string' && error.message) return error.message;
  }
  return fallback;
};

export const isTripClaimConflictError = (value: unknown): boolean => {
  const message = describeTripLifecycleError(value, '');
  const errorType = typeof value === 'object' && value && 'errorType' in value
    ? String((value as { errorType?: unknown }).errorType ?? '')
    : '';
  return [
    'ConditionalCheckFailedException',
    'ORDER_NOT_PENDING',
    'ORDER_ALREADY_ASSIGNED',
    'CAR_ALREADY_HAS_ACTIVE_TRIP',
    'CAR_NOT_AVAILABLE',
    'TRIP_CONFLICT',
  ].some(marker => message.includes(marker) || errorType.includes(marker));
};

const requireConnected = (operation: 'claim' | 'transition') => {
  if (!useOfflineQueueStore.getState().isConnected) {
    throw new Error(operation === 'claim'
      ? 'OFFLINE_QUEUE_BLOCKED_CLAIM_TRIP'
      : 'OFFLINE_QUEUE_BLOCKED_TRANSITION_TRIP');
  }
};

const requireMutationResult = (response: any, fieldName: 'claimTrip' | 'transitionTrip'): TripMutationResult => {
  if (Array.isArray(response?.errors) && response.errors.length > 0) {
    throw new Error(describeTripLifecycleError(response.errors));
  }

  const result = response?.data?.[fieldName];
  if (!result?.orderId || !result?.status || !Object.prototype.hasOwnProperty.call(result, 'carId')) {
    throw new Error(`Respuesta invalida de ${fieldName}`);
  }
  return result as TripMutationResult;
};

/**
 * Claims both Order and Car through the authenticated backend transaction.
 * Deliberately has no API-key/CRUD fallback: a partial local claim is unsafe.
 */
export const claimTrip = async (orderId: string, carId: string): Promise<TripMutationResult> => {
  requireConnected('claim');
  try {
    const response: any = await authClient.graphql({
      query: CLAIM_TRIP,
      variables: { orderId, carId },
    });
    return requireMutationResult(response, 'claimTrip');
  } catch (error) {
    throw new Error(describeTripLifecycleError(error, 'No se pudo aceptar el viaje'));
  }
};

/** Server-authoritative status transition; terminal transitions release Car atomically. */
export const transitionTrip = async (
  orderId: string,
  carId: string,
  toStatus: TripTransitionStatus,
): Promise<TripMutationResult> => {
  requireConnected('transition');
  try {
    const response: any = await authClient.graphql({
      query: TRANSITION_TRIP,
      variables: { orderId, carId, toStatus },
    });
    return requireMutationResult(response, 'transitionTrip');
  } catch (error) {
    throw new Error(describeTripLifecycleError(error, 'No se pudo actualizar el viaje'));
  }
};

export const subscribeToTripTransitions = (
  orderId: string,
  onNext: (result: TripMutationResult) => void,
  onError?: (error: unknown) => void,
) => {
  const subscription = (authClient.graphql({
    query: ON_TRIP_TRANSITIONED,
    variables: { orderId },
  }) as any).subscribe({
    next: ({ data }: any) => {
      const result = data?.onTripTransitioned;
      if (result?.orderId) onNext(result as TripMutationResult);
    },
    error: (error: unknown) => onError?.(error),
  });

  return () => subscription.unsubscribe();
};

export const subscribeToTripClaim = (
  orderId: string,
  onNext: (result: TripMutationResult) => void,
  onError?: (error: unknown) => void,
) => {
  const subscription = (authClient.graphql({
    query: ON_TRIP_CLAIMED,
    variables: { orderId },
  }) as any).subscribe({
    next: ({ data }: any) => {
      const result = data?.onTripClaimed;
      if (result?.orderId) onNext(result as TripMutationResult);
    },
    error: (error: unknown) => onError?.(error),
  });

  return () => subscription.unsubscribe();
};
