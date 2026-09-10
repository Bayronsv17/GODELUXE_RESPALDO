import React from 'react';
import { Animated, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Icon from 'react-native-vector-icons/Ionicons';
import EdgeToEdgeScreen from '../../components/EdgeToEdgeScreen';
import { C } from '../../theme/colors';
import { AuthAlertModal } from './components/AuthAlertModal';
import { ErrorBanner } from './components/ErrorBanner';
import { useAuthSessionFlow } from '../../hooks/useAuthSessionFlow';
import { ForgotConfirmStep } from './steps/ForgotConfirmStep';
import { ForgotEmailStep } from './steps/ForgotEmailStep';
import { LoginStep } from './steps/LoginStep';
import { NewPasswordRequiredStep } from './steps/NewPasswordRequiredStep';
import { RegisterConfirmStep } from './steps/RegisterConfirmStep';
import { RegisterEmailStep } from './steps/RegisterEmailStep';
import { RegisterPasswordStep } from './steps/RegisterPasswordStep';
import { styles } from './styles';

export default function AuthSessionScreen() {
  const { t } = useTranslation();
  const flow = useAuthSessionFlow();
  const errorNode = <ErrorBanner message={flow.error} />;

  const renderStep = () => {
    switch (flow.view) {
      case 'login':
        return (
          <LoginStep
            email={flow.email}
            password={flow.password}
            showPass={flow.showPass}
            loading={flow.loading}
            errorNode={errorNode}
            onEmailChange={flow.setEmail}
            onPasswordChange={flow.setPassword}
            onTogglePassword={() => flow.setShowPass((current) => !current)}
            onLogin={flow.handleLogin}
            onForgot={() => flow.gotoView('forgot')}
            onRegister={flow.beginRegister}
          />
        );
      case 'register_email':
        return (
          <RegisterEmailStep
            email={flow.email}
            loading={flow.loading}
            errorNode={errorNode}
            onEmailChange={flow.setEmail}
            onNext={flow.advanceToPassword}
          />
        );
      case 'register_password':
        return (
          <RegisterPasswordStep
            password={flow.password}
            showPass={flow.showPass}
            loading={flow.loading}
            errorNode={errorNode}
            onPasswordChange={flow.setPassword}
            onTogglePassword={() => flow.setShowPass((current) => !current)}
            onRegister={flow.handleRegister}
          />
        );
      case 'register_confirm':
        return (
          <RegisterConfirmStep
            email={flow.email}
            code={flow.recoveryCode}
            loading={flow.loading}
            errorNode={errorNode}
            onCodeChange={flow.handleCodeChange}
            onConfirm={flow.handleConfirmRegistration}
            onResend={flow.handleResendCode}
            resendCooldownSeconds={flow.resendCooldownSeconds}
          />
        );
      case 'forgot':
        return (
          <ForgotEmailStep
            email={flow.email}
            loading={flow.loading}
            errorNode={errorNode}
            onEmailChange={flow.setEmail}
            onSendCode={flow.handleSendCode}
          />
        );
      case 'forgot_confirm':
        return (
          <ForgotConfirmStep
            code={flow.recoveryCode}
            newPassword={flow.newPassword}
            loading={flow.loading}
            errorNode={errorNode}
            onCodeChange={flow.handleCodeChange}
            onNewPasswordChange={flow.setNewPassword}
            onConfirmReset={flow.handleConfirmReset}
          />
        );
      case 'new_password_required':
        return (
          <NewPasswordRequiredStep
            newPassword={flow.newPassword}
            showPass={flow.showPass}
            loading={flow.loading}
            errorNode={errorNode}
            onNewPasswordChange={flow.setNewPassword}
            onTogglePassword={() => flow.setShowPass((current) => !current)}
            onConfirm={flow.handleCompleteNewPassword}
          />
        );
      default:
        return null;
    }
  };

  return (
    <EdgeToEdgeScreen style={styles.root} contentStyle={styles.rootContent}>
      <View style={styles.topNav}>
        {flow.canGoBack ? (
          <TouchableOpacity onPress={flow.handleGoBack} style={styles.backButton}>
            <Icon name="chevron-back" size={28} color={C.textPrimary} />
          </TouchableOpacity>
        ) : (
          <View style={styles.backButtonPlaceholder} />
        )}

        {flow.view === 'register_email' && (
          <TouchableOpacity onPress={() => flow.gotoView('login')}>
            <Text style={styles.tertiaryText}>{t('auth.login')}</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {flow.showHeaderLogo && (
          <View style={styles.brandContainer}>
            <Image source={require('../../assets/images/logo.png')} style={styles.logoImage} resizeMode="contain" />
          </View>
        )}

        <Animated.View style={[styles.mainCard, { transform: [{ translateX: flow.shakeAnim }] }]}>
          {renderStep()}
        </Animated.View>
      </ScrollView>

      <AuthAlertModal alertConfig={flow.alertConfig} onClose={() => flow.setAlertConfig(null)} />
    </EdgeToEdgeScreen>
  );
}
