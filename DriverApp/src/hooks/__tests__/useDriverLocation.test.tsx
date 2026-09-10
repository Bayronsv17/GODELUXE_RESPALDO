import React from 'react';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Geolocation from '@react-native-community/geolocation';
import {
    GPS_ACCURACY_THRESHOLD_M,
    isGpsAccuracyAcceptable,
    isLiveLocationFresh,
    isMockLocation,
    shouldSyncDriverLocation,
    useDriverLocation,
} from '../useDriverLocation';

const storageMock = AsyncStorage as unknown as {
    getItem: jest.Mock;
    setItem: jest.Mock;
};

const geolocationMock = Geolocation as unknown as {
    watchPosition: jest.Mock;
    clearWatch: jest.Mock;
    getCurrentPosition: jest.Mock;
    setRNConfiguration: jest.Mock;
};

describe('useDriverLocation', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        storageMock.getItem.mockResolvedValue(null);
        storageMock.setItem.mockResolvedValue(undefined);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('accepts only usable GPS accuracy and expires stale live readings', () => {
        const now = 1_750_000_000_000;

        expect(GPS_ACCURACY_THRESHOLD_M).toBe(250);
        expect(isGpsAccuracyAcceptable(250)).toBe(true);
        expect(isGpsAccuracyAcceptable(251)).toBe(false);
        expect(isGpsAccuracyAcceptable(null)).toBe(true);
        expect(isLiveLocationFresh({ timestamp: now }, now)).toBe(true);
        expect(isLiveLocationFresh({ timestamp: now - 20_001 }, now)).toBe(false);
        expect(isLiveLocationFresh({ timestamp: undefined }, now)).toBe(false);
        expect(isMockLocation({ mocked: true })).toBe(true);
        expect(isMockLocation({ mocked: false })).toBe(false);
        expect(isMockLocation({})).toBe(false);
    });

    it('rejects a location marked as mocked and recovers only with a genuine reading', async () => {
        const mapRef = { current: { animateToRegion: jest.fn() } } as any;
        let watchSuccess: ((position: any) => void) | undefined;
        geolocationMock.watchPosition.mockImplementation((success: (position: any) => void) => {
            watchSuccess = success;
            return 8;
        });

        let hookResult: ReturnType<typeof useDriverLocation> | undefined;
        const TestComponent = () => {
            hookResult = useDriverLocation(null, jest.fn(), mapRef);
            return null;
        };

        let tree: renderer.ReactTestRenderer;
        await act(async () => {
            tree = renderer.create(<TestComponent />);
            await Promise.resolve();
        });

        await act(async () => {
            watchSuccess?.({
                coords: { latitude: 21.5, longitude: -104.9, heading: 0, accuracy: 5 },
                timestamp: Date.now(),
                mocked: true,
            });
            await Promise.resolve();
        });

        expect(hookResult?.mockLocationDetected).toBe(true);
        expect(hookResult?.liveLocation).toBeNull();
        expect(hookResult?.hasFreshLocation).toBe(false);
        expect(storageMock.setItem).not.toHaveBeenCalled();

        await act(async () => {
            watchSuccess?.({
                coords: { latitude: 21.501, longitude: -104.901, heading: 20, accuracy: 8 },
                timestamp: Date.now(),
                mocked: false,
            });
            await Promise.resolve();
        });

        expect(hookResult?.mockLocationDetected).toBe(false);
        expect(hookResult?.liveLocation).toEqual(expect.objectContaining({
            latitude: 21.501,
            longitude: -104.901,
        }));
        expect(hookResult?.hasFreshLocation).toBe(true);

        await act(async () => {
            tree!.unmount();
        });
    });

    it('compares the movement threshold in real meters, not kilometers', () => {
        const previous = { latitude: 0, longitude: 0, heading: 0 };

        expect(shouldSyncDriverLocation(previous, { latitude: 0.0002, longitude: 0, heading: 0 }, 30, 15)).toBe(false);
        expect(shouldSyncDriverLocation(previous, { latitude: 0.0003, longitude: 0, heading: 0 }, 30, 15)).toBe(true);
        expect(shouldSyncDriverLocation(previous, { latitude: 0, longitude: 0, heading: 20 }, 30, 15)).toBe(true);
    });

    it('keeps cache separate from live GPS and uses it only to center the map', async () => {
        const animateToRegion = jest.fn();
        const mapRef = { current: { animateToRegion } } as any;
        const cached = {
            latitude: 21.5,
            longitude: -104.9,
            heading: 90,
            accuracy: 15,
            timestamp: 1_750_000_000_000,
            cachedAt: 1_750_000_000_100,
        };
        storageMock.getItem.mockResolvedValue(JSON.stringify(cached));

        let watchSuccess: ((position: any) => void) | undefined;
        geolocationMock.watchPosition.mockImplementation((success: (position: any) => void) => {
            watchSuccess = success;
            return 7;
        });

        let hookResult: ReturnType<typeof useDriverLocation> | undefined;
        const TestComponent = () => {
            hookResult = useDriverLocation(null, jest.fn(), mapRef);
            return null;
        };

        let tree: renderer.ReactTestRenderer;
        await act(async () => {
            tree = renderer.create(<TestComponent />);
            await Promise.resolve();
        });

        expect(hookResult?.currentLocation).toBeNull();
        expect(hookResult?.liveLocation).toBeNull();
        expect(hookResult?.cachedLocation).toEqual(cached);
        expect(hookResult?.hasFreshLocation).toBe(false);
        expect(animateToRegion).toHaveBeenCalledWith(expect.objectContaining({
            latitude: cached.latitude,
            longitude: cached.longitude,
        }), 0);

        await act(async () => {
            watchSuccess?.({
                coords: {
                    latitude: 21.501,
                    longitude: -104.901,
                    heading: 120,
                    accuracy: 12,
                },
                timestamp: Date.now(),
            });
            await Promise.resolve();
        });

        expect(hookResult?.currentLocation).toEqual(expect.objectContaining({
            latitude: 21.501,
            longitude: -104.901,
            accuracy: 12,
            heading: 120,
        }));
        expect(hookResult?.liveLocation).toBe(hookResult?.currentLocation);
        expect(hookResult?.hasFreshLocation).toBe(true);
        expect(hookResult?.cachedLocation).toEqual(cached);

        await act(async () => {
            tree!.unmount();
        });
    });

    it('does not promote an imprecise one-shot reading to live GPS', async () => {
        const mapRef = { current: { animateToRegion: jest.fn() } } as any;
        geolocationMock.watchPosition.mockImplementation(() => 4);
        geolocationMock.getCurrentPosition.mockImplementation((success: (position: any) => void) => {
            success({
                coords: { latitude: 21.5, longitude: -104.9, heading: 0, accuracy: 251 },
                timestamp: Date.now(),
            });
        });

        let hookResult: ReturnType<typeof useDriverLocation> | undefined;
        const TestComponent = () => {
            hookResult = useDriverLocation(null, jest.fn(), mapRef);
            return null;
        };

        let tree: renderer.ReactTestRenderer;
        await act(async () => {
            tree = renderer.create(<TestComponent />);
            await Promise.resolve();
        });

        await expect(hookResult!.refreshCurrentLocation()).resolves.toBeNull();
        expect(hookResult?.liveLocation).toBeNull();
        expect(hookResult?.hasFreshLocation).toBe(false);

        await act(async () => {
            tree!.unmount();
        });
    });

    it('does not return a stale one-shot reading for operational use', async () => {
        const mapRef = { current: { animateToRegion: jest.fn() } } as any;
        geolocationMock.watchPosition.mockImplementation(() => 5);
        geolocationMock.getCurrentPosition.mockImplementation((success: (position: any) => void) => {
            success({
                coords: { latitude: 21.5, longitude: -104.9, heading: 0, accuracy: 5 },
                timestamp: Date.now() - 20_001,
            });
        });

        let hookResult: ReturnType<typeof useDriverLocation> | undefined;
        const TestComponent = () => {
            hookResult = useDriverLocation(null, jest.fn(), mapRef);
            return null;
        };

        let tree: renderer.ReactTestRenderer;
        await act(async () => {
            tree = renderer.create(<TestComponent />);
            await Promise.resolve();
        });

        await expect(hookResult!.refreshCurrentLocation()).resolves.toBeNull();
        expect(hookResult?.liveLocation).toBeNull();
        expect(hookResult?.hasFreshLocation).toBe(false);

        await act(async () => {
            tree!.unmount();
        });
    });

    it('refreshes a stationary live location while the shift is active', async () => {
        jest.useFakeTimers();
        const mapRef = { current: { animateToRegion: jest.fn() } } as any;
        geolocationMock.watchPosition.mockImplementation(() => 6);
        geolocationMock.getCurrentPosition.mockImplementation((success: (position: any) => void) => {
            success({
                coords: { latitude: 21.5, longitude: -104.9, heading: 0, accuracy: 5 },
                timestamp: Date.now(),
            });
        });

        let tree: renderer.ReactTestRenderer;
        const TestComponent = () => {
            useDriverLocation(null, jest.fn(), mapRef, undefined, true);
            return null;
        };

        await act(async () => {
            tree = renderer.create(<TestComponent />);
            await Promise.resolve();
        });
        expect(geolocationMock.getCurrentPosition).toHaveBeenCalledTimes(1);
        expect(geolocationMock.setRNConfiguration).toHaveBeenCalledWith(expect.objectContaining({
            locationProvider: 'playServices',
        }));
        expect(geolocationMock.watchPosition.mock.calls[0][2]).toEqual(expect.objectContaining({
            distanceFilter: 0,
            interval: 5000,
        }));
        expect(geolocationMock.getCurrentPosition.mock.calls[0][2]).toEqual(expect.objectContaining({
            distanceFilter: 0,
        }));

        await act(async () => {
            jest.advanceTimersByTime(10_000);
            await Promise.resolve();
        });
        expect(geolocationMock.getCurrentPosition).toHaveBeenCalledTimes(2);

        await act(async () => {
            tree!.unmount();
        });
    });

    it('deduplicates one-shot requests and ignores a result older than the latest watcher fix', async () => {
        const mapRef = { current: { animateToRegion: jest.fn() } } as any;
        let watchSuccess: ((position: any) => void) | undefined;
        let currentSuccess: ((position: any) => void) | undefined;
        geolocationMock.watchPosition.mockImplementation((success: (position: any) => void) => {
            watchSuccess = success;
            return 9;
        });
        geolocationMock.getCurrentPosition.mockImplementation((success: (position: any) => void) => {
            currentSuccess = success;
        });

        let hookResult: ReturnType<typeof useDriverLocation> | undefined;
        const TestComponent = () => {
            hookResult = useDriverLocation(null, jest.fn(), mapRef);
            return null;
        };

        let tree: renderer.ReactTestRenderer;
        await act(async () => {
            tree = renderer.create(<TestComponent />);
            await Promise.resolve();
        });

        const newerTimestamp = Date.now();
        await act(async () => {
            watchSuccess?.({
                coords: { latitude: 21.51, longitude: -104.89, heading: 10, accuracy: 5 },
                timestamp: newerTimestamp,
            });
            await Promise.resolve();
        });

        const first = hookResult!.refreshCurrentLocation();
        const second = hookResult!.refreshCurrentLocation();
        expect(geolocationMock.getCurrentPosition).toHaveBeenCalledTimes(1);

        let firstResult: unknown;
        await act(async () => {
            currentSuccess?.({
                coords: { latitude: 21.5, longitude: -104.9, heading: 0, accuracy: 5 },
                timestamp: newerTimestamp - 5_000,
            });
            firstResult = await first;
            await second;
        });

        expect(firstResult).toBeNull();
        expect(hookResult?.liveLocation).toEqual(expect.objectContaining({
            latitude: 21.51,
            longitude: -104.89,
            timestamp: newerTimestamp,
        }));

        await act(async () => {
            tree!.unmount();
        });
    });

    it('times out a fused one-shot request and ignores its late callback', async () => {
        jest.useFakeTimers();
        const mapRef = { current: { animateToRegion: jest.fn() } } as any;
        let currentSuccess: ((position: any) => void) | undefined;
        let currentError: (() => void) | undefined;
        geolocationMock.watchPosition.mockImplementation(() => 10);
        geolocationMock.getCurrentPosition.mockImplementation((
            success: (position: any) => void,
            error: () => void,
        ) => {
            currentSuccess = success;
            currentError = error;
        });

        let hookResult: ReturnType<typeof useDriverLocation> | undefined;
        const TestComponent = () => {
            hookResult = useDriverLocation(null, jest.fn(), mapRef);
            return null;
        };

        let tree: renderer.ReactTestRenderer;
        await act(async () => {
            tree = renderer.create(<TestComponent />);
            await Promise.resolve();
        });

        const timedRequest = hookResult!.refreshCurrentLocation();
        let timedResult: unknown;
        await act(async () => {
            jest.advanceTimersByTime(12_000);
            timedResult = await timedRequest;
        });
        expect(timedResult).toBeNull();

        await act(async () => {
            currentSuccess?.({
                coords: { latitude: 21.5, longitude: -104.9, heading: 0, accuracy: 5 },
                timestamp: Date.now(),
            });
            await Promise.resolve();
        });
        expect(hookResult?.liveLocation).toBeNull();
        expect(storageMock.setItem).not.toHaveBeenCalled();

        const retry = hookResult!.refreshCurrentLocation();
        expect(geolocationMock.getCurrentPosition).toHaveBeenCalledTimes(2);
        await act(async () => {
            currentError?.();
            await retry;
        });

        await act(async () => {
            tree!.unmount();
        });
    });
});
