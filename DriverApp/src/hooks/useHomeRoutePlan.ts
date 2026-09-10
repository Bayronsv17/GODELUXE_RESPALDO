import { useMemo } from 'react';
import type { DriverStatus, Order } from '../types';

export interface MapCoordinate {
  latitude: number;
  longitude: number;
}

export type RouteMode = 'none' | 'preview' | 'pickup' | 'destination';

interface RoutePointMarkerConfig {
  coordinate: MapCoordinate;
  kind: 'pickup' | 'destination';
  label: string;
  title: string;
}

export type RoutePlan = {
  mode: RouteMode;
  key: string;
  origin: MapCoordinate;
  destination: MapCoordinate;
  waypoints?: MapCoordinate[];
  markers: RoutePointMarkerConfig[];
} | null;

const shouldRouteToPickup = (status: DriverStatus) =>
  status === 'ACCEPTED' || status === 'PICKING_UP_CLIENT';

const toMapCoordinate = (
  latitude: unknown,
  longitude: unknown,
): MapCoordinate | null => {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  return {
    latitude: Number(latitude.toFixed(4)),
    longitude: Number(longitude.toFixed(4)),
  };
};

interface UseHomeRoutePlanOptions {
  activeOrder: Order | null;
  previewOrder: Order | undefined;
  driverStatus: DriverStatus;
  visibleLocation: MapCoordinate | null;
  shouldShowPreview: boolean;
  mapsEnabled: boolean;
  pickupTitle: string;
  destinationTitle: string;
}

export const useHomeRoutePlan = ({
  activeOrder,
  previewOrder,
  driverStatus,
  visibleLocation,
  shouldShowPreview,
  mapsEnabled,
  pickupTitle,
  destinationTitle,
}: UseHomeRoutePlanOptions) => {
  const visibleLatitude = visibleLocation?.latitude;
  const visibleLongitude = visibleLocation?.longitude;

  return useMemo(() => {
    const originLocation = toMapCoordinate(visibleLatitude, visibleLongitude);
    const previewPickupLocation = previewOrder
      ? toMapCoordinate(
          previewOrder.originLatitude,
          previewOrder.originLongitude,
        )
      : null;
    const previewDestinationLocation = previewOrder
      ? toMapCoordinate(previewOrder.destLatitude, previewOrder.destLongitude)
      : null;

    let routeLifecycleKey = 'none';
    if (activeOrder) {
      if (shouldRouteToPickup(driverStatus))
        routeLifecycleKey = `${activeOrder.id}:pickup`;
      else if (driverStatus === 'ARRIVED')
        routeLifecycleKey = `${activeOrder.id}:arrived`;
      else if (driverStatus === 'STARTED')
        routeLifecycleKey = `${activeOrder.id}:destination`;
      else routeLifecycleKey = `${activeOrder.id}:none`;
    } else if (shouldShowPreview && previewOrder) {
      routeLifecycleKey = `${previewOrder.id}:preview`;
    }

    let routePlan: RoutePlan = null;
    if (mapsEnabled && activeOrder && originLocation) {
      const mode: RouteMode = shouldRouteToPickup(driverStatus)
        ? 'pickup'
        : 'destination';
      const destinationLocation =
        mode === 'pickup'
          ? toMapCoordinate(
              activeOrder.originLatitude,
              activeOrder.originLongitude,
            )
          : driverStatus === 'STARTED'
          ? toMapCoordinate(activeOrder.destLatitude, activeOrder.destLongitude)
          : null;

      if (destinationLocation) {
        routePlan = {
          mode,
          key: [
            activeOrder.id,
            mode,
            originLocation.latitude,
            originLocation.longitude,
            destinationLocation.latitude,
            destinationLocation.longitude,
          ].join(':'),
          origin: originLocation,
          destination: destinationLocation,
          markers: [
            {
              coordinate: destinationLocation,
              kind: mode === 'pickup' ? 'pickup' : 'destination',
              label: mode === 'pickup' ? 'A' : 'B',
              title: mode === 'pickup' ? pickupTitle : destinationTitle,
            },
          ],
        };
      }
    } else if (
      mapsEnabled &&
      shouldShowPreview &&
      previewOrder &&
      originLocation &&
      previewPickupLocation &&
      previewDestinationLocation
    ) {
      routePlan = {
        mode: 'preview',
        key: [
          previewOrder.id,
          'preview',
          originLocation.latitude,
          originLocation.longitude,
          previewPickupLocation.latitude,
          previewPickupLocation.longitude,
          previewDestinationLocation.latitude,
          previewDestinationLocation.longitude,
        ].join(':'),
        origin: originLocation,
        destination: previewDestinationLocation,
        waypoints: [previewPickupLocation],
        markers: [
          {
            coordinate: previewPickupLocation,
            kind: 'pickup',
            label: 'A',
            title: pickupTitle,
          },
          {
            coordinate: previewDestinationLocation,
            kind: 'destination',
            label: 'B',
            title: destinationTitle,
          },
        ],
      };
    }

    return {
      routeLifecycleKey,
      routePlan,
      previewOriginLocation: originLocation,
      previewPickupLocation,
      previewDestinationLocation,
    };
  }, [
    activeOrder,
    destinationTitle,
    driverStatus,
    mapsEnabled,
    pickupTitle,
    previewOrder,
    shouldShowPreview,
    visibleLatitude,
    visibleLongitude,
  ]);
};
