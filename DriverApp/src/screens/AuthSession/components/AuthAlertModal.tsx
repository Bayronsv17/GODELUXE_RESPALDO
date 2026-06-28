import React from 'react';
import { Modal, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { styles } from '../styles';
import { AlertConfig } from '../types';

type AuthAlertModalProps = {
  alertConfig: AlertConfig | null;
  onClose: () => void;
};

export function AuthAlertModal({ alertConfig, onClose }: AuthAlertModalProps) {
  const { t } = useTranslation();
  const handleClose = () => {
    const callback = alertConfig?.onConfirm;
    onClose();
    callback?.();
  };

  return (
    <Modal visible={!!alertConfig} transparent animationType="fade">
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          {!!alertConfig?.title && <Text style={styles.modalTitle}>{alertConfig.title}</Text>}
          <Text style={styles.modalMessage}>{alertConfig?.message}</Text>
          <TouchableOpacity style={styles.modalBtn} onPress={handleClose}>
            <Text style={styles.modalBtnText}>{alertConfig?.confirmText || t('app.accept', 'OK')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
