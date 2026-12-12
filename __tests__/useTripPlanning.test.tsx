jest.mock('../src/services/authService', () => ({
  getAuthBearerToken: jest.fn(async () => null),
}));

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import {
  useTripPlanning,
  type RideTypeOption,
  type TripPlanningLocation,
  type TripPlanningSelection,
} from '../src/hooks/useTripPlanning';
import type { EstimateTripInput, EstimateTripResult } from '../src/services/tripEstimateService';

const origin: TripPlanningLocation = {
  latitude: 21.5,
  longitude: -104.89,
  displayName: 'Origen demo',
};

const destination: TripPlanningLocation = {
  latitude: 21.51,
  longitude: -104.88,
  displayName: 'Destino demo',
};

const rideTypes: RideTypeOption[] = [
  { id: '0', type: 'Go Lite', price: 18, duration: 45 },
  { id: '1', type: 'Go Black', price: 32, duration: 30 },
];

type EstimateTripFn = (input: EstimateTripInput) => Promise<EstimateTripResult>;

interface HookHarnessProps {
  origin: TripPlanningLocation | null;
  destination: TripPlanningLocation | null;
  rideTypes?: RideTypeOption[];
  estimateTripFn: EstimateTripFn;
}

interface HarnessState {
  selectedTypeId: string;
  effectiveDistanceKm: number;
  durationMin: number;
  isEstimating: boolean;
  isConfirming: boolean;
  estimateError: string | null;
  confirmationError: string | null;
  selectedPrice: number | null;
  hasBackendFare: boolean;
  isFallbackFare: boolean;
  statusMessage: string;
  onSelectType: (nextTypeId: string) => void;
  onChangeQuoteAdjustment: (nextPercent: number) => void;
  confirmTrip: (
    onConfirm?: (selection: TripPlanningSelection) => Promise<void> | void,
  ) => Promise<boolean>;
}

const harnessState: HarnessState = {
  selectedTypeId: '',
  effectiveDistanceKm: 0,
  durationMin: 0,
  isEstimating: false,
  isConfirming: false,
  estimateError: null,
  confirmationError: null,
  selectedPrice: null,
  hasBackendFare: false,
  isFallbackFare: false,
  statusMessage: '',
  onSelectType: () => {},
  onChangeQuoteAdjustment: () => {},
  confirmTrip: async () => false,
};

const HookHarness = ({ origin, destination, rideTypes: availableRideTypes, estimateTripFn }: HookHarnessProps) => {
  const result = useTripPlanning({
    origin,
    destination,
    rideTypes: availableRideTypes,
    estimateTripFn,
  });

  harnessState.selectedTypeId = result.selectedTypeId;
  harnessState.effectiveDistanceKm = result.effectiveDistanceKm;
  harnessState.durationMin = result.durationMin;
  harnessState.isEstimating = result.isEstimating;
  harnessState.isConfirming = result.isConfirming;
  harnessState.estimateError = result.estimateError;
  harnessState.confirmationError = result.confirmationError;
  harnessState.selectedPrice = result.selectedPrice;
  harnessState.hasBackendFare = result.hasBackendFare;
  harnessState.isFallbackFare = result.isFallbackFare;
  harnessState.statusMessage = result.statusMessage;
  harnessState.onSelectType = result.onSelectType;
  harnessState.onChangeQuoteAdjustment = result.onChangeQuoteAdjustment;
  harnessState.confirmTrip = result.confirmTrip;

  return null;
};

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe('useTripPlanning', () => {
  let renderer: ReactTestRenderer | null = null;

  afterEach(() => {
    if (renderer) {
      act(() => {
        renderer?.unmount();
      });
      renderer = null;
    }

    jest.clearAllMocks();
  });

  it('carga la tarifa aproximada y confirma el viaje con un payload validado', async () => {
    const estimateTripFn = jest.fn(async ({ rideType }: EstimateTripInput) => {
      return {
        amount: rideType === 'Go Black' ? 180 : 120,
        distanceKm: 5.4,
      };
    });
    const onConfirm = jest.fn(async () => undefined);

    await act(async () => {
      renderer = create(
        <HookHarness
          origin={origin}
          destination={destination}
          rideTypes={rideTypes}
          estimateTripFn={estimateTripFn}
        />, 
      );
      await flushMicrotasks();
    });

    expect(estimateTripFn).toHaveBeenCalledTimes(2);
    expect(harnessState.selectedPrice).toBe(120);
    expect(harnessState.hasBackendFare).toBe(true);
    expect(harnessState.estimateError).toBeNull();

    await act(async () => {
      const confirmed = await harnessState.confirmTrip(onConfirm);
      expect(confirmed).toBe(true);
      await flushMicrotasks();
    });

    expect(onConfirm).toHaveBeenCalledWith({
      serviceType: 'Go Lite',
      price: 120,
      distanceKm: 5.4,
      baseFare: 120,
      multiplierApplied: 1,
    });
  });

  it('expone un error claro cuando no puede estimar la tarifa', async () => {
    const estimateTripFn = jest.fn(async () => {
      throw new Error('Servidor temporalmente no disponible');
    });

    await act(async () => {
      renderer = create(
        <HookHarness
          origin={origin}
          destination={destination}
          rideTypes={rideTypes}
          estimateTripFn={estimateTripFn}
        />,
      );
      await flushMicrotasks();
    });

    expect(harnessState.hasBackendFare).toBe(false);
    expect(harnessState.isFallbackFare).toBe(true);
    // selectedPrice falls back to hardcoded price when backend fails
    expect(harnessState.selectedPrice).toBe(18);
    expect(harnessState.estimateError).toBe(
      'No pudimos calcular la tarifa aproximada. Revisa tu conexión e intenta de nuevo.',
    );
  });

  it('valida que origen y destino estén presentes antes de confirmar', async () => {
    const estimateTripFn = jest.fn(async () => ({ amount: 120, distanceKm: 5.4 }));
    const onConfirm = jest.fn(async () => undefined);

    await act(async () => {
      renderer = create(
        <HookHarness
          origin={null}
          destination={destination}
          rideTypes={rideTypes}
          estimateTripFn={estimateTripFn}
        />,
      );
      await flushMicrotasks();
    });

    await act(async () => {
      const confirmed = await harnessState.confirmTrip(onConfirm);
      expect(confirmed).toBe(false);
      await flushMicrotasks();
    });

    expect(onConfirm).not.toHaveBeenCalled();
    expect(harnessState.confirmationError).toBe('Selecciona el origen antes de continuar.');
  });

  it('muestra un error claro si la confirmación falla', async () => {
    const estimateTripFn = jest.fn(async () => ({ amount: 120, distanceKm: 5.4 }));

    await act(async () => {
      renderer = create(
        <HookHarness
          origin={origin}
          destination={destination}
          rideTypes={rideTypes}
          estimateTripFn={estimateTripFn}
        />,
      );
      await flushMicrotasks();
    });

    await act(async () => {
      const confirmed = await harnessState.confirmTrip(async () => {
        throw new Error('No se pudo guardar la preferencia del pasajero');
      });
      expect(confirmed).toBe(false);
      await flushMicrotasks();
    });

    expect(harnessState.confirmationError).toBe(
      'No pudimos confirmar el viaje. Intenta de nuevo. No se pudo guardar la preferencia del pasajero',
    );
  });
});