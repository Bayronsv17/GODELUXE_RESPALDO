import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { EMAIL_CONFIRMATION_CODE_LENGTH } from '../constants';
import { OtpCodeInput } from '../components/OtpCodeInput';
import { styles } from '../styles';

type RegisterConfirmStepProps = {
  email: string;
  code: string;
  loading: boolean;
  errorNode: React.ReactNode;
  onCodeChange: (value: string) => void;
  onConfirm: () => void;
  onResend: () => void;
  resendCooldownSeconds: number;
};

export function RegisterConfirmStep({
  email,
  code,
  loading,
  errorNode,
  onCodeChange,
  onConfirm,
  onResend,
  resendCooldownSeconds,
}: RegisterConfirmStepProps) {
  const { t } = useTranslation();
  return (
    <>
      <Text style={styles.wizardTitle}>{t('auth.enterCode', 'Enter the code')}</Text>
      <Text style={styles.wizardSubtitle}>{t('auth.codeSentTo', { email: email.trim() })}</Text>

      <OtpCodeInput
        value={code}
        onChangeText={onCodeChange}
        length={EMAIL_CONFIRMATION_CODE_LENGTH}
      />

      <View style={styles.spacer} />
      {errorNode}

      <TouchableOpacity
        style={[styles.primaryButton, (code.length < EMAIL_CONFIRMATION_CODE_LENGTH || loading) && styles.disabledButton]}
        onPress={onConfirm}
        disabled={code.length < EMAIL_CONFIRMATION_CODE_LENGTH || loading}
      >
        {loading ? (
          <ActivityIndicator color="#FFF" />
        ) : (
          <Text style={styles.primaryButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
            {t('auth.verifyContinue', 'Verify and continue')}
          </Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity onPress={onResend} style={styles.footerRow} disabled={loading || resendCooldownSeconds > 0}>
        <Text style={styles.linkTextDark}>
          {resendCooldownSeconds > 0
            ? t('auth.resendIn', { seconds: resendCooldownSeconds })
            : t('auth.resendCodeQuestion')}
        </Text>
      </TouchableOpacity>
    </>
  );
}
