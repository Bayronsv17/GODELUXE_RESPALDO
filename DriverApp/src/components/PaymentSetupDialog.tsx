import React from 'react';
import { useTranslation } from 'react-i18next';
import { AppDialog } from './ui/AppDialog';
export function PaymentSetupDialog({ visible, onDismiss, onConfigure }: {
  visible: boolean; onDismiss: () => void; onConfigure: () => void;
}) {
  const { t } = useTranslation();
  return <AppDialog visible={visible} onDismiss={onDismiss} testID="payment-setup-dialog"
    icon="account-balance" title={t('wallet.setupRequiredTitle')} message={t('wallet.setupRequiredMessage')}
    actions={[
      { label: t('wallet.setupRequiredAction'), onPress: onConfigure, testID: 'payment-setup-configure' },
      { label: t('wallet.setupLater'), onPress: onDismiss, variant: 'secondary', testID: 'payment-setup-dismiss' },
    ]} />;
}
