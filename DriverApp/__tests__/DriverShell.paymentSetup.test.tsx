import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Animated } from 'react-native';
import { DriverShell } from '../src/app/DriverShell';
import OnboardingScreen from '../src/screens/OnboardingScreen';
import HomeScreen from '../src/screens/HomeScreen';
import WalletScreen from '../src/screens/WalletScreen';

jest.mock('../src/screens/OnboardingScreen', () => jest.fn(() => null));
jest.mock('../src/screens/HomeScreen', () => jest.fn(() => null));
jest.mock('../src/screens/WalletScreen', () => jest.fn(() => null));
jest.mock('../src/screens/AnalyticsDashboardScreen', () => jest.fn(() => null));
jest.mock('../src/screens/ChatScreen', () => jest.fn(() => null));
jest.mock('../src/screens/InboxScreen', () => jest.fn(() => null));
jest.mock('../src/screens/ProfileScreen', () => jest.fn(() => null));
jest.mock('../src/components/DrawerMenu', () => ({ DrawerMenu: () => null }));

describe('driver payment setup navigation', () => {
  afterEach(() => jest.restoreAllMocks());

  it('opens Wallet after completing the approval guide and allows returning home', () => {
    jest.spyOn(Animated, 'parallel').mockReturnValue({ start: (cb: any) => cb?.({ finished: true }), stop: jest.fn() } as any);
    const props = { activeOrder: null, authUser: { userId: 'driver' } as any, driverAccount: { firstName: 'Ana' } as any, onDeleteAccount: jest.fn(), onExitOnboarding: jest.fn(), onSignOut: jest.fn() };
    let tree: renderer.ReactTestRenderer;
    act(() => { tree = renderer.create(<DriverShell {...props} hasOnboarding />); });
    act(() => tree!.root.findByType(OnboardingScreen).props.onExit('completed'));
    expect(props.onExitOnboarding).toHaveBeenCalledWith('completed');
    act(() => tree!.update(<DriverShell {...props} hasOnboarding={false} />));
    expect(tree!.root.findByType(WalletScreen)).toBeTruthy();
    act(() => tree!.root.findByType(WalletScreen).props.onClose());
    expect(tree!.root.findAllByType(WalletScreen)).toHaveLength(0);
    act(() => tree!.root.findByType(HomeScreen).props.onOpenWallet());
    expect(tree!.root.findByType(WalletScreen)).toBeTruthy();
    act(() => tree!.unmount());
  });
});
