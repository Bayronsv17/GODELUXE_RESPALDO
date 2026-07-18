import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
import React, { useCallback } from 'react';
import { Image, Modal, StatusBar, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { APP_CONFIG } from './config/appConfig';
import './i18n';
import DriverShell from './app/DriverShell';
import { AppButton } from './components/ui/AppButton';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import { PendingVerificationScreen } from './screens/PendingVerificationScreen';
import AuthSessionScreen from './screens/AuthSessionScreen';
import DriverRegistrationScreen from './screens/DriverRegistrationScreen';
import { useDriverBootstrap } from './hooks/useDriverBootstrap';
import { OnboardingExitReason } from './screens/OnboardingScreen';
import { markDriverOnboardingCompleted } from './services/onboardingService';

let StripeProvider: React.ComponentType<any> = ({ children }: any) => <>{children}</>;
try {
  const StripeModule = require('@stripe/stripe-react-native');
  if (StripeModule?.StripeProvider) {
    StripeProvider = StripeModule.StripeProvider;
  }
} catch {
  // Tests and unlinked native binaries can render without Stripe native bindings.
}

export default function DriverApp() {
  return (
    <StripeProvider
      publishableKey={APP_CONFIG.REST_API.STRIPE_PUBLISHABLE_KEY}
      merchantIdentifier="merchant.com.godeluxe"
    >
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaProvider>
          <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />
          <AppContent />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </StripeProvider>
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
    setAlertConfig,
    setShowOnboarding,
    showOnboarding,
  } = useDriverBootstrap();

  const handleOnboardingExit = useCallback((reason: OnboardingExitReason) => {
    if (reason === 'closed') {
      setShowOnboarding(false);
      return;
    }

    if (!authUser?.userId) {
      setShowOnboarding(false);
      return;
    }

    markDriverOnboardingCompleted(authUser.userId)
      .catch(() => undefined)
      .finally(() => setShowOnboarding(false));
  }, [authUser?.userId, setShowOnboarding]);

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

      <Modal visible={!!alertConfig} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            {!!alertConfig?.title && (
              <Text style={styles.modalTitle}>{alertConfig.title}</Text>
            )}
            <Text style={styles.modalMessage}>{alertConfig?.message}</Text>
            <View style={styles.modalBtnRow}>
              {alertConfig?.cancelText && (
                <AppButton
                  title={alertConfig.cancelText}
                  variant="secondary"
                  fullWidth
                  style={styles.modalBtnHalf}
                  onPress={() => {
                    alertConfig.onCancel?.();
                    setAlertConfig(null);
                  }}
                />
              )}
              <AppButton
                title={alertConfig?.confirmText || t('app.accept', 'OK')}
                variant={alertConfig?.isDestructive ? 'danger' : 'primary'}
                fullWidth
                style={alertConfig?.cancelText && styles.modalBtnHalf}
                onPress={() => {
                  void alertConfig?.onConfirm?.();
                  setAlertConfig(null);
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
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
  modalOverlay: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#E5E5EA',
    borderRadius: 24,
    borderWidth: 1,
    elevation: 8,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 24,
  },
  modalTitle: {
    color: '#1C1C1E',
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 12,
    textAlign: 'center',
  },
  modalMessage: {
    color: '#636366',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 26,
    textAlign: 'center',
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  modalBtnHalf: {
    flex: 1,
  },
});
