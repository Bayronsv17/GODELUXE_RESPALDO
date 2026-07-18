import React from 'react';
import { Image, ScrollView, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import EdgeToEdgeScreen from '../../components/EdgeToEdgeScreen';
import { AuthAlertModal } from './components/AuthAlertModal';
import { ErrorBanner } from './components/ErrorBanner';
import { useAuthSessionFlow } from './hooks/useAuthSessionFlow';
import { PhoneOtpStep } from './steps/PhoneOtpStep';
import { LoginStep } from './steps/LoginStep';
import { RegistrationVerifiedStep } from './steps/RegistrationVerifiedStep';
import { styles } from './styles';

export default function AuthSessionScreen() {
  const flow = useAuthSessionFlow();
  const errorNode = <ErrorBanner message={flow.error} />;

  return (
    <EdgeToEdgeScreen style={styles.root} contentStyle={styles.rootContent}>
      <View style={styles.topNav}>
        {flow.view !== 'login' ? (
          <TouchableOpacity onPress={flow.handleGoBack} style={styles.backButton}>
            <Icon name="chevron-back" size={28} color="#1D1D1F" />
          </TouchableOpacity>
        ) : (
          <View style={styles.backButtonPlaceholder} />
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.brandContainer}>
          <Image source={require('../../assets/images/logo.png')} style={styles.logoImage} resizeMode="contain" />
        </View>
        <View style={styles.mainCard}>
          {flow.view === 'login' ? (
            <LoginStep
              phone={flow.phone}
              loading={flow.loading}
              errorNode={errorNode}
              onPhoneChange={flow.setPhone}
              onContinue={flow.handleContinue}
              onCreateAccount={flow.handleCreateAccount}
            />
          ) : flow.view === 'otp' ? (
            <PhoneOtpStep
              phone={flow.phone}
              code={flow.recoveryCode}
              mode={flow.otpScreenMode}
              loading={flow.loading}
              errorNode={errorNode}
              onCodeChange={flow.handleCodeChange}
              onConfirm={flow.handleConfirmOtp}
              onResend={flow.handleResendCode}
              resendCooldownSeconds={flow.resendCooldownSeconds}
              resendsRemaining={flow.resendsRemaining}
            />
          ) : (
            <RegistrationVerifiedStep
              phone={flow.phone}
              loading={flow.loading}
              errorNode={errorNode}
              onRequestSignInOtp={flow.handleRequestSignInOtp}
            />
          )}
        </View>
      </ScrollView>
      <AuthAlertModal alertConfig={flow.alertConfig} onClose={() => flow.setAlertConfig(null)} />
    </EdgeToEdgeScreen>
  );
}
