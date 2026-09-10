import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { useOfflineQueueStore } from '../src/store/useOfflineQueueStore';

describe('offline connectivity store migration', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    useOfflineQueueStore.setState({ isConnected: true });
  });

  it('purges the persisted legacy mutation queue without hydrating or replaying it', async () => {
    await AsyncStorage.setItem('@godeluxe_offline_queue', JSON.stringify([
      { type: 'UPDATE_ORDER', payload: { id: 'order-old', status: 'ACCEPTED' } },
      { type: 'UPDATE_CAR', payload: { id: 'car-old', orderID: 'order-old' } },
    ]));
    jest.mocked(AsyncStorage.removeItem).mockClear();

    await useOfflineQueueStore.getState().initStore();

    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('@godeluxe_offline_queue');
    await expect(AsyncStorage.getItem('@godeluxe_offline_queue')).resolves.toBeNull();
    expect(useOfflineQueueStore.getState()).not.toHaveProperty('queue');
    expect(useOfflineQueueStore.getState()).not.toHaveProperty('enqueue');
    expect(useOfflineQueueStore.getState()).not.toHaveProperty('processQueue');
  });

  it('tracks network state without triggering a mutation queue', async () => {
    await useOfflineQueueStore.getState().initStore();
    const listener = jest.mocked(NetInfo.addEventListener).mock.calls[0][0];

    listener({ isConnected: true, isInternetReachable: false } as any);

    expect(useOfflineQueueStore.getState().isConnected).toBe(false);
  });
});
