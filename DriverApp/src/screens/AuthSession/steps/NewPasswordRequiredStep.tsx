import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type NewPasswordRequiredStepProps = {
  newPassword: string;
  showPass: boolean;
  loading: boolean;
  errorNode: React.ReactNode;
  onNewPasswordChange: (value: string) => void;
  onTogglePassword: () => void;
  onConfirm: () => void;
};

export function NewPasswordRequiredStep({
  newPassword,
  showPass,
  loading,
  errorNode,
  onNewPasswordChange,
  onTogglePassword,
  onConfirm,
}: NewPasswordRequiredStepProps) {
  const { t } = useTranslation();

  return (
    <>
      <Text style={styles.wizardTitle}>{t('auth.newPasswordRequiredTitle')}</Text>
      <Text style={styles.wizardSubtitle}>{t('auth.newPasswordRequiredMessage')}</Text>

      <View style={styles.passwordRow}>
        <TextInput
          style={[styles.cleanInput, { flex: 1, borderBottomWidth: 0, marginBottom: 0 }]}
          placeholder={t('auth.newPassword')}
          placeholderTextColor={C.textMuted}
          value={newPassword}
          onChangeText={onNewPasswordChange}
          secureTextEntry={!showPass}
          textContentType="newPassword"
          autoComplete="new-password"
          returnKeyType="done"
          onSubmitEditing={onConfirm}
          autoFocus
        />
        <TouchableOpacity
          onPress={onTogglePassword}
          style={styles.eyeIcon}
          accessibilityLabel={t('auth.togglePasswordVisibility')}
        >
          <Icon name={showPass ? 'eye-off-outline' : 'eye-outline'} size={22} color={C.textPrimary} />
        </TouchableOpacity>
      </View>
      <View style={styles.cleanDivider} />

      <Text style={styles.helperText}>{t('auth.passwordHelper')}</Text>

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, (!newPassword || loading) && styles.disabledButton]}
        onPress={onConfirm}
        disabled={!newPassword || loading}
      >
        {loading ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.primaryButtonText}>{t('auth.setNewPassword')}</Text>
        )}
      </TouchableOpacity>
    </>
  );
}
