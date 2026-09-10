import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Animated } from 'react-native';
import type { DriverStatus } from '../src/types/driver';
import type { Car, Order } from '../src/types';

const mockHomeStateTripProps: Array<Record<string, unknown>> = [];
const mockHomeStateRequestProps: Array<Record<string, unknown>> = [];
const mockTripSummaryProps: Array<Record<string, unknown>> = [];
const mockRatingProps: Array<Record<string, any>> = [];
const mockSubmitPassengerRating = jest.fn();
const mockFinishCompletedFlow = jest.fn();
const mockHaversineDistanceKm = jest.fn(() => 999);
const mockSetCar = jest.fn();
const mockNoop = jest.fn();
const mockBootstrapOpenOrders = jest.fn(async (
  _car: Car,
  _signal?: AbortSignal,
  _getCurrentCar?: () => Car | null,
) => undefined);
const mockRefreshCurrentLocation = jest.fn(async () => mockDriverLocation);
const mockMapLifecycle = { mounts: 0, unmounts: 0 };

const mockDriverLocation = {
  latitude: 21.50004,
  longitude: -104.90004,
  heading: 90,
  accuracy: 8,
  timestamp: Date.now(),
};
let mockLiveLocation: typeof mockDriverLocation | null = mockDriverLocation;
let mockCachedLocation: typeof mockDriverLocation | null = null;
let mockHasFreshLocation = true;
let mockCurrentCar: Car | null = null;

const mockScenario: {
  driverStatus: DriverStatus;
  activeOrder: Order | null;
  ordersQueue: Order[];
  completedOrder: Order | null;
} = {
  driverStatus: 'ONLINE',
  activeOrder: null,
  ordersQueue: [],
  completedOrder: null,
};

jest.mock('../src/config/env', () => ({
  GOOGLE_MAPS_API_KEY: 'test-google-maps-key',
}));

jest.mock('../src/config/appConfig', () => ({
  APP_CONFIG: {
    LOCATION: {
      DEFAULT_REGION: {
        latitude: 21.5,
        longitude: -104.9,
        latitudeDelta: 0.04,
        longitudeDelta: 0.04,
      },
      NEAR_THRESHOLD_KM: 0.2,
    },
    ORDERS: {
      ALLOW_MANUAL_COMPLETE_WHEN_STARTED: true,
    },
  },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => {
      const translations: Record<string, string> = {
        'home.nav.turnLeft': 'Turn left',
        'home.headToPickup': 'Head to pickup',
        'trip.atPickup': 'At pickup point',
        'trip.routeUpdating': 'Route updating...',
      };
      return fallback ?? translations[key] ?? key;
    },
    i18n: {
      language: 'en',
      resolvedLanguage: 'en',
    },
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('react-native-maps', () => {
  const React = require('react');
  const { View } = require('react-native');

  const MockMapView = React.forwardRef((props: Record<string, unknown>, ref: unknown) => {
    React.useEffect(() => {
      mockMapLifecycle.mounts += 1;
      return () => {
        mockMapLifecycle.unmounts += 1;
      };
    }, []);
    React.useImperativeHandle(ref, () => ({
      animateToRegion: jest.fn(),
      fitToCoordinates: jest.fn(),
    }));
    return React.createElement(View, props);
  });

  return {
    __esModule: true,
    default: MockMapView,
    PROVIDER_GOOGLE: 'google',
    Marker: () => null,
    Polygon: () => null,
    Polyline: () => null,
    Circle: () => null,
  };
});

jest.mock('zustand/react/shallow', () => ({
  useShallow: (selector: unknown) => selector,
}));

jest.mock('../src/store/useDriverStore', () => ({
  useDriverStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
    driverAccount: {
      userId: 'driver-1',
      city: 'Tepic',
      earningsMultiplier: 1,
      firstName: 'Test',
      lastName: 'Driver',
    },
    car: mockCurrentCar,
    setCar: mockSetCar,
    photoUrl: null,
    lastLocation: null,
  }),
}));

jest.mock('../src/store/useOfflineQueueStore', () => ({
  useOfflineQueueStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
    isConnected: true,
  }),
}));

jest.mock('../src/store/useOrderStore', () => ({
  useOrderStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
    activeOrder: mockScenario.activeOrder,
    completedOrder: mockScenario.completedOrder,
    driverStatus: mockScenario.driverStatus,
    financiallyBlocked: false,
  }),
}));

jest.mock('../src/hooks/useDriverLocation', () => ({
  useDriverLocation: () => ({
    currentLocation: mockLiveLocation,
    liveLocation: mockLiveLocation,
    cachedLocation: mockCachedLocation,
    hasFreshLocation: mockHasFreshLocation,
    hasLocationPermission: true,
    locationPermissionDenied: false,
    showLocationDisclosure: false,
    handleAcceptLocationDisclosure: mockNoop,
    handleDeclineLocationDisclosure: mockNoop,
    refreshCurrentLocation: mockRefreshCurrentLocation,
  }),
  openLocationSettings: mockNoop,
}));

jest.mock('../src/hooks/useOrderDiscovery', () => ({
  useOrderDiscovery: () => ({
    ordersQueue: mockScenario.ordersQueue,
    refreshOffers: mockNoop,
    handleDecline: mockNoop,
  }),
}));

jest.mock('../src/hooks/useTripRecovery', () => ({
  useTripRecovery: () => ({ bootstrapOpenOrders: mockBootstrapOpenOrders }),
}));

jest.mock('../src/hooks/useActiveTrip', () => ({ useActiveTrip: mockNoop }));
jest.mock('../src/hooks/useDriverLocationReporter', () => ({ useDriverLocationReporter: mockNoop }));
jest.mock('../src/hooks/useDriverHomeMetrics', () => ({ useDriverHomeMetrics: mockNoop }));
jest.mock('../src/hooks/useDriverChatSync', () => ({ useDriverChatSync: mockNoop }));

jest.mock('../src/hooks/useTripActions', () => ({
  useTripActions: () => ({
    isTogglingAvailability: false,
    toggleAvailability: mockNoop,
    handleAccept: mockNoop,
    markOrderStarted: mockNoop,
    markOrderArrived: mockNoop,
    markOrderCompleted: mockNoop,
    finishCompletedFlow: mockFinishCompletedFlow,
    handleCancelTrip: mockNoop,
    submitPassengerRating: mockSubmitPassengerRating,
  }),
}));

jest.mock('../src/utils/locationUtils', () => ({
  haversineDistanceKm: mockHaversineDistanceKm,
}));

jest.mock('../src/services/amplifyConfig', () => ({
  client: { graphql: jest.fn() },
}));

jest.mock('../src/services/amplifyDataService', () => ({
  listUserCars: jest.fn(async () => []),
}));

jest.mock('../src/services/emergencyService', () => ({
  sendSOSAlert: jest.fn(),
}));

jest.mock('../src/utils/demandZonesService', () => ({
  // Demand zones are unrelated to route metrics; leave the request pending so
  // its background state update cannot race this isolated screen test.
  getDemandZones: jest.fn(() => new Promise(() => {})),
  DEMAND_COLORS: {},
}));

jest.mock('../src/components/CancelTripModal', () => () => null);
jest.mock('../src/components/PassengerPreferencesCard', () => () => null);
jest.mock('../src/components/HomeMenuSheet', () => ({ HomeMenuSheet: () => null }));
jest.mock('../src/components/HomeMap/RoutePointMarker', () => {
  const ReactRuntime = require('react');
  return {
    RoutePointMarker: (props: Record<string, unknown>) => ReactRuntime.createElement('RoutePointMarker', {
      ...props,
      testID: `route-marker-${props.kind}`,
    }),
  };
});
jest.mock('../src/components/HomeMap/UserLocationMarker', () => ({ UserLocationMarker: () => null }));
jest.mock('../src/components/home/HomeStateOffline', () => ({ HomeStateOffline: () => null }));
jest.mock('../src/components/home/HomeStateOnline', () => ({ HomeStateOnline: () => null }));

jest.mock('../src/components/home/HomeStateRequest', () => ({
  HomeStateRequest: (props: Record<string, unknown>) => {
    mockHomeStateRequestProps.push(props);
    return null;
  },
}));

jest.mock('../src/components/home/HomeStateTrip', () => ({
  HomeStateTrip: (props: Record<string, unknown>) => {
    mockHomeStateTripProps.push(props);
    return null;
  },
}));

jest.mock('../src/screens/TripSummaryScreen', () => (props: Record<string, unknown>) => {
  mockTripSummaryProps.push(props);
  return null;
});
jest.mock('../src/screens/RatingScreen', () => (props: Record<string, any>) => { mockRatingProps.push(props); return null; });
jest.mock('../src/screens/ChatScreen', () => () => null);

jest.mock('react-native-maps-directions', () => {
  const React = require('react');

  const MockDirections = (props: Record<string, unknown>) => React.createElement('MapViewDirections', {
    ...props,
    testID: props.onReady ? 'directions-main' : 'directions-halo',
  });

  return {
    __esModule: true,
    default: MockDirections,
  };
});

const HomeScreen = require('../src/screens/HomeScreen').default;

const pickupOrder: Order = {
  id: 'order-distance-1',
  type: 'GO_DELUXE',
  status: 'ACCEPTED',
  userId: 'passenger-1',
  originLatitude: 21.51,
  originLongitude: -104.89,
  destLatitude: 21.52,
  destLongitude: -104.88,
  originAddress: 'Pickup address',
  destAddress: 'Destination address',
  distance: 7.8,
};

const drivingResult = {
  distance: 2.34,
  duration: 7,
  legs: [
    {
      distance: { value: 2340 },
      duration: { value: 420 },
      steps: [
        {
          distance: { value: 180 },
          html_instructions: '<b>Turn left</b> onto Main Street',
          maneuver: 'turn-left',
        },
      ],
    },
  ],
};

const previewResult = {
  distance: 7.44,
  duration: 25,
  legs: [
    {
      distance: { value: 2340 },
      duration: { value: 420 },
      steps: [
        {
          distance: { value: 180 },
          html_instructions: 'Head to pickup',
          maneuver: 'straight',
        },
      ],
    },
    {
      // This deliberately differs from the quote to prove the preview uses
      // the quoted passenger trip distance instead of an inferred straight line.
      distance: { value: 5100 },
      duration: { value: 1080 },
      steps: [],
    },
  ],
};

const renderHome = () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<HomeScreen onSwitchAccount={mockNoop} />);
  });

  return renderer!;
};

const getLatestTripProps = () => mockHomeStateTripProps.at(-1)!;
const getLatestRequestProps = () => mockHomeStateRequestProps.at(-1)!;

describe('HomeScreen route distance handling', () => {
  beforeEach(() => {
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({
      start: jest.fn(),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
    jest.spyOn(Animated, 'spring').mockImplementation(() => ({
      start: jest.fn(),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
    mockHomeStateTripProps.length = 0;
    mockHomeStateRequestProps.length = 0;
    mockTripSummaryProps.length = 0;
    mockRatingProps.length = 0;
    mockSubmitPassengerRating.mockReset();
    mockFinishCompletedFlow.mockClear();
    mockHaversineDistanceKm.mockClear();
    mockNoop.mockClear();
    mockBootstrapOpenOrders.mockClear();
    mockMapLifecycle.mounts = 0;
    mockMapLifecycle.unmounts = 0;
    mockRefreshCurrentLocation.mockClear();
    mockDriverLocation.latitude = 21.50004;
    mockDriverLocation.longitude = -104.90004;
    mockDriverLocation.timestamp = Date.now();
    mockLiveLocation = mockDriverLocation;
    mockCachedLocation = null;
    mockHasFreshLocation = true;
    mockCurrentCar = null;
    mockScenario.driverStatus = 'ONLINE';
    mockScenario.activeOrder = null;
    mockScenario.ordersQueue = [];
    mockScenario.completedOrder = null;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('retains the completed trip after rejected feedback and clears it after a saved retry', async () => {
    mockScenario.completedOrder = { id: 'completed-1', status: 'COMPLETED' } as Order;
    const screen = renderHome();
    ReactTestRenderer.act(() => (mockTripSummaryProps.at(-1)!.onContinue as () => void)());
    const submit = mockRatingProps.at(-1)!.onSubmit;
    mockSubmitPassengerRating.mockRejectedValueOnce(new Error('offline'));
    await ReactTestRenderer.act(async () => { await expect(submit(5, '')).rejects.toThrow('offline'); });
    expect(mockFinishCompletedFlow).not.toHaveBeenCalled();
    mockSubmitPassengerRating.mockResolvedValueOnce(undefined);
    await ReactTestRenderer.act(async () => { await submit(5, ''); });
    expect(mockFinishCompletedFlow).toHaveBeenCalledTimes(1);
    ReactTestRenderer.act(() => screen.unmount());
  });

  it('bootstraps once per car identity and aborts the previous identity request', async () => {
    mockCurrentCar = {
      id: 'car-1',
      type: 'Go Deluxe',
      userId: 'driver-1',
      isActive: false,
      orderID: null,
    };

    let screen: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      screen = ReactTestRenderer.create(<HomeScreen onSwitchAccount={mockNoop} />);
      await Promise.resolve();
    });

    expect(mockBootstrapOpenOrders).toHaveBeenCalledTimes(1);
    const firstSignal = mockBootstrapOpenOrders.mock.calls[0][1]!;
    expect(firstSignal.aborted).toBe(false);

    mockCurrentCar = { ...mockCurrentCar, latitude: 21.51 };
    await ReactTestRenderer.act(async () => {
      screen!.update(<HomeScreen onSwitchAccount={mockNoop} />);
      await Promise.resolve();
    });

    expect(mockBootstrapOpenOrders).toHaveBeenCalledTimes(1);
    expect(firstSignal.aborted).toBe(false);

    mockCurrentCar = { ...mockCurrentCar, id: 'car-2' };
    await ReactTestRenderer.act(async () => {
      screen!.update(<HomeScreen onSwitchAccount={mockNoop} />);
      await Promise.resolve();
    });

    expect(mockBootstrapOpenOrders).toHaveBeenCalledTimes(2);
    expect(firstSignal.aborted).toBe(true);

    ReactTestRenderer.act(() => screen!.unmount());
  });

  it('shows complete route distance separately from the next maneuver while picking up', () => {
    mockScenario.driverStatus = 'PICKING_UP_CLIENT';
    mockScenario.activeOrder = pickupOrder;

    const renderer = renderHome();
    const directions = renderer.root.findByProps({ testID: 'directions-main' });

    ReactTestRenderer.act(() => {
      directions.props.onReady(drivingResult);
    });

    expect(getLatestTripProps()).toMatchObject({
      status: 'PICKING_UP_CLIENT',
      remainingDistance: '2.3 km',
      nextManeuverDistance: '180 m',
    });
  });

  it('keeps the route mounted from the last known location while requesting a fresh GPS fix', () => {
    mockScenario.driverStatus = 'PICKING_UP_CLIENT';
    mockScenario.activeOrder = pickupOrder;
    mockLiveLocation = null;
    mockCachedLocation = mockDriverLocation;
    mockHasFreshLocation = false;

    const renderer = renderHome();
    const directions = renderer.root.findByProps({ testID: 'directions-main' });

    expect(directions.props.origin).toEqual({ latitude: 21.5, longitude: -104.9 });
    expect(directions.props.destination).toEqual({ latitude: 21.51, longitude: -104.89 });
    expect(renderer.root.findAllByProps({ testID: 'route-marker-pickup' })).toHaveLength(1);
    expect(mockRefreshCurrentLocation).toHaveBeenCalledTimes(1);
  });

  it('builds the request route from driver to pickup to destination and uses route/quote metrics', () => {
    mockScenario.driverStatus = 'ONLINE';
    mockScenario.ordersQueue = [pickupOrder];

    const renderer = renderHome();
    const directions = renderer.root.findByProps({ testID: 'directions-main' });

    expect(directions.props.origin).toEqual({ latitude: 21.5, longitude: -104.9 });
    expect(directions.props.waypoints).toEqual([{ latitude: 21.51, longitude: -104.89 }]);
    expect(directions.props.destination).toEqual({ latitude: 21.52, longitude: -104.88 });

    ReactTestRenderer.act(() => {
      directions.props.onReady(previewResult);
    });

    expect(getLatestRequestProps()).toMatchObject({
      pickupDistanceMeters: 2340,
      pickupEtaMinutes: 7,
      // The current trip quote is 7.8 km, not the Directions leg's 5.1 km.
      tripDistanceMeters: 7800,
      tripEtaMinutes: 18,
      totalDistanceMeters: 10140,
      totalEtaMinutes: 25,
    });
    expect(mockHaversineDistanceKm).not.toHaveBeenCalled();
  });

  it('clears the prior route and instruction after reaching the pickup point', () => {
    mockScenario.driverStatus = 'PICKING_UP_CLIENT';
    mockScenario.activeOrder = pickupOrder;

    const renderer = renderHome();
    const directions = renderer.root.findByProps({ testID: 'directions-main' });

    ReactTestRenderer.act(() => {
      directions.props.onReady(drivingResult);
    });
    expect(getLatestTripProps().instructionTitle).toBe('Turn left');

    mockScenario.driverStatus = 'ARRIVED';
    ReactTestRenderer.act(() => {
      renderer.update(<HomeScreen onSwitchAccount={mockNoop} />);
    });

    expect(renderer.root.findAllByProps({ testID: 'directions-main' })).toHaveLength(0);
    expect(getLatestTripProps()).toMatchObject({
      status: 'ARRIVED',
      remainingDistance: 'At pickup point',
      nextManeuverDistance: null,
      isRouteUpdating: false,
      instructionTitle: 'Head to pickup',
    });
  });

  it('clears stale route metrics after a Directions error instead of showing the old route', () => {
    mockScenario.driverStatus = 'PICKING_UP_CLIENT';
    mockScenario.activeOrder = pickupOrder;

    const renderer = renderHome();
    const directions = renderer.root.findByProps({ testID: 'directions-main' });

    ReactTestRenderer.act(() => {
      directions.props.onReady(drivingResult);
    });
    expect(getLatestTripProps().remainingDistance).toBe('2.3 km');

    ReactTestRenderer.act(() => {
      directions.props.onError(new Error('Directions unavailable'));
    });

    expect(getLatestTripProps()).toMatchObject({
      remainingDistance: 'Route updating...',
      nextManeuverDistance: null,
      isRouteUpdating: true,
    });
  });

  it('rebuilds the native map for every semantic route phase in the complete trip lifecycle', () => {
    mockScenario.driverStatus = 'ONLINE';
    mockScenario.ordersQueue = [pickupOrder];

    const renderer = renderHome();

    expect(renderer.root.findAllByProps({ testID: 'directions-main' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ testID: 'directions-halo' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-pickup' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-destination' })).toHaveLength(1);
    expect(mockMapLifecycle).toEqual({ mounts: 1, unmounts: 0 });

    mockScenario.ordersQueue = [];
    mockScenario.driverStatus = 'PICKING_UP_CLIENT';
    mockScenario.activeOrder = pickupOrder;
    ReactTestRenderer.act(() => {
      renderer.update(<HomeScreen onSwitchAccount={mockNoop} />);
    });

    let directions = renderer.root.findByProps({ testID: 'directions-main' });
    expect(directions.props.origin).toEqual({ latitude: 21.5, longitude: -104.9 });
    expect(directions.props.destination).toEqual({ latitude: 21.51, longitude: -104.89 });
    expect(directions.props.waypoints).toBeUndefined();
    expect(renderer.root.findAllByProps({ testID: 'route-marker-pickup' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-destination' })).toHaveLength(0);
    expect(mockMapLifecycle).toEqual({ mounts: 2, unmounts: 1 });

    mockScenario.driverStatus = 'ARRIVED';
    mockScenario.activeOrder = { ...pickupOrder, status: 'ARRIVED' };
    ReactTestRenderer.act(() => {
      renderer.update(<HomeScreen onSwitchAccount={mockNoop} />);
    });

    expect(renderer.root.findAllByProps({ testID: 'directions-main' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'directions-halo' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-pickup' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-destination' })).toHaveLength(0);
    expect(mockMapLifecycle).toEqual({ mounts: 3, unmounts: 2 });

    mockScenario.driverStatus = 'STARTED';
    mockScenario.activeOrder = { ...pickupOrder, status: 'IN_PROGRESS' };
    ReactTestRenderer.act(() => {
      renderer.update(<HomeScreen onSwitchAccount={mockNoop} />);
    });

    directions = renderer.root.findByProps({ testID: 'directions-main' });
    expect(directions.props.origin).toEqual({ latitude: 21.5, longitude: -104.9 });
    expect(directions.props.destination).toEqual({ latitude: 21.52, longitude: -104.88 });
    expect(directions.props.waypoints).toBeUndefined();
    expect(renderer.root.findAllByProps({ testID: 'directions-main' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ testID: 'directions-halo' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-pickup' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-destination' })).toHaveLength(1);
    expect(mockMapLifecycle).toEqual({ mounts: 4, unmounts: 3 });

    mockScenario.driverStatus = 'ONLINE';
    mockScenario.activeOrder = null;
    mockScenario.completedOrder = { ...pickupOrder, status: 'COMPLETED' };
    ReactTestRenderer.act(() => {
      renderer.update(<HomeScreen onSwitchAccount={mockNoop} />);
    });

    expect(renderer.root.findAllByProps({ testID: 'directions-main' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'directions-halo' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-destination' })).toHaveLength(0);
    expect(mockMapLifecycle).toEqual({ mounts: 4, unmounts: 4 });
  });

  it('cleans the pickup layer during a direct pickup-to-started transition and ignores its late callback', () => {
    mockScenario.driverStatus = 'PICKING_UP_CLIENT';
    mockScenario.activeOrder = pickupOrder;

    const renderer = renderHome();
    const pickupDirections = renderer.root.findByProps({ testID: 'directions-main' });
    const latePickupCallback = pickupDirections.props.onReady;

    ReactTestRenderer.act(() => {
      pickupDirections.props.onReady(drivingResult);
    });
    expect(getLatestTripProps().remainingDistance).toBe('2.3 km');

    mockScenario.driverStatus = 'STARTED';
    mockScenario.activeOrder = { ...pickupOrder, status: 'IN_PROGRESS' };
    ReactTestRenderer.act(() => {
      renderer.update(<HomeScreen onSwitchAccount={mockNoop} />);
    });

    const destinationDirections = renderer.root.findByProps({ testID: 'directions-main' });
    expect(destinationDirections.props.destination).toEqual({ latitude: 21.52, longitude: -104.88 });
    expect(renderer.root.findAllByProps({ testID: 'directions-main' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ testID: 'directions-halo' })).toHaveLength(1);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-pickup' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-destination' })).toHaveLength(1);
    expect(mockMapLifecycle).toEqual({ mounts: 2, unmounts: 1 });

    ReactTestRenderer.act(() => {
      latePickupCallback(drivingResult);
    });

    expect(getLatestTripProps()).toMatchObject({
      status: 'STARTED',
      remainingDistance: 'Route updating...',
      nextManeuverDistance: null,
      isRouteUpdating: true,
    });
  });

  it('clears all route layers when an active trip is cancelled', () => {
    mockScenario.driverStatus = 'PICKING_UP_CLIENT';
    mockScenario.activeOrder = pickupOrder;

    const renderer = renderHome();
    expect(renderer.root.findAllByProps({ testID: 'directions-main' })).toHaveLength(1);

    mockScenario.driverStatus = 'ONLINE';
    mockScenario.activeOrder = null;
    ReactTestRenderer.act(() => {
      renderer.update(<HomeScreen onSwitchAccount={mockNoop} />);
    });

    expect(renderer.root.findAllByProps({ testID: 'directions-main' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'directions-halo' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-pickup' })).toHaveLength(0);
    expect(renderer.root.findAllByProps({ testID: 'route-marker-destination' })).toHaveLength(0);
    expect(mockMapLifecycle).toEqual({ mounts: 2, unmounts: 1 });
  });

  it('updates Directions for GPS movement without rebuilding the native map in the same phase', () => {
    mockScenario.driverStatus = 'PICKING_UP_CLIENT';
    mockScenario.activeOrder = pickupOrder;

    const renderer = renderHome();
    expect(mockMapLifecycle).toEqual({ mounts: 1, unmounts: 0 });

    mockDriverLocation.latitude = 21.50114;
    mockDriverLocation.longitude = -104.90114;
    mockDriverLocation.timestamp = Date.now() + 1000;
    ReactTestRenderer.act(() => {
      renderer.update(<HomeScreen onSwitchAccount={mockNoop} />);
    });

    const directions = renderer.root.findByProps({ testID: 'directions-main' });
    expect(directions.props.origin).toEqual({ latitude: 21.5011, longitude: -104.9011 });
    expect(mockMapLifecycle).toEqual({ mounts: 1, unmounts: 0 });
  });

  it('keeps the quoted passenger route for the completed summary after navigation is cleared', () => {
    mockScenario.completedOrder = {
      ...pickupOrder,
      status: 'COMPLETED',
      distance: 7.8,
    };

    renderHome();

    expect(mockTripSummaryProps.at(-1)).toMatchObject({
      order: expect.objectContaining({ id: pickupOrder.id }),
      quotedDistanceMeters: 7800,
      durationMin: null,
    });
  });
});
