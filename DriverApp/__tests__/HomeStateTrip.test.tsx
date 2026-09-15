jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { State } from 'react-native-gesture-handler';
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Animated, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { HomeStateRequest } from '../src/components/home/HomeStateRequest';
import { HomeStateTrip } from '../src/components/home/HomeStateTrip';
import { Order } from '../src/types';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string, options?: Record<string, unknown>) => {
      if (typeof fallback !== 'string') return _key;
      if (options?.value != null) {
        return fallback.replace('{{value}}', String(options.value));
      }
      return fallback;
    },
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 32, left: 0 }),
}));

jest.mock('../src/store/useChatStore', () => ({
  useChatStore: (selector: (state: unknown) => unknown) =>
    selector({
      unreadByOrder: {},
      markRead: jest.fn(),
    }),
}));

jest.mock('../src/store/useAuthStore', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({
      authUser: null,
    }),
}));

const longPassengerName = 'Maria Fernanda Alexandra Del Carmen Rodriguez Hernandez';

const baseOrder: Order = {
  id: 'order-1',
  type: 'GO_DELUXE',
  status: 'ACCEPTED',
  userId: 'passenger-1',
  originLatitude: 21.5,
  originLongitude: -104.9,
  destLatitude: 21.6,
  destLongitude: -104.8,
  originAddress: 'Pickup point with a readable address',
  destAddress: 'Destination point with a readable address',
  passengerUsername: longPassengerName,
};

const renderTrip = (overrides: Partial<React.ComponentProps<typeof HomeStateTrip>> = {}) => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <HomeStateTrip
        order={baseOrder}
        instructionTitle="Go to pickup"
        remainingDistance="1.2 km"
        nextManeuverDistance="180 m"
        instructionIcon="navigate"
        onComplete={jest.fn()}
        onArrived={jest.fn()}
        onStart={jest.fn()}
        onContact={jest.fn()}
        onCancel={jest.fn()}
        onNavigate={jest.fn()}
        onOpenMenu={jest.fn()}
        onCenterMap={jest.fn()}
        status="ACCEPTED"
        {...overrides}
      />,
    );
  });

  return renderer!;
};

const renderRequest = () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <HomeStateRequest
        order={{
          ...baseOrder,
          fareTotal: 123.45,
          originAddress: 'A very long pickup address that should stay inside the request card',
          destAddress: 'A very long destination address that should stay inside the request card',
        }}
        pickupDistanceMeters={2300}
        pickupEtaMinutes={8}
        tripDistanceMeters={12400}
        tripEtaMinutes={24}
        totalDistanceMeters={14700}
        totalEtaMinutes={32}
        onAccept={jest.fn()}
        onDecline={jest.fn()}
      />,
    );
  });

  return renderer!;
};

const flattenText = (value: unknown): string => {
  if (Array.isArray(value)) return value.map(flattenText).join('');
  return value == null ? '' : String(value);
};

describe('HomeStateTrip responsive layout', () => {
  const mockUseWindowDimensions = useWindowDimensions as jest.Mock;

  beforeEach(() => {
    jest.spyOn(Animated, 'spring').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: false }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: false }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
    mockUseWindowDimensions.mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens expanded and keeps actions available when collapsed', () => {
    const renderer = renderTrip();
    const toggle = () => renderer.root.findByProps({ testID: 'trip-details-toggle' });
    expect(toggle().props.accessibilityState.expanded).toBe(true);
    expect(renderer.root.findByProps({ testID: 'trip-details' })).toBeTruthy();
    ReactTestRenderer.act(() => toggle().props.onAccessibilityTap());
    expect(toggle().props.accessibilityState.expanded).toBe(false);
    expect(renderer.root.findByProps({ testID: 'trip-details-viewport' }).props.accessibilityElementsHidden).toBe(true);
    expect(renderer.root.findByProps({ accessibilityLabel: 'Contact passenger' })).toBeTruthy();
    expect(renderer.root.findByProps({ accessibilityLabel: 'Mark arrival' })).toBeTruthy();
    ReactTestRenderer.act(() => toggle().props.onAccessibilityTap());
    expect(renderer.root.findByProps({ testID: 'trip-details' })).toBeTruthy();
  });

  it('accepts upward and downward drags on the handle', () => {
    const renderer = renderTrip();
    ReactTestRenderer.act(() => fireGestureHandler(getByGestureTestId('trip-panel-pan'), [
      { state: State.BEGAN, translationY: 0 },
      { state: State.ACTIVE, translationY: 70 },
      { state: State.END, translationY: 70, velocityY: 600 },
    ]));
    expect(renderer.root.findByProps({ testID: 'trip-details-toggle' }).props.accessibilityState.expanded).toBe(false);
    ReactTestRenderer.act(() => fireGestureHandler(getByGestureTestId('trip-panel-pan'), [
      { state: State.BEGAN, translationY: 0 },
      { state: State.ACTIVE, translationY: -70 },
      { state: State.END, translationY: -70, velocityY: -600 },
    ]));
    expect(renderer.root.findByProps({ testID: 'trip-details-toggle' }).props.accessibilityState.expanded).toBe(true);
  });

  it('truncates long passenger names without removing the chat button', () => {
    const renderer = renderTrip();
    const root = renderer.root;

    const passengerName = root.findByProps({ children: longPassengerName });
    expect(passengerName.props.numberOfLines).toBe(1);
    expect(passengerName.props.ellipsizeMode).toBe('tail');
    expect(root.findByProps({ accessibilityLabel: 'Contact passenger' })).toBeTruthy();
  });

  it('shows route remaining distance separately from the next maneuver', () => {
    const renderer = renderTrip();
    const text = renderer.root.findAllByType(Text).map(node => flattenText(node.props.children));

    expect(text).toContain('1.2 km');
    expect(text).toContain('Next maneuver: 180 m');
    expect(text).toContain('Go to pickup');
  });

  it('stacks long navigation metadata so arrival instructions are not clipped', () => {
    mockUseWindowDimensions.mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });

    const renderer = renderTrip({
      status: 'ARRIVED',
      remainingDistance: 'At pickup point',
    });
    const metaRow = renderer.root.findByProps({ testID: 'trip-navigation-meta' });
    const distance = renderer.root.findByProps({ testID: 'trip-navigation-distance' });
    const metaStyle = StyleSheet.flatten(metaRow.props.style);

    expect(metaStyle.flexDirection).toBe('column');
    expect(metaStyle.alignItems).toBe('flex-start');
    expect(distance.props.children).toBe('At pickup point');
    expect(distance.props.numberOfLines).toBe(1);
    expect(distance.props.adjustsFontSizeToFit).toBe(true);
  });

  it('stacks trip action buttons on narrow screens', () => {
    mockUseWindowDimensions.mockReturnValue({
      width: 320,
      height: 640,
      scale: 2,
      fontScale: 1,
    });

    const renderer = renderTrip();
    const actions = renderer.root.findByProps({ testID: 'trip-actions' });
    const actionsStyle = StyleSheet.flatten(actions.props.style);

    expect(actionsStyle.flexDirection).toBe('column');
    expect(actionsStyle.alignItems).toBe('stretch');
  });

  it('makes request actions scrollable and stacked on narrow screens', () => {
    mockUseWindowDimensions.mockReturnValue({
      width: 320,
      height: 568,
      scale: 2,
      fontScale: 1,
    });

    const renderer = renderRequest();
    const actions = renderer.root.findByProps({ testID: 'request-actions' });
    const actionsStyle = StyleSheet.flatten(actions.props.style);

    expect(renderer.root.findByProps({ testID: 'request-card-scroll' })).toBeTruthy();
    expect(actionsStyle.flexDirection).toBe('column');
  });
});
