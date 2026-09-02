import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type ForgotConfirmStepProps = {
  code: string;
  newPassword: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onCodeChange: (value: string) => void;
  onNewPasswordChange: (value: string) => void;
  onConfirmReset: () => void;
};

export function ForgotConfirmStep({
  code,
  newPassword,
  loading,
  errorNode,
  onCodeChange,
  onNewPasswordChange,
  onConfirmReset,
}: ForgotConfirmStepProps) {
  const { t } = useTranslation();
  return (
    <>
      <Text style={styles.wizardTitle}>{t('auth.enterCode', 'Enter the code')}</Text>
      <TextInput
        style={styles.cleanInput}
        placeholder={t('auth.code', 'Code')}
        placeholderTextColor={C.textMuted}
        value={code}
        onChangeText={onCodeChange}
        keyboardType="number-pad"
      />
      <View style={styles.cleanDivider} />

      <TextInput
        style={styles.cleanInput}
        placeholder={t('auth.newPassword', 'New password')}
        placeholderTextColor={C.textMuted}
        value={newPassword}
        onChangeText={onNewPasswordChange}
        secureTextEntry
        textContentType="newPassword"
        autoComplete="new-password"
      />
      <View style={styles.cleanDivider} />
      <Text style={styles.helperText}>{t('auth.passwordHelper')}</Text>

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, loading && styles.disabledButton]}
        onPress={onConfirmReset}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.primaryButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
            {t('auth.changePassword', 'Change password')}
          </Text>
        )}
      </TouchableOpacity>
    </>
  );
}
