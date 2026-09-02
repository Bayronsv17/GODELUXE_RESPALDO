import React from 'react';
import { Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type RegisterEmailStepProps = {
  email: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onEmailChange: (value: string) => void;
  onNext: () => void;
};

export function RegisterEmailStep({
  email,
  loading,
  errorNode,
  onEmailChange,
  onNext,
}: RegisterEmailStepProps) {
  const { t } = useTranslation();
  return (
    <>
      <Text style={styles.wizardTitle}>{t('auth.enterEmail', 'Enter your email')}</Text>

      <TextInput
        style={styles.wizardLargeInput}
        placeholder="tu@correo.com"
        placeholderTextColor={C.textMuted}
        value={email}
        onChangeText={onEmailChange}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="emailAddress"
        autoComplete="email"
        autoFocus={Platform.OS === 'ios'}
      />
      <View style={styles.cleanDivider} />

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, (!email || loading) && styles.disabledButton]}
        onPress={onNext}
        disabled={!email || loading}
      >
        <Text style={styles.primaryButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
          {t('registration.next', 'Next')}
        </Text>
      </TouchableOpacity>
    </>
  );
}
