import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AccessibilityInfo, Animated, StyleSheet, Text } from 'react-native';
import { HomeStateOnline } from '../src/components/home/HomeStateOnline';
import { HomeStateOffline } from '../src/components/home/HomeStateOffline';
import { useOrderStore } from '../src/store/useOrderStore';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 20, left: 0 }),
}));

describe('HomeStateOnline', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    useOrderStore.getState().setHomeWalletSummary({ availableCents: 12650, pendingCents: 500, cashCommissionDueCents: 1116, currency: 'MXN', isBlocked: false, account: null });
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => new Promise(() => {}));
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove: jest.fn() } as any);
    jest.spyOn(Animated, 'spring').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
    jest.spyOn(Animated, 'loop').mockImplementation(() => ({
      start: jest.fn(),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
  });

  afterEach(() => {
    ReactTestRenderer.act(() => renderer?.unmount());
    renderer = undefined;
    jest.restoreAllMocks();
  });

  const render = (props: Partial<React.ComponentProps<typeof HomeStateOnline>> = {}) => {
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        <HomeStateOnline onDisconnect={jest.fn()} currentArea="Tepic" {...props} />,
      );
    });
    return renderer!;
  };

  it('shows trustworthy online context, current area and shift metrics', () => {
    const tree = render();

    const area = tree.root.findByProps({ testID: 'online-current-area' });
    expect(area.findAllByType(Text).some(node => node.props.children === 'Tepic')).toBe(true);
    const textValues = tree.root.findAllByType(Text).map(node => (
      Array.isArray(node.props.children) ? node.props.children.join('') : String(node.props.children)
    ));
    expect(textValues).toEqual(expect.arrayContaining(['$120.34', 'Total balance']));
    expect(tree.root.findAllByProps({ testID: 'online-icon-place' }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: 'online-icon-power' }).length).toBeGreaterThan(0);
  });

  it('omits the location row when no area is available', () => {
    const tree = render({ currentArea: '  ' });
    expect(tree.root.findAllByProps({ testID: 'online-current-area' })).toHaveLength(0);
  });

  it('exposes expand and collapse as accessible actions', () => {
    const tree = render();
    const header = tree.root.findByProps({ testID: 'online-sheet-header' });
    expect(header.props.accessibilityState).toEqual({ expanded: true });
    expect(header.props.accessibilityActions).toEqual([{ name: 'collapse' }]);
    expect(tree.root.findByProps({ testID: 'online-compact-search' }).props.accessibilityElementsHidden).toBe(true);
    expect(tree.root.findByProps({ testID: 'online-expanded-search' }).props.accessibilityElementsHidden).toBe(false);

    ReactTestRenderer.act(() => {
      tree.root.findByProps({ testID: 'online-bottom-sheet' }).props.onLayout({ nativeEvent: { layout: { height: 400 } } });
      header.props.onLayout({ nativeEvent: { layout: { height: 96 } } });
    });

    ReactTestRenderer.act(() => {
      header.props.onAccessibilityAction({ nativeEvent: { actionName: 'collapse' } });
    });

    const collapsedHeader = tree.root.findByProps({ testID: 'online-sheet-header' });
    expect(collapsedHeader.props.accessibilityState).toEqual({ expanded: false });
    expect(collapsedHeader.props.accessibilityActions).toEqual([{ name: 'expand' }]);
    expect(tree.root.findByProps({ testID: 'online-compact-search' }).props.accessibilityElementsHidden).toBe(false);
    expect(tree.root.findByProps({ testID: 'online-expanded-search' }).props.accessibilityElementsHidden).toBe(true);
    // 96 px header + 20 px system navigation + 16 px breathing room remain visible.
    expect(Animated.spring).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue: 268 }));
  });

  it('calls end shift once and exposes its loading state', () => {
    const onDisconnect = jest.fn();
    const tree = render({ onDisconnect });
    const button = tree.root.findByProps({ testID: 'end-shift-button' });

    ReactTestRenderer.act(() => button.props.onPress());
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(button.props.accessibilityState).toEqual({ disabled: false, busy: false });

    ReactTestRenderer.act(() => {
      tree.update(<HomeStateOnline onDisconnect={onDisconnect} currentArea="Tepic" loading />);
    });
    const loadingButton = tree.root.findByProps({ testID: 'end-shift-button' });
    expect(loadingButton.props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(StyleSheet.flatten(loadingButton.props.style).opacity).toBe(0.55);
  });
});

describe('HomeStateOffline', () => {
  afterEach(() => jest.restoreAllMocks());

  it('uses the shared Material icon system and starts a shift once', () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => new Promise(() => {}));
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove: jest.fn() } as any);
    jest.spyOn(Animated, 'spring').mockImplementation(() => ({ start: jest.fn(), stop: jest.fn() }) as any);
    const onConnect = jest.fn();
    let offlineRenderer: ReactTestRenderer.ReactTestRenderer;

    ReactTestRenderer.act(() => {
      offlineRenderer = ReactTestRenderer.create(<HomeStateOffline onConnect={onConnect} />);
    });

    expect(offlineRenderer!.root.findAllByProps({ testID: 'offline-icon-menu' }).length).toBeGreaterThan(0);
    expect(offlineRenderer!.root.findAllByProps({ testID: 'offline-icon-power' }).length).toBeGreaterThan(0);
    const button = offlineRenderer!.root.findByProps({ testID: 'start-shift-button' });
    ReactTestRenderer.act(() => button.props.onPress());
    expect(onConnect).toHaveBeenCalledTimes(1);
    ReactTestRenderer.act(() => offlineRenderer!.unmount());
  });
});
