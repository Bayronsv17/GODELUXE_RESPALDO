import { AppAlert as Alert } from '../src/store/useAppDialogStore';
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AccessibilityInfo, Animated, Linking, Modal, ScrollView } from 'react-native';
import { SafetyCenterSheet } from '../src/components/home/SafetyCenterSheet';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 20, left: 0 }),
}));

describe('SafetyCenterSheet', () => {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => new Promise(() => {}));
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove: jest.fn() } as any);
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({
      start: (callback?: (result: { finished: boolean }) => void) => callback?.({ finished: true }),
      stop: jest.fn(),
      reset: jest.fn(),
    }) as any);
  });

  afterEach(() => {
    ReactTestRenderer.act(() => renderer?.unmount());
    renderer = undefined;
    jest.restoreAllMocks();
  });

  const renderSheet = (overrides: Partial<React.ComponentProps<typeof SafetyCenterSheet>> = {}) => {
    const props = {
      visible: true,
      onClose: jest.fn(),
      onOpenSupport: jest.fn(),
      unreadSupportCount: 0,
      ...overrides,
    };
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<SafetyCenterSheet {...props} />);
    });
    return { renderer: renderer!, props };
  };

  it('renders the shared Material icon set and only shows a positive unread badge', () => {
    const withoutBadge = renderSheet();
    expect(withoutBadge.renderer.root.findAllByProps({ testID: 'safety-support-badge' })).toHaveLength(0);
    expect(withoutBadge.renderer.root.findAllByProps({ testID: 'safety-icon-call' }).length).toBeGreaterThan(0);
    expect(withoutBadge.renderer.root.findAllByProps({ testID: 'safety-icon-support' }).length).toBeGreaterThan(0);
    expect(withoutBadge.renderer.root.findAllByType(ScrollView)).toHaveLength(1);

    ReactTestRenderer.act(() => {
      withoutBadge.renderer.update(
        <SafetyCenterSheet
          visible
          onClose={withoutBadge.props.onClose}
          onOpenSupport={withoutBadge.props.onOpenSupport}
          unreadSupportCount={3}
        />,
      );
    });
    expect(withoutBadge.renderer.root.findAllByProps({ testID: 'safety-support-badge' }).length).toBeGreaterThan(0);
  });

  it('closes before opening support and calls each callback once', () => {
    const onClose = jest.fn();
    const onOpenSupport = jest.fn();
    const result = renderSheet({ onClose, onOpenSupport });

    ReactTestRenderer.act(() => {
      result.renderer.root.findByProps({ testID: 'safety-center-support' }).props.onPress();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenSupport).toHaveBeenCalledTimes(1);
  });

  it('opens the 911 dialer directly without a digital SOS confirmation', async () => {
    const result = renderSheet();
    expect(Linking.openURL).not.toHaveBeenCalled();
    await ReactTestRenderer.act(async () => {
      await result.renderer.root.findByProps({ testID: 'safety-center-sos' }).props.onPress();
    });
    expect(Linking.openURL).toHaveBeenCalledTimes(1);
    expect(Linking.openURL).toHaveBeenCalledWith('tel:911');
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(result.renderer.root.findAllByType(Modal)).toHaveLength(1);
  });

  it('gives manual dialing instructions if the phone app cannot open', async () => {
    jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error('No dialer'));
    const result = renderSheet();
    await ReactTestRenderer.act(async () => {
      await result.renderer.root.findByProps({ testID: 'safety-center-sos' }).props.onPress();
    });
    expect(Alert.alert).toHaveBeenCalledWith(
      'Could not open the dialer',
      'Open your phone app and dial 911.',
    );
    await ReactTestRenderer.act(async () => {
      await result.renderer.root.findByProps({ testID: 'safety-center-sos' }).props.onPress();
    });
    expect(Linking.openURL).toHaveBeenCalledTimes(2);
  });

  it('ignores repeated taps while the dialer is opening', async () => {
    let resolveDialer!: () => void;
    jest.mocked(Linking.openURL).mockImplementationOnce(() => new Promise<void>(resolve => { resolveDialer = resolve; }));
    const result = renderSheet();
    await ReactTestRenderer.act(async () => {
      const press = result.renderer.root.findByProps({ testID: 'safety-center-sos' }).props.onPress;
      const first = press();
      await press();
      expect(Linking.openURL).toHaveBeenCalledTimes(1);
      resolveDialer();
      await first;
    });
  });

  it('handles the Android back action', () => {
    const onClose = jest.fn();
    const result = renderSheet({ onClose });
    ReactTestRenderer.act(() => result.renderer.root.findByType(Modal).props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});
