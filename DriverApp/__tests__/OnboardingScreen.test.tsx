import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AccessibilityInfo, StyleSheet, Text, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import i18n from '../src/i18n';
import OnboardingScreen from '../src/screens/OnboardingScreen';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, ...props }: any) => {
    const { View: MockView } = require('react-native');
    return <MockView {...props}>{children}</MockView>;
  },
}));

jest.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: jest.fn() },
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => require('../src/i18n').default.t(key, options),
  }),
}));

const dimensions = (width: number, height: number) => ({
  width,
  height,
  scale: 3,
  fontScale: 1,
});

const renderOnboarding = (props?: Partial<React.ComponentProps<typeof OnboardingScreen>>) => {
  const onExit = jest.fn();
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <OnboardingScreen
        mode="approval"
        driverFirstName="Carlos"
        onExit={onExit}
        {...props}
      />,
    );
  });

  return { renderer: renderer!, onExit };
};

describe('OnboardingScreen', () => {
  const mockUseWindowDimensions = useWindowDimensions as jest.Mock;

  beforeEach(async () => {
    await AsyncStorage.clear();
    await i18n.changeLanguage('es');
    mockUseWindowDimensions.mockReturnValue(dimensions(390, 844));
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove: jest.fn() } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('personalizes approval copy without writing persistence on mount', async () => {
    const { renderer } = renderOnboarding();
    const text = renderer.root.findAllByType(Text).map(node => String(node.props.children));

    expect(text).toContain('¡Listo, Carlos!');
    expect(text).toContain('Cuenta aprobada');
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it('uses Material UI icons and neutral preview data instead of fabricated metrics', () => {
    const { renderer } = renderOnboarding();
    const text = renderer.root.findAllByType(Text).map(node => String(node.props.children)).join(' ');

    expect(renderer.root.findAllByProps({ testID: 'mui-icon-verified' }).length).toBeGreaterThan(0);
    expect(renderer.root.findAllByProps({ testID: 'mui-icon-account-balance-wallet' }).length).toBeGreaterThan(0);
    expect(renderer.root.findAllByProps({ testID: 'mui-icon-health-and-safety' }).length).toBeGreaterThan(0);
    expect(text).not.toContain('$1,284.50');
    expect(text).not.toContain('$1,092');
    expect(text).not.toContain('92%');
  });

  it('supports next, back, swipe, and completion with one progress control', () => {
    const { renderer, onExit } = renderOnboarding();
    const primary = () => renderer.root.findByProps({ testID: 'onboarding-primary' });

    ReactTestRenderer.act(() => primary().props.onPress());
    expect(renderer.root.findByProps({ testID: 'onboarding-back' })).toBeTruthy();

    ReactTestRenderer.act(() => renderer.root.findByProps({ testID: 'onboarding-back' }).props.onPress());
    expect(renderer.root.findAllByProps({ testID: 'onboarding-back' })).toHaveLength(0);

    ReactTestRenderer.act(() => {
      renderer.root.findByProps({ testID: 'onboarding-pager' }).props.onMomentumScrollEnd({
        nativeEvent: { contentOffset: { x: 390 * 3, y: 0 } },
      });
    });
    expect(primary().props.accessibilityLabel).toBe('Configurar cuenta y tarjeta');

    ReactTestRenderer.act(() => primary().props.onPress());
    expect(onExit).toHaveBeenCalledWith('completed');
    expect(renderer.root.findAllByProps({ testID: 'onboarding-progress' }).length).toBeGreaterThan(0);
  });

  it('returns the correct dismiss reason for approval and replay modes', () => {
    const approval = renderOnboarding();
    ReactTestRenderer.act(() => approval.renderer.root.findByProps({ testID: 'onboarding-dismiss' }).props.onPress());
    expect(approval.onExit).toHaveBeenCalledWith('skipped');

    const replay = renderOnboarding({ mode: 'replay' });
    ReactTestRenderer.act(() => replay.renderer.root.findByProps({ testID: 'onboarding-dismiss' }).props.onPress());
    expect(replay.onExit).toHaveBeenCalledWith('closed');
  });

  it('uses the compact hero on a 320x568 screen and English fallback copy without a name', async () => {
    await i18n.changeLanguage('en');
    mockUseWindowDimensions.mockReturnValue(dimensions(320, 568));
    const { renderer } = renderOnboarding({ driverFirstName: undefined });

    const heroStyle = StyleSheet.flatten(renderer.root.findByProps({ testID: 'onboarding-hero-approval' }).props.style);
    const text = renderer.root.findAllByType(Text).map(node => String(node.props.children));

    expect(heroStyle.maxHeight).toBe(235);
    expect(text).toContain('Your account is ready!');
  });
});
