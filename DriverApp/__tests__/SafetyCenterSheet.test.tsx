import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AccessibilityInfo, Animated, Modal, ScrollView } from 'react-native';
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
      onConfirmSOS: jest.fn(),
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
          onConfirmSOS={withoutBadge.props.onConfirmSOS}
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

  it('requires confirmation before triggering SOS and supports cancellation', () => {
    const onClose = jest.fn();
    const onConfirmSOS = jest.fn();
    const result = renderSheet({ onClose, onConfirmSOS });

    ReactTestRenderer.act(() => {
      result.renderer.root.findByProps({ testID: 'safety-center-sos' }).props.onPress();
    });
    expect(result.renderer.root.findByProps({ testID: 'sos-confirm-card' })).toBeTruthy();
    expect(onConfirmSOS).not.toHaveBeenCalled();

    ReactTestRenderer.act(() => {
      result.renderer.root.findByProps({ testID: 'sos-confirm-cancel' }).props.onPress();
    });
    expect(onConfirmSOS).not.toHaveBeenCalled();

    ReactTestRenderer.act(() => {
      result.renderer.root.findByProps({ testID: 'safety-center-sos' }).props.onPress();
    });
    ReactTestRenderer.act(() => {
      result.renderer.root.findByProps({ testID: 'sos-confirm-activate' }).props.onPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirmSOS).toHaveBeenCalledTimes(1);
  });

  it('handles the Android back action at both modal levels', () => {
    const onClose = jest.fn();
    const result = renderSheet({ onClose });
    const modals = result.renderer.root.findAllByType(Modal);

    ReactTestRenderer.act(() => modals[0].props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(1);

    ReactTestRenderer.act(() => {
      result.renderer.update(<SafetyCenterSheet visible onClose={onClose} />);
      result.renderer.root.findByProps({ testID: 'safety-center-sos' }).props.onPress();
    });
    const updatedModals = result.renderer.root.findAllByType(Modal);
    ReactTestRenderer.act(() => updatedModals[1].props.onRequestClose());
    expect(result.renderer.root.findAllByProps({ testID: 'sos-confirm-card' })).toHaveLength(0);
  });
});
