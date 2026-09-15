import React from 'react';
import { useTranslation } from 'react-i18next';
import { AppDialog } from '../../../components/ui/AppDialog';
import { AlertConfig } from '../types';
type AuthAlertModalProps = { alertConfig: AlertConfig | null; onClose: () => void };
export function AuthAlertModal({ alertConfig, onClose }: AuthAlertModalProps) {
  const { t } = useTranslation();
  const handleClose = () => {
    const callback = alertConfig?.onConfirm;
    onClose();
    callback?.();
  };
  return <AppDialog visible={!!alertConfig} title={alertConfig?.title} message={alertConfig?.message}
    icon="lock-outline" onDismiss={handleClose}
    actions={[{ label: alertConfig?.confirmText || t('app.accept', 'OK'), onPress: handleClose }]} />;
}
