import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Modal } from 'react-native';
import { AppButton } from '../src/components/ui/AppButton';
import { AppDialogHost } from '../src/components/ui/AppDialogHost';
import { AppAlert, useAppDialogStore } from '../src/store/useAppDialogStore';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 20 }) }));

describe('shared app confirmations', () => {
  let tree: renderer.ReactTestRenderer;
  beforeEach(() => {
    useAppDialogStore.setState({ queue: [] });
    act(() => { tree = renderer.create(<AppDialogHost />); });
  });
  afterEach(() => { act(() => tree.unmount()); });

  it('consumes an action once and preserves messages queued by its callback', () => {
    const confirm = jest.fn(() => AppAlert.alert('Completed'));
    act(() => AppAlert.alert('Confirm', 'Continue?', [{ text: 'Continue', onPress: confirm }]));
    const press = tree.root.findByType(AppButton).props.onPress;
    act(() => { press(); press(); });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(useAppDialogStore.getState().queue.map(dialog => dialog.title)).toEqual(['Completed']);
  });

  it('keeps Android Back from accepting an operation and respects cancelable dismissal', () => {
    const confirm = jest.fn();
    const dismiss = jest.fn();
    act(() => AppAlert.alert('Confirm', '', [{ text: 'Continue', onPress: confirm }]));
    act(() => tree.root.findByType(Modal).props.onRequestClose());
    expect(useAppDialogStore.getState().queue).toHaveLength(1);
    expect(confirm).not.toHaveBeenCalled();
    act(() => {
      useAppDialogStore.setState({ queue: [] });
      AppAlert.alert('Notice', '', undefined, { cancelable: true, onDismiss: dismiss });
    });
    act(() => tree.root.findByType(Modal).props.onRequestClose());
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(useAppDialogStore.getState().queue).toHaveLength(0);
  });
});
