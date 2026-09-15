import React from 'react';
import { useTranslation } from 'react-i18next';
import { consumeAppDialog, useAppDialogStore } from '../../store/useAppDialogStore';
import { AppDialog } from './AppDialog';

export function AppDialogHost() {
  const { t } = useTranslation();
  const dialog = useAppDialogStore(state => state.queue[0]);
  if (!dialog) return null;
  const buttons = dialog.buttons?.length ? dialog.buttons : [{ text: t('app.accept', 'OK') }];
  const destructive = buttons.some(button => button.style === 'destructive');
  return <AppDialog key={dialog.id} visible title={dialog.title} message={dialog.message}
    tone={destructive ? 'danger' : 'neutral'} testID="app-alert-dialog"
    onDismiss={dialog.options?.cancelable ? () => {
      if (consumeAppDialog(dialog.id)) dialog.options?.onDismiss?.();
    } : undefined}
    actions={[...buttons.filter(button => button.style !== 'cancel'), ...buttons.filter(button => button.style === 'cancel')]
      .map(button => ({
        label: button.text || t('app.accept', 'OK'),
        variant: button.style === 'cancel' ? 'secondary' : button.style === 'destructive' ? 'danger' : 'primary',
        onPress: () => { if (consumeAppDialog(dialog.id)) button.onPress?.(); },
      }))} />;
}
