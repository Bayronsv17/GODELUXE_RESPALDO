import React from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import { C } from '../../../theme/colors';
import { styles } from '../styles';

type LoginStepProps = {
  email: string;
  password: string;
  showPass: boolean;
  loading: boolean;
  errorNode: React.ReactNode;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onTogglePassword: () => void;
  onLogin: () => void;
  onForgot: () => void;
  onRegister: () => void;
};

export function LoginStep({
  email,
  password,
  showPass,
  loading,
  errorNode,
  onEmailChange,
  onPasswordChange,
  onTogglePassword,
  onLogin,
  onForgot,
  onRegister,
}: LoginStepProps) {
  const { t } = useTranslation();

  return (
    <>
      <Text style={styles.title}>{t('auth.signIn')}</Text>
      <Text style={styles.wizardSubtitle}>{t('auth.driverSignInSubtitle')}</Text>

      <TextInput
        style={styles.cleanInput}
        placeholder={t('auth.email')}
        placeholderTextColor={C.textMuted}
        value={email}
        onChangeText={onEmailChange}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="username"
        autoComplete="email"
        returnKeyType="next"
      />
      <View style={styles.cleanDivider} />

      <View style={styles.passwordRow}>
        <TextInput
          style={[styles.cleanInput, { flex: 1, borderBottomWidth: 0, marginBottom: 0 }]}
          placeholder={t('auth.password')}
          placeholderTextColor={C.textMuted}
          value={password}
          onChangeText={onPasswordChange}
          secureTextEntry={!showPass}
          textContentType="password"
          autoComplete="current-password"
          returnKeyType="done"
          onSubmitEditing={onLogin}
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

      <TouchableOpacity onPress={onForgot} style={{ alignSelf: 'flex-start', marginTop: 16 }} disabled={loading}>
        <Text style={styles.linkText}>{t('auth.forgotPassword')}</Text>
      </TouchableOpacity>

      <View style={styles.loginActions}>
        {errorNode}

        <TouchableOpacity
          style={[styles.primaryButton, loading && styles.disabledButton]}
          onPress={onLogin}
          disabled={loading}
        >
          {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.primaryButtonText}>{t('auth.login')}</Text>}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onRegister}
          style={[styles.secondaryButton, loading && styles.secondaryButtonDisabled]}
          disabled={loading}
        >
          <Text style={styles.secondaryButtonText}>{t('auth.createDriverAccount')}</Text>
        </TouchableOpacity>
      </View>
    </>
  );
}
