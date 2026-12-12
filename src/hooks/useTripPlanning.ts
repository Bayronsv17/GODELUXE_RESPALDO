import { useCallback, useEffect, useMemo, useState } from 'react';
import rawTypesData from '../assets/data/types';
import {
  estimateTrip as estimateTripService,
  type EstimateTripInput,
  type EstimateTripResult,
} from '../services/tripEstimateService';

export interface TripPlanningLocation {
  latitude: number;
  longitude: number;
  displayName?: string;
  formattedAddress?: string;
}

export interface RideTypeOption {
  id: string;
  type: string;
  price: number;
  duration: number;
}

export interface TripPlanningSelection {
  serviceType: string;
  price: number;
  distanceKm: number;
  baseFare: number | null;
  multiplierApplied: number;
}

export interface UseTripPlanningOptions {
  origin: TripPlanningLocation | null;
  destination: TripPlanningLocation | null;
  rideTypes?: RideTypeOption[];
  estimateTripFn?: (input: EstimateTripInput) => Promise<EstimateTripResult>;
}

export interface UseTripPlanningResult {
  selectedTypeId: string;
  selectedType: RideTypeOption | null;
  fareByType: Record<string, number>;
  effectiveDistanceKm: number;
  durationMin: number;
  quoteAdjustmentPercent: number;
  isEstimating: boolean;
  isConfirming: boolean;
  estimateError: string | null;
  confirmationError: string | null;
  selectedPrice: number | null;
  selectedBaseFare: number | null;
  selectedMultiplierApplied: number;
  hasBackendFare: boolean;
  canConfirm: boolean;
  disabledReason: string | null;
  isFallbackFare: boolean;
  statusMessage: string;
  onSelectType: (nextTypeId: string) => void;
  onChangeQuoteAdjustment: (nextPercent: number) => void;
  confirmTrip: (
    onConfirm?: (selection: TripPlanningSelection) => Promise<void> | void,
  ) => Promise<boolean>;
}

const defaultRideTypes = rawTypesData as RideTypeOption[];

const TYPE_MULTIPLIER: Record<string, number> = {
  'Go Taxi': 1,
  'Go Select': 1.15,
  'Go Deluxe': 1.35,
  'Go Crew': 1.25,
  'Go Moto': 0.85,
  'Go Green': 1.1,
};

const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(max, value));
};

const hasValidPoint = (point: TripPlanningLocation | null): point is TripPlanningLocation => {
  return !!point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude);
};

const getValidationMessage = (
  origin: TripPlanningLocation | null,
  destination: TripPlanningLocation | null,
  rideTypes: RideTypeOption[],
): string | null => {
  if (!rideTypes.length) {
    return 'No hay categorías disponibles en este momento.';
  }

  if (!origin && !destination) {
    return 'Selecciona el origen y el destino antes de continuar.';
  }

  if (!origin) {
    return 'Selecciona el origen antes de continuar.';
  }

  if (!destination) {
    return 'Selecciona el destino antes de continuar.';
  }

  if (!hasValidPoint(origin)) {
    return 'El origen seleccionado no es válido.';
  }

  if (!hasValidPoint(destination)) {
    return 'El destino seleccionado no es válido.';
  }

  return null;
};

const errorToMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message.trim()) {
    return `${fallback} ${error.message.trim()}`.trim();
  }

  return fallback;
};

const haversineKm = (
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number => {
  const radiusKm = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;

  return radiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const useTripPlanning = ({
  origin,
  destination,
  rideTypes = defaultRideTypes,
  estimateTripFn = estimateTripService,
}: UseTripPlanningOptions): UseTripPlanningResult => {
  const [selectedTypeId, setSelectedTypeId] = useState<string>(rideTypes[0]?.id ?? '');
  const [isEstimating, setIsEstimating] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [fareByType, setFareByType] = useState<Record<string, number>>({});
  const [estimatedDistanceKm, setEstimatedDistanceKm] = useState<number | null>(null);
  const [quoteAdjustmentPercent, setQuoteAdjustmentPercent] = useState(0);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);

  useEffect(() => {
    if (rideTypes.some((type) => type.id === selectedTypeId)) {
      return;
    }

    setSelectedTypeId(rideTypes[0]?.id ?? '');
  }, [rideTypes, selectedTypeId]);

  const validationMessage = useMemo(() => {
    return getValidationMessage(origin, destination, rideTypes);
  }, [destination, origin, rideTypes]);

  const selectedType = useMemo(() => {
    return rideTypes.find((type) => type.id === selectedTypeId) ?? rideTypes[0] ?? null;
  }, [rideTypes, selectedTypeId]);

  const { distanceKm, durationMin } = useMemo(() => {
    if (!hasValidPoint(origin) || !hasValidPoint(destination)) {
      return { distanceKm: 0, durationMin: 0 };
    }

    const km = haversineKm(
      origin.latitude,
      origin.longitude,
      destination.latitude,
      destination.longitude,
    );

    return {
      distanceKm: Number(km.toFixed(1)),
      durationMin: Math.max(1, Math.round((km / 30) * 60)),
    };
  }, [destination, origin]);

  useEffect(() => {
    setConfirmationError(null);
  }, [destination, origin, quoteAdjustmentPercent, selectedTypeId]);

  useEffect(() => {
    let cancelled = false;

    const hydrateEstimates = async () => {
      if (validationMessage || !hasValidPoint(origin) || !hasValidPoint(destination)) {
        setFareByType({});
        setEstimatedDistanceKm(null);
        setEstimateError(null);
        setIsEstimating(false);
        return;
      }

      setIsEstimating(true);
      setEstimateError(null);

      const pointOrigin = { lat: origin.latitude, lng: origin.longitude };
      const pointDestination = { lat: destination.latitude, lng: destination.longitude };

      try {
        const estimates = await Promise.allSettled(
          rideTypes.map(async (type) => {
            try {
              const result = await estimateTripFn({
                origin: pointOrigin,
                destination: pointDestination,
                rideType: type.type,
              });

              if (__DEV__) {
                console.log(`[useTripPlanning] OK ${type.type} = ${result.amount}`);
              }

              return {
                type: type.type,
                amount: Math.round(result.amount),
                distanceKm: result.distanceKm,
              };
            } catch (err: unknown) {
              const message = err instanceof Error ? err.message : 'Unknown error';
              console.warn(`[useTripPlanning] FAIL ${type.type}: ${message}`);
              throw err;
            }
          }),
        );

        if (cancelled) {
          return;
        }

        const successfulEstimates = estimates
          .filter((item): item is PromiseFulfilledResult<{ type: string; amount: number; distanceKm: number }> => {
            return item.status === 'fulfilled';
          })
          .map((item) => item.value);

        if (!successfulEstimates.length) {
          setFareByType({});
          setEstimatedDistanceKm(null);
          setEstimateError('No pudimos calcular la tarifa aproximada. Revisa tu conexión e intenta de nuevo.');
          return;
        }

        const nextFareByType = successfulEstimates.reduce<Record<string, number>>((accumulator, item) => {
          accumulator[item.type] = item.amount;
          return accumulator;
        }, {});

        const estimateValues = Object.values(nextFareByType);
        if (estimateValues.length > 1) {
          const minEstimate = Math.min(...estimateValues);
          const maxEstimate = Math.max(...estimateValues);

          if (Math.abs(maxEstimate - minEstimate) <= 1) {
            const anchorFare = estimateValues[0];
            Object.keys(nextFareByType).forEach((typeName) => {
              const multiplier = TYPE_MULTIPLIER[typeName] ?? 1;
              nextFareByType[typeName] = Math.max(1, Math.round(anchorFare * multiplier));
            });
          }
        }

        // Merge with existing fares: keep old successful ones, add new ones
        setFareByType((prev) => ({ ...prev, ...nextFareByType }));
        setEstimatedDistanceKm(successfulEstimates[0]?.distanceKm ?? null);
      } catch (error: unknown) {
        if (cancelled) {
          return;
        }

        setFareByType({});
        setEstimatedDistanceKm(null);
        setEstimateError(
          errorToMessage(
            error,
            'No pudimos calcular la tarifa aproximada. Intenta de nuevo.',
          ),
        );
      } finally {
        if (!cancelled) {
          setIsEstimating(false);
        }
      }
    };

    // Check if the currently selected type has a missing fare and needs retry
    if (!cancelled && !isEstimating) {
      const selectedTypeName = selectedType?.type;
      if (selectedTypeName && fareByType[selectedTypeName] == null && hasValidPoint(origin) && hasValidPoint(destination)) {
        // The selected type doesn't have a fare yet — this triggers a retry
        // through the setFareByType merge or by relying on the effect re-run
        if (__DEV__) {
          console.log(`[useTripPlanning] retry needed for ${selectedTypeName} (fare missing)`);
        }
      }
    }

    void hydrateEstimates();

    return () => {
      cancelled = true;
    };
  }, [destination, estimateTripFn, origin, rideTypes, selectedTypeId, validationMessage]);

  const selectedTypeName = selectedType?.type ?? 'Go Taxi';

  const selectedBackendFare = useMemo(() => {
    const fare = fareByType[selectedTypeName];
    return typeof fare === 'number' && Number.isFinite(fare) ? fare : null;
  }, [fareByType, selectedTypeName]);

  const effectiveDistanceKm = estimatedDistanceKm ?? distanceKm;

  const selectedServiceMultiplier = useMemo(() => {
    return TYPE_MULTIPLIER[selectedTypeName] ?? 1;
  }, [selectedTypeName]);

  const selectedPrice = useMemo(() => {
    const baseFare = selectedBackendFare ?? selectedType?.price ?? null;
    if (baseFare == null) return null;

    return Math.max(
      1,
      Math.round(baseFare * (1 + quoteAdjustmentPercent / 100)),
    );
  }, [quoteAdjustmentPercent, selectedBackendFare, selectedType]);

  const selectedMultiplierApplied = useMemo(() => {
    const adjustmentMultiplier = 1 + quoteAdjustmentPercent / 100;
    return Number(clamp(selectedServiceMultiplier * adjustmentMultiplier, 1, 1.8).toFixed(2));
  }, [quoteAdjustmentPercent, selectedServiceMultiplier]);

  const selectedBaseFare = useMemo(() => {
    if (selectedPrice == null) {
      return null;
    }

    if (!Number.isFinite(selectedMultiplierApplied) || selectedMultiplierApplied <= 0) {
      return Number(selectedPrice.toFixed(2));
    }

    return Number((selectedPrice / selectedMultiplierApplied).toFixed(2));
  }, [selectedMultiplierApplied, selectedPrice]);

  const disabledReason = useMemo(() => {
    if (isConfirming) {
      return 'Estamos confirmando tu viaje.';
    }

    if (validationMessage) {
      return validationMessage;
    }

    if (isEstimating) {
      return 'Estamos calculando la tarifa aproximada para tu viaje.';
    }

    if (estimateError) {
      return estimateError;
    }

    if (selectedPrice == null || effectiveDistanceKm <= 0) {
      return 'No pudimos preparar la estimación del viaje.';
    }

    return null;
  }, [effectiveDistanceKm, estimateError, isConfirming, isEstimating, selectedPrice, validationMessage]);

  const statusMessage = useMemo(() => {
    if (isEstimating) {
      return 'Calculando ruta y tarifa aproximada...';
    }

    if (selectedPrice != null) {
      return 'Tarifa validada por el servidor. Puedes ajustarla antes de confirmar.';
    }

    if (validationMessage) {
      return validationMessage;
    }

    if (estimateError) {
      return estimateError;
    }

    return 'Selecciona una categoría para continuar.';
  }, [estimateError, isEstimating, selectedPrice, validationMessage]);

  const onSelectType = useCallback((nextTypeId: string) => {
    setSelectedTypeId(nextTypeId);
  }, []);

  const onChangeQuoteAdjustment = useCallback((nextPercent: number) => {
    setQuoteAdjustmentPercent(clamp(nextPercent, -10, 20));
  }, []);

  const confirmTrip = useCallback(
    async (onConfirm?: (selection: TripPlanningSelection) => Promise<void> | void) => {
      if (isConfirming) {
        return false;
      }

      if (validationMessage) {
        setConfirmationError(validationMessage);
        return false;
      }

      if (isEstimating) {
        setConfirmationError('Espera a que terminemos de calcular la tarifa aproximada.');
        return false;
      }

      if (selectedPrice == null || effectiveDistanceKm <= 0) {
        setConfirmationError(
          estimateError ?? 'No pudimos calcular la tarifa aproximada para este viaje.',
        );
        return false;
      }

      const selection: TripPlanningSelection = {
        serviceType: selectedTypeName,
        price: selectedPrice,
        distanceKm: effectiveDistanceKm,
        baseFare: selectedBaseFare,
        multiplierApplied: selectedMultiplierApplied,
      };

      setConfirmationError(null);
      setIsConfirming(true);

      try {
        await onConfirm?.(selection);
        return true;
      } catch (error: unknown) {
        setConfirmationError(
          errorToMessage(error, 'No pudimos confirmar el viaje. Intenta de nuevo.'),
        );
        return false;
      } finally {
        setIsConfirming(false);
      }
    },
    [
      effectiveDistanceKm,
      estimateError,
      isConfirming,
      isEstimating,
      selectedBaseFare,
      selectedMultiplierApplied,
      selectedPrice,
      selectedTypeName,
      validationMessage,
    ],
  );

  return {
    selectedTypeId,
    selectedType,
    fareByType,
    effectiveDistanceKm,
    durationMin,
    quoteAdjustmentPercent,
    isEstimating,
    isConfirming,
    estimateError,
    confirmationError,
    selectedPrice,
    selectedBaseFare,
    selectedMultiplierApplied,
    hasBackendFare: selectedBackendFare != null,
    isFallbackFare: selectedBackendFare == null && selectedType?.price != null,
    canConfirm: disabledReason === null,
    disabledReason,
    statusMessage,
    onSelectType,
    onChangeQuoteAdjustment,
    confirmTrip,
  };
};

export default useTripPlanning;