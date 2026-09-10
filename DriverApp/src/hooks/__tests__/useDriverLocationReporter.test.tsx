import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type { Car } from '../../types';
import { reportDriverPosition } from '../../services/driverApiService';
import { useOfflineQueueStore } from '../../store/useOfflineQueueStore';
import { useDriverLocationReporter } from '../useDriverLocationReporter';

jest.mock('../../config/appConfig', () => ({
    APP_CONFIG: {
        REST_API: { LOCATION_REPORT_INTERVAL_MS: 10_000 },
        LOCATION: { LIVE_LOCATION_MAX_AGE_MS: 20_000 },
    },
}));

jest.mock('../../services/driverApiService', () => ({
    reportDriverPosition: jest.fn(),
}));

jest.mock('../../utils/secureDiagnostics', () => ({
    logOrderDiagnostic: jest.fn(),
}));

const reportMock = reportDriverPosition as jest.MockedFunction<typeof reportDriverPosition>;

const car: Car = {
    id: 'car-1',
    type: 'Go Deluxe',
    isActive: true,
    userId: 'driver-1',
    orderID: null,
};

const firstPosition = {
    latitude: 21.5,
    longitude: -104.9,
    timestamp: 1_750_000_000_000,
};

const secondPosition = {
    latitude: 21.501,
    longitude: -104.901,
    timestamp: 1_750_000_005_000,
};

describe('useDriverLocationReporter', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
        jest.setSystemTime(1_750_000_010_000);
        useOfflineQueueStore.setState({ isConnected: true });
        reportMock.mockResolvedValue({ car, nearbyProjection: 'SYNCED' });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('keeps one heartbeat timer and reports the newest position', async () => {
        const Harness = ({ position }: { position: typeof firstPosition }) => {
            useDriverLocationReporter({ enabled: true, car, position });
            return null;
        };

        let tree: renderer.ReactTestRenderer;
        await act(async () => {
            tree = renderer.create(<Harness position={firstPosition} />);
            await Promise.resolve();
        });
        expect(reportMock).toHaveBeenCalledTimes(1);
        expect(reportMock).toHaveBeenLastCalledWith(expect.objectContaining({ position: firstPosition }));

        await act(async () => {
            tree!.update(<Harness position={secondPosition} />);
            await Promise.resolve();
        });
        expect(reportMock).toHaveBeenCalledTimes(1);

        await act(async () => {
            jest.advanceTimersByTime(10_000);
            await Promise.resolve();
        });
        expect(reportMock).toHaveBeenCalledTimes(2);
        expect(reportMock).toHaveBeenLastCalledWith(expect.objectContaining({ position: secondPosition }));

        act(() => tree!.unmount());
    });

    it('never reports a position that is no longer fresh', async () => {
        const stalePosition = {
            ...firstPosition,
            timestamp: Date.now() - 20_001,
        };
        const Harness = () => {
            useDriverLocationReporter({ enabled: true, car, position: stalePosition });
            return null;
        };

        let tree: renderer.ReactTestRenderer;
        await act(async () => {
            tree = renderer.create(<Harness />);
            await Promise.resolve();
        });
        await act(async () => {
            jest.advanceTimersByTime(20_000);
            await Promise.resolve();
        });

        expect(reportMock).not.toHaveBeenCalled();
        act(() => tree!.unmount());
    });
});
