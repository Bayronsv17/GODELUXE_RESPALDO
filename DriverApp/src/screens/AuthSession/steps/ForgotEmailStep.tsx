import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type ForgotEmailStepProps = {
  email: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onEmailChange: (value: string) => void;
  onSendCode: () => void;
};

export function ForgotEmailStep({
  email,
  loading,
  errorNode,
  onEmailChange,
  onSendCode,
}: ForgotEmailStepProps) {
  const { t } = useTranslation();
  return (
    <>
      <Text style={styles.wizardTitle}>{t('auth.recoverAccount', 'Recover account')}</Text>

      <TextInput
        style={styles.cleanInput}
        placeholder={t('auth.email', 'Email')}
        placeholderTextColor={C.textMuted}
        value={email}
        onChangeText={onEmailChange}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="emailAddress"
        autoComplete="email"
      />
      <View style={styles.cleanDivider} />

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, loading && styles.disabledButton]}
        onPress={onSendCode}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.primaryButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
            {t('auth.sendCode', 'Send code')}
          </Text>
        )}
      </TouchableOpacity>
    </>
  );
}
