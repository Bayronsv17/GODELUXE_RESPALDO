import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
import React, { useCallback } from 'react';
import { Image, StatusBar, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import './i18n';
import DriverShell from './app/DriverShell';
import { AppDialog } from './components/ui/AppDialog';
import { AppDialogHost } from './components/ui/AppDialogHost';
import { AppButton } from './components/ui/AppButton';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import { PendingVerificationScreen } from './screens/PendingVerificationScreen';
import AuthSessionScreen from './screens/AuthSessionScreen';
import DriverRegistrationScreen from './screens/DriverRegistrationScreen';
import { useDriverBootstrap } from './hooks/useDriverBootstrap';
import { useOnboardingCompletion } from './hooks/useOnboardingCompletion';

export default function DriverApp() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />
        <AppContent />
        <AppDialogHost />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function AppContent() {
  const { t } = useTranslation();
  const {
    activeOrder,
    alertConfig,
    attemptBiometrics,
    authUser,
    driverAccount,
    handleDeleteAccount,
    handleSignOut,
    isHydrating,
    isLoadingProfile,
    isUnlocked,
    profileLoadFailed,
    retryProfileLoad,
    setAlertConfig,
    setShowOnboarding,
    showOnboarding,
  } = useDriverBootstrap();

  const closeOnboarding = useCallback(() => setShowOnboarding(false), [setShowOnboarding]);
  const handleOnboardingExit = useOnboardingCompletion({
    userId: authUser?.userId,
    close: closeOnboarding,
  });

  const renderSplashScreen = () => (
    <View style={styles.splashContainer}>
      <Image
        source={require('./assets/images/logo.png')}
        style={styles.splashLogo}
        resizeMode="contain"
      />
    </View>
  );

  const renderContent = () => {
    if (isHydrating || authUser === undefined) return renderSplashScreen();
    if (!authUser) return <AuthSessionScreen />;
    if (isLoadingProfile) return renderSplashScreen();
    if (profileLoadFailed) {
      return (
        <View style={styles.accountLoadError}>
          <Text style={styles.accountLoadErrorTitle}>
            {t('app.accountLoadErrorTitle', 'No pudimos cargar tu cuenta')}
          </Text>
          <Text style={styles.accountLoadErrorMessage}>
            {t('app.accountLoadErrorMessage', 'Tu registro sigue guardado. Revisa tu conexión e inténtalo de nuevo.')}
          </Text>
          <View style={styles.accountLoadErrorActions}>
            <AppButton
              title={t('app.retry', 'Reintentar')}
              onPress={() => void retryProfileLoad()}
            />
            <AppButton
              title={t('app.switchAccount', 'Cambiar de cuenta')}
              onPress={handleSignOut}
              variant="secondary"
            />
          </View>
        </View>
      );
    }
    if (!driverAccount || driverAccount.status === 'REJECTED') return <DriverRegistrationScreen />;
    if (!isUnlocked) {
      return (
        <View style={styles.lockedWrap}>
          <Text style={styles.lockedText}>{t('app.locked', 'App locked')}</Text>
          <AppButton title={t('app.unlock', 'Unlock')} onPress={() => attemptBiometrics(true)} />
        </View>
      );
    }
    if (driverAccount.status === 'PENDING_APPROVAL') {
      return (
        <PendingVerificationScreen
          onSignOut={handleSignOut}
        />
      );
    }
    if (driverAccount.status === 'APPROVED') {
      return (
        <DriverShell
          activeOrder={activeOrder}
          authUser={authUser}
          driverAccount={driverAccount}
          hasOnboarding={showOnboarding}
          onDeleteAccount={handleDeleteAccount}
          onExitOnboarding={handleOnboardingExit}
          onSignOut={handleSignOut}
        />
      );
    }

    return renderSplashScreen();
  };

  return (
    <ErrorBoundary>
      <View style={styles.container}>
        <OfflineBanner />
        {renderContent()}
      </View>

      <AppDialog
        visible={!!alertConfig}
        title={alertConfig?.title}
        message={alertConfig?.message}
        icon={alertConfig?.icon}
        tone={alertConfig?.isDestructive ? 'danger' : 'neutral'}
        onDismiss={alertConfig?.cancelText ? () => {
          const cancel = alertConfig.onCancel;
          setAlertConfig(null);
          cancel?.();
        } : undefined}
        actions={[
          {
            label: alertConfig?.confirmText || t('app.accept', 'OK'),
            variant: alertConfig?.isDestructive ? 'danger' : 'primary',
            onPress: () => {
              const confirm = alertConfig?.onConfirm;
              setAlertConfig(null);
              void confirm?.();
            },
          },
          ...(alertConfig?.cancelText ? [{
            label: alertConfig.cancelText,
            variant: 'secondary' as const,
            onPress: () => {
              const cancel = alertConfig.onCancel;
              setAlertConfig(null);
              cancel?.();
            },
          }] : []),
        ]}
      />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  splashContainer: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  splashLogo: {
    height: 100,
    width: 200,
  },
  lockedWrap: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    gap: 20,
    justifyContent: 'center',
  },
  lockedText: {
    color: '#1C1C1E',
    fontSize: 18,
    fontWeight: '600',
  },
  accountLoadError: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  accountLoadErrorTitle: {
    color: '#1C1C1E',
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  accountLoadErrorMessage: {
    color: '#636366',
    fontSize: 15,
    lineHeight: 22,
    marginTop: 10,
    maxWidth: 360,
    textAlign: 'center',
  },
  accountLoadErrorActions: {
    gap: 10,
    marginTop: 24,
    maxWidth: 360,
    width: '100%',
  },
});
