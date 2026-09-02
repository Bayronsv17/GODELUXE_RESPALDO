import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type RegisterPasswordStepProps = {
  password: string;
  showPass: boolean;
  loading: boolean;
  errorNode: React.ReactNode;
  onPasswordChange: (value: string) => void;
  onTogglePassword: () => void;
  onRegister: () => void;
};

export function RegisterPasswordStep({
  password,
  showPass,
  loading,
  errorNode,
  onPasswordChange,
  onTogglePassword,
  onRegister,
}: RegisterPasswordStepProps) {
  const { t } = useTranslation();
  return (
    <>
      <Text style={styles.wizardTitle}>{t('auth.createPassword', 'Create your password')}</Text>

      <View style={styles.passwordRow}>
        <TextInput
          style={[styles.wizardLargeInput, { flex: 1, borderBottomWidth: 0, marginBottom: 0 }]}
          placeholder={t('auth.password', 'Password')}
          placeholderTextColor={C.textMuted}
          value={password}
          onChangeText={onPasswordChange}
          secureTextEntry={!showPass}
          textContentType="newPassword"
          autoComplete="new-password"
          autoFocus
        />
        <TouchableOpacity onPress={onTogglePassword} style={styles.eyeIcon}>
          <Icon name={showPass ? 'eye-off-outline' : 'eye-outline'} size={24} color={C.textPrimary} />
        </TouchableOpacity>
      </View>
      <View style={styles.cleanDivider} />

      <Text style={styles.helperText}>{t('auth.passwordHelper')}</Text>

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, (!password || loading) && styles.disabledButton]}
        onPress={onRegister}
        disabled={!password || loading}
      >
        {loading ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.primaryButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
            {t('registration.next', 'Next')}
          </Text>
        )}
      </TouchableOpacity>
    </>
  );
}
