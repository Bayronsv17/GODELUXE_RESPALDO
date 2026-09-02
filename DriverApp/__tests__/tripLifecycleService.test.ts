jest.mock('../src/services/amplifyConfig', () => ({
  __esModule: true,
  authClient: { graphql: jest.fn() },
}));

import { authClient } from '../src/services/amplifyConfig';
import { useOfflineQueueStore } from '../src/store/useOfflineQueueStore';
import {
  claimTrip,
  isTripClaimConflictError,
  subscribeToTripClaim,
  transitionTrip,
} from '../src/services/tripLifecycleService';

const mockGraphql = authClient.graphql as jest.Mock;

describe('authenticated trip lifecycle mutations', () => {
  beforeEach(() => {
    mockGraphql.mockReset();
    useOfflineQueueStore.setState({ isConnected: true });
  });

  it('claims through the single authoritative mutation', async () => {
    mockGraphql.mockResolvedValue({
      data: {
        claimTrip: {
          orderId: 'order-1',
          carId: 'car-1',
          status: 'ACCEPTED',
          updatedAt: '2026-09-02T06:00:00.000Z',
        },
      },
    });

    await expect(claimTrip('order-1', 'car-1')).resolves.toMatchObject({
      orderId: 'order-1',
      carId: 'car-1',
      status: 'ACCEPTED',
    });
    expect(mockGraphql).toHaveBeenCalledTimes(1);
    expect(mockGraphql).toHaveBeenCalledWith(expect.objectContaining({
      variables: { orderId: 'order-1', carId: 'car-1' },
    }));
  });

  it('uses the guarded transition mutation for terminal release', async () => {
    mockGraphql.mockResolvedValue({
      data: {
        transitionTrip: {
          orderId: 'order-1',
          carId: 'car-1',
          status: 'CANCELLED',
          updatedAt: '2026-09-02T06:01:00.000Z',
        },
      },
    });

    await transitionTrip('order-1', 'car-1', 'CANCELLED');

    expect(mockGraphql).toHaveBeenCalledTimes(1);
    expect(mockGraphql).toHaveBeenCalledWith(expect.objectContaining({
      variables: { orderId: 'order-1', carId: 'car-1', toStatus: 'CANCELLED' },
    }));
  });

  it('fails closed while offline and never enqueues a partial claim', async () => {
    useOfflineQueueStore.setState({ isConnected: false });

    await expect(claimTrip('order-1', 'car-1')).rejects.toThrow('OFFLINE_QUEUE_BLOCKED_CLAIM_TRIP');
    expect(mockGraphql).not.toHaveBeenCalled();
    expect(useOfflineQueueStore.getState().queue).toEqual([]);
  });

  it('preserves backend conflict details for an observable error', async () => {
    mockGraphql.mockResolvedValue({
      errors: [{ message: 'CAR_ALREADY_HAS_ACTIVE_TRIP' }],
    });

    await expect(claimTrip('order-1', 'car-1')).rejects.toThrow('CAR_ALREADY_HAS_ACTIVE_TRIP');
  });

  it('classifies TRIP_CONFLICT as an unavailable trip', () => {
    expect(isTripClaimConflictError(new Error('TRIP_CONFLICT: active assignment changed'))).toBe(true);
  });

  it('listens for authoritative claims and exposes an unsubscribe handle', () => {
    const unsubscribe = jest.fn();
    let observer: { next: (value: unknown) => void } | undefined;
    mockGraphql.mockReturnValue({
      subscribe: jest.fn((nextObserver) => {
        observer = nextObserver;
        return { unsubscribe };
      }),
    });
    const onNext = jest.fn();

    const stop = subscribeToTripClaim('order-1', onNext);
    observer?.next({
      data: {
        onTripClaimed: {
          orderId: 'order-1',
          carId: 'other-car',
          status: 'ACCEPTED',
          updatedAt: '2026-09-02T06:02:00.000Z',
        },
      },
    });
    stop();

    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'order-1' }));
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
