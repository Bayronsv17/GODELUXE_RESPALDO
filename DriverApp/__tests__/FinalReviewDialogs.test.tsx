import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Linking } from 'react-native';
import { AppButton } from '../src/components/ui/AppButton';
import { NavigationAppDialog } from '../src/components/NavigationAppDialog';
import { PaymentSetupDialog } from '../src/components/PaymentSetupDialog';
import InboxScreen from '../src/screens/InboxScreen';
import ChatScreen from '../src/screens/ChatScreen';
import { useAuthStore } from '../src/store/useAuthStore';
import { useDriverStore } from '../src/store/useDriverStore';

jest.mock('../src/screens/ChatScreen', () => jest.fn(() => null));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 32, left: 0, right: 0 }) }));

describe('final review actions', () => {
  afterEach(() => jest.restoreAllMocks());
  it('gives payment setup and dismissal distinct actions', () => {
    const onDismiss = jest.fn(); const onConfigure = jest.fn();
    let tree: renderer.ReactTestRenderer;
    act(() => { tree = renderer.create(<PaymentSetupDialog visible onDismiss={onDismiss} onConfigure={onConfigure} />); });
    const buttons = tree!.root.findAllByType(AppButton);
    act(() => buttons[0].props.onPress());
    expect(onConfigure).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => buttons[1].props.onPress());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    act(() => tree!.unmount());
  });
  it('opens the selected navigation provider at the supplied destination', async () => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const onDismiss = jest.fn();
    let tree: renderer.ReactTestRenderer;
    act(() => { tree = renderer.create(<NavigationAppDialog destination={{ latitude: 21.5, longitude: -104.9 }} onDismiss={onDismiss} />); });
    await act(async () => tree!.root.findAllByType(AppButton).find(b => b.props.title === 'Waze')!.props.onPress());
    expect(Linking.openURL).toHaveBeenCalledWith('https://waze.com/ul?ll=21.5,-104.9&navigate=yes');
    expect(onDismiss).toHaveBeenCalledTimes(1);
    act(() => tree!.unmount());
  });
  it('opens support from Inbox without needing an active trip', () => {
    useAuthStore.setState({ authUser: { userId: 'driver-1' } as any });
    useDriverStore.setState({ driverAccount: { userId: 'driver-1' } as any });
    let tree: renderer.ReactTestRenderer;
    act(() => { tree = renderer.create(<InboxScreen />); });
    act(() => tree!.root.findByProps({ testID: 'inbox-support' }).props.onPress());
    expect(tree!.root.findByType(ChatScreen).props.orderId).toBe('support-driver-1');
    act(() => tree!.unmount());
  });
});
