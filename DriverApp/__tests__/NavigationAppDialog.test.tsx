import { AppAlert as Alert } from '../src/store/useAppDialogStore';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { NativeModules, Platform } from 'react-native';
import { NavigationAppDialog } from '../src/components/NavigationAppDialog';
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, fallback?: string) => fallback || key }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
describe('Android navigation chooser', () => {
  const originalOS = Platform.OS;
  beforeEach(() => { Platform.OS = 'android'; });
  afterEach(() => { Platform.OS = originalOS; });
  it('opens the native chooser with the destination and dismisses the old dialog', async () => {
    NativeModules.NavigationChooser = { open: jest.fn().mockResolvedValue(null) };
    const dismiss = jest.fn();
    let screen: Renderer.ReactTestRenderer;
    await act(async () => { screen = Renderer.create(<NavigationAppDialog destination={{ latitude: 21.5, longitude: -104.9 }} onDismiss={dismiss} />); });
    expect(NativeModules.NavigationChooser.open).toHaveBeenCalledWith(21.5, -104.9, 'trip.chooseNavigationApp');
    expect(screen!.toJSON()).toBeNull();
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
  it('explains when no compatible GPS app is installed', async () => {
    NativeModules.NavigationChooser = { open: jest.fn().mockRejectedValue({ code: 'NO_NAVIGATION_APP' }) };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const dismiss = jest.fn();
    await act(async () => { Renderer.create(<NavigationAppDialog destination={{ latitude: 21.5, longitude: -104.9 }} onDismiss={dismiss} />); });
    expect(alert).toHaveBeenCalledWith('trip.chooseNavigationApp', expect.stringContaining('GPS'));
    expect(dismiss).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });
});
