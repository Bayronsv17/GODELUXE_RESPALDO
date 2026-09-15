import { AppAlert as Alert } from '../../store/useAppDialogStore';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type { Car } from '../../types';
import { useTripActions } from '../useTripActions';
import { claimDriverTrip, setDriverAvailability } from '../../services/driverApiService';
import { useDriverStore } from '../../store/useDriverStore';
import { useOfflineQueueStore } from '../../store/useOfflineQueueStore';
import { useOrderStore } from '../../store/useOrderStore';

jest.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (_key: string, fallback: string) => fallback,
    }),
}));

jest.mock('../../services/driverApiService', () => ({
    claimDriverTrip: jest.fn(),
    setDriverAvailability: jest.fn(),
    submitDriverPassengerFeedback: jest.fn(),
    transitionDriverTrip: jest.fn(),
}));

jest.mock('../../services/dndService', () => ({
    enterDrivingMode: jest.fn(async () => undefined),
    exitDrivingMode: jest.fn(async () => undefined),
}));

const availabilityMock = setDriverAvailability as jest.MockedFunction<typeof setDriverAvailability>;

const car: Car = {
    id: 'car-1',
    type: 'Go Deluxe',
    isActive: false,
    userId: 'driver-1',
    orderID: null,
};

const freshPosition = {
    latitude: 21.504165,
    longitude: -104.894588,
    heading: 0,
};

type HookOptions = Parameters<typeof useTripActions>[0];
let hookResult: ReturnType<typeof useTripActions>;
let mountedTree: renderer.ReactTestRenderer | undefined;

const HookHarness = ({ options }: { options: HookOptions }) => {
    hookResult = useTripActions(options);
    return null;
};

const renderHook = async (overrides: Partial<HookOptions> = {}) => {
    const options: HookOptions = {
        car,
        setCar: jest.fn(),
        driverLocation: null,
        clearTravelInfo: jest.fn(),
        refreshOffers: jest.fn(async () => undefined),
        ...overrides,
    };

    let tree: renderer.ReactTestRenderer;
    await act(async () => {
        tree = renderer.create(<HookHarness options={options} />);
        await Promise.resolve();
    });
    mountedTree = tree!;
    return { options };
};

describe('useTripActions availability location', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        useOfflineQueueStore.setState({ isConnected: true });
        useDriverStore.setState({ car, carId: car.id });
        useOrderStore.getState().resetOrderState();
        useOrderStore.setState({ financiallyBlocked: false });
        availabilityMock.mockResolvedValue({ car: { ...car, isActive: true } });
        jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    });

    afterEach(() => {
        if (mountedTree) {
            act(() => mountedTree?.unmount());
            mountedTree = undefined;
        }
        jest.restoreAllMocks();
    });

    it('offers payment setup without activating the driver or showing the raw English server error', async () => {
        availabilityMock.mockRejectedValueOnce(Object.assign(new Error('Connect a bank account and backup card before accepting trips'), { code: 'DRIVER_FINANCIAL_SETUP_REQUIRED' }));
        const { options } = await renderHook({ driverLocation: freshPosition });
        await act(async () => { await hookResult.toggleAvailability(); });
        expect(hookResult.paymentSetupRequired).toBe(true);
        expect(useOrderStore.getState().driverStatus).toBe('OFFLINE');
        expect(options.setCar).not.toHaveBeenCalled();
        expect(Alert.alert).not.toHaveBeenCalled();
        act(() => hookResult.dismissPaymentSetup());
        expect(hookResult.paymentSetupRequired).toBe(false);
    });

    it('lets a prepared offer return after a failed claim without a decline cooldown', async () => {
        const offer = {
            id: 'payment-race', type: 'Go Deluxe', userId: 'passenger',
            status: 'PENDING' as const, createdAt: new Date().toISOString(),
            originLatitude: 21.5, originLongitude: -104.9,
            destLatitude: 21.6, destLongitude: -104.8,
        };
        const claimMock = claimDriverTrip as jest.MockedFunction<typeof claimDriverTrip>;
        claimMock.mockRejectedValueOnce(Object.assign(new Error('Trip payment method is not ready for assignment'), { code: 'ORDER_PAYMENT_UNRESOLVED' }));
        useOrderStore.setState({ driverStatus: 'ONLINE', ordersQueue: [offer] });
        const { options } = await renderHook();
        await act(async () => { await hookResult.handleAccept(); });
        expect(useOrderStore.getState().ordersQueue).toEqual([]);
        expect(useOrderStore.getState().declinedOrderTimestamps[offer.id]).toBeUndefined();
        expect(useOrderStore.getState().driverStatus).toBe('ONLINE');
        expect(options.refreshOffers).toHaveBeenCalled();
        act(() => useOrderStore.getState().setOrdersQueue([{ ...offer, paymentProvider: 'STRIPE', paymentStatus: 'AUTHORIZED' }]));
        expect(useOrderStore.getState().ordersQueue).toHaveLength(1);
    });

    it('uses the existing live position without requesting another fix', async () => {
        const refreshDriverLocation = jest.fn(async () => freshPosition);
        const { options } = await renderHook({
            driverLocation: freshPosition,
            refreshDriverLocation,
        });

        await act(async () => {
            await hookResult.toggleAvailability();
        });

        expect(refreshDriverLocation).not.toHaveBeenCalled();
        expect(availabilityMock).toHaveBeenCalledWith(expect.objectContaining({
            carId: car.id,
            isAvailable: true,
            position: freshPosition,
        }));
        expect(options.setCar).toHaveBeenCalledWith(expect.objectContaining({ isActive: true }));
        expect(useOrderStore.getState().driverStatus).toBe('ONLINE');
        expect(useOrderStore.getState().isTogglingAvailability).toBe(false);
    });

    it('waits for one fresh GPS fix before becoming available', async () => {
        let resolveLocation!: (position: typeof freshPosition | null) => void;
        const refreshDriverLocation = jest.fn(() => new Promise<typeof freshPosition | null>((resolve) => {
            resolveLocation = resolve;
        }));
        await renderHook({ refreshDriverLocation });

        let togglePromise!: Promise<void>;
        act(() => {
            togglePromise = hookResult.toggleAvailability();
        });
        expect(useOrderStore.getState().isTogglingAvailability).toBe(true);
        expect(refreshDriverLocation).toHaveBeenCalledTimes(1);
        expect(availabilityMock).not.toHaveBeenCalled();

        await act(async () => {
            resolveLocation(freshPosition);
            await togglePromise;
        });

        expect(availabilityMock).toHaveBeenCalledTimes(1);
        expect(availabilityMock).toHaveBeenCalledWith(expect.objectContaining({
            isAvailable: true,
            position: freshPosition,
        }));
        expect(Alert.alert).not.toHaveBeenCalled();
        expect(useOrderStore.getState().driverStatus).toBe('ONLINE');
        expect(useOrderStore.getState().isTogglingAvailability).toBe(false);
    });

    it('blocks a double tap while the GPS request is pending', async () => {
        let resolveLocation!: (position: typeof freshPosition | null) => void;
        const refreshDriverLocation = jest.fn(() => new Promise<typeof freshPosition | null>((resolve) => {
            resolveLocation = resolve;
        }));
        await renderHook({ refreshDriverLocation });

        let first!: Promise<void>;
        let second!: Promise<void>;
        act(() => {
            first = hookResult.toggleAvailability();
            second = hookResult.toggleAvailability();
        });
        expect(refreshDriverLocation).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveLocation(freshPosition);
            await Promise.all([first, second]);
        });

        expect(availabilityMock).toHaveBeenCalledTimes(1);
    });

    it('does not become available if the driver vehicle changes while GPS is pending', async () => {
        let resolveLocation!: (position: typeof freshPosition | null) => void;
        const refreshDriverLocation = jest.fn(() => new Promise<typeof freshPosition | null>((resolve) => {
            resolveLocation = resolve;
        }));
        await renderHook({ refreshDriverLocation });

        let togglePromise!: Promise<void>;
        act(() => {
            togglePromise = hookResult.toggleAvailability();
        });
        useDriverStore.setState({ car: null, carId: null });

        await act(async () => {
            resolveLocation(freshPosition);
            await togglePromise;
        });

        expect(availabilityMock).not.toHaveBeenCalled();
        expect(useOrderStore.getState().driverStatus).toBe('OFFLINE');
        expect(useOrderStore.getState().isTogglingAvailability).toBe(false);
    });

    it('stays offline and calls no backend when a current fix is unavailable', async () => {
        const refreshDriverLocation = jest.fn(async () => null);
        await renderHook({ refreshDriverLocation });

        await act(async () => {
            await hookResult.toggleAvailability();
        });

        expect(availabilityMock).not.toHaveBeenCalled();
        expect(useOrderStore.getState().driverStatus).toBe('OFFLINE');
        expect(useOrderStore.getState().isTogglingAvailability).toBe(false);
        expect(Alert.alert).toHaveBeenCalledWith(
            'Ubicación requerida',
            'No pudimos obtener una ubicación GPS reciente. Activa la ubicación precisa y vuelve a intentarlo.',
        );
    });

    it('can end a shift without requesting GPS', async () => {
        useOrderStore.setState({ driverStatus: 'ONLINE' });
        availabilityMock.mockResolvedValueOnce({ car: { ...car, isActive: false } });
        const refreshDriverLocation = jest.fn(async () => freshPosition);
        await renderHook({ refreshDriverLocation });

        await act(async () => {
            await hookResult.toggleAvailability();
        });

        expect(refreshDriverLocation).not.toHaveBeenCalled();
        expect(availabilityMock).toHaveBeenCalledWith(expect.objectContaining({
            isAvailable: false,
            position: undefined,
        }));
        expect(useOrderStore.getState().driverStatus).toBe('OFFLINE');
    });

    it('never sends a claim for an expired offer left on screen', async () => {
        useOrderStore.setState({ ordersQueue: [{ id: 'expired', status: 'PENDING', type: 'Go Deluxe', userId: 'passenger',
            originLatitude: 0, originLongitude: 0, destLatitude: 1, destLongitude: 1,
            createdAt: new Date(Date.now() - 120_000).toISOString(), updatedAt: new Date().toISOString() }] });
        await renderHook();
        await act(async () => { await hookResult.handleAccept(); });
        expect(claimDriverTrip).not.toHaveBeenCalled();
        expect(useOrderStore.getState().ordersQueue).toEqual([]);
    });

    it('allows authoritative discovery to restore an offer rejected before payment readiness', async () => {
        const offer = { id: 'conflict', status: 'PENDING' as const, type: 'Go Deluxe', userId: 'passenger',
            originLatitude: 0, originLongitude: 0, destLatitude: 1, destLongitude: 1, createdAt: new Date().toISOString() };
        useOrderStore.setState({ ordersQueue: [offer] });
        jest.mocked(claimDriverTrip).mockRejectedValueOnce(new Error('state changed'));
        await renderHook();
        await act(async () => { await hookResult.handleAccept(); });
        useOrderStore.getState().setOrdersQueue([offer]);
        expect(useOrderStore.getState().ordersQueue).toEqual([offer]);
    });
});
