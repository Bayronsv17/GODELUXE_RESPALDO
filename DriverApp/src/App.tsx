import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  AppState,
  Easing,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useTranslation } from 'react-i18next';
import ReactNativeBiometrics from 'react-native-biometrics';

import { configureAmplify } from './services/amplifyConfig';
import { restoreCurrentSession, closeSession } from './services/authService';
import { getDriverDetail } from './services/goDeluxeApiService';
import { initializePushNotifications, registerBackgroundMessageHandler } from './services/pushNotificationService';
import { AuthSessionUser, DriverAccount } from './types';
import './i18n';
import { syncLanguageWithDevice } from './i18n';

import { DrawerMenu } from './components/DrawerMenu';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import { PendingVerificationScreen } from './screens/PendingVerificationScreen';
import OnboardingScreen, { ONBOARDING_DONE_KEY } from './screens/OnboardingScreen';

import { useAuthStore } from './store/useAuthStore';
import { useDriverStore } from './store/useDriverStore';
import { useOrderStore } from './store/useOrderStore';
import { restoreDailyEarnings } from './store/useOrderStore';

configureAmplify();
// Registrar handler de mensajes en background (necesario antes de AppRegistry)
registerBackgroundMessageHandler();
const rnBiometrics = new ReactNativeBiometrics();


const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';
const BIOMETRICS_VERIFIED_KEY = '@godeluxe_last_biometric_verify';
const STARTUP_HYDRATION_TIMEOUT_MS = 2500;
const ENABLE_BIOMETRICS_LOCK = false;

const withTimeout = async <T,>(promise: Promise<T>, ms: number): Promise<T | null> => {
  try {
    return await Promise.race([
      promise,
      new Promise<null>((r) => { setTimeout(() => r(null), ms); }),
    ]);
  } catch { return null; }
};

export default function DriverApp() {
  return (
    <SafeAreaProvider style={{ flex: 1 }}>
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
  const { t } = useTranslation();

  // ─── Stores ──────────────────────────────────────────────────────────
  const { authUser, setAuthUser, isUnlocked, setIsUnlocked } = useAuthStore();
  const { driverAccount, setDriverAccount } = useDriverStore();
  // SCRUM-140: para limpiar suscripciones al cerrar sesión
  const { resetOrderState, setTotalEarnings, activeOrder } = useOrderStore();

  const [alertConfig, setAlertConfig] = useState<{
    title: string;
    message: string;
    onConfirm?: () => void;
    onCancel?: () => void;
    confirmText?: string;
    cancelText?: string;
    isDestructive?: boolean;
  } | null>(null);

  // ─── UI ────────────────────────────────────────────────────────────────────
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showInbox, setShowInbox] = useState(false);
  // US-65: Onboarding para conductor recién aprobado
  const [showOnboarding, setShowOnboarding] = useState(false);

  const historyAnim = useRef(new Animated.Value(0)).current;
  const drawerAnim = useRef(new Animated.Value(0)).current;

  // ─── Hydration ─────────────────────────────────────────────────────────────
  useEffect(() => {
    syncLanguageWithDevice();

    const hydrate = async () => {
      try {
        // 1. Restaurar sesión de autenticación
        const session = await withTimeout(restoreCurrentSession(), STARTUP_HYDRATION_TIMEOUT_MS);
        if (!session) {
          setAuthUser(null);
          setIsUnlocked(true);
          return;
        }
        setAuthUser(session);

        // 2. Restaurar perfil de conductor asociado a este userId
        const raw = await withTimeout(
          AsyncStorage.getItem(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`),
          STARTUP_HYDRATION_TIMEOUT_MS,
        );
        if (raw) {
          const parsed = JSON.parse(raw) as DriverAccount;
          setDriverAccount(parsed);
        } else {
          // 2b. No hay perfil local → consultar backend para verificar si ya está registrado
          // Caso: conductor borró la app, nuevo dispositivo, o el registro previo no fue guardado
          try {
            const remoteDriver = await withTimeout(
              getDriverDetail(session.userId),
              STARTUP_HYDRATION_TIMEOUT_MS,
            );
            if (remoteDriver) {
              // El conductor existe en el backend → reconstruir perfil mínimo en PENDING_APPROVAL
              // (el admin lo aprobará y el status se actualizará)
              const [firstName = '', ...lastParts] = (remoteDriver.name || '').split(' ');
              const lastName = lastParts.join(' ');
              const reconstructed: DriverAccount = {
                userId: session.userId,
                phone: '',
                firstName,
                lastName,
                city: '',
                curp: '',
                serviceType: 'AUTO',
                vehicleModel: remoteDriver.vehicle?.model || '',
                vehiclePlate: remoteDriver.vehicle?.plate || '',
                vehicleTier: 'DELUXE',
                earningsMultiplier: 1.0,
                documents: {
                  profilePhotoUri: remoteDriver.photo_url || '',
                  licensePhotoUri: '',
                  circulationCardPhotoUri: '',
                },
                createdAt: new Date().toISOString(),
                status: 'PENDING_APPROVAL',
              };
              setDriverAccount(reconstructed);
              // Guardar en AsyncStorage para no volver a consultar
              await AsyncStorage.setItem(
                `${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`,
                JSON.stringify(reconstructed),
              ).catch(() => {});
              console.log('[App] Perfil reconstruido desde backend — conductor ya registrado.');
            }
          } catch (remoteErr) {
            console.warn('[App] No se pudo verificar conductor en backend:', remoteErr);
            // Sin conexión → dejar pasar, el formulario de registro se mostrará
          }
        }

        if (ENABLE_BIOMETRICS_LOCK) {
          setIsUnlocked(false);
          attemptBiometrics();
        } else {
          setIsUnlocked(true);
        }

        // Restaurar ganancias del día actual (si existen)
        restoreDailyEarnings().then((saved) => {
          if (saved > 0) setTotalEarnings(saved);
        }).catch(() => {});

        // US-65: Verificar si el conductor ya vio el onboarding
        const onboardingDone = await AsyncStorage.getItem(ONBOARDING_DONE_KEY).catch(() => null);
        if (!onboardingDone) setShowOnboarding(true);
      } catch (e) {
        console.warn('Hydration error', e);
        setAuthUser(null);
        setIsUnlocked(true);
      }
    };

    hydrate();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncLanguageWithDevice();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch driver account dynamically if user signs in without reloading the app
  useEffect(() => {
    if (authUser && !driverAccount) {
      AsyncStorage.getItem(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`)
        .then((raw) => {
          if (raw) {
            try {
              const parsed = JSON.parse(raw) as DriverAccount;
              setDriverAccount(parsed);
            } catch (e) {
              console.warn('Failed to parse driver account', e);
            }
          }
        })
        .catch(() => {});
    }
  }, [authUser?.userId]);



  const activeRouteId = useMemo(() => {
    if (showInbox) return 'inbox';
    if (showProfile) return 'account';
    if (showAnalytics) return 'analytics';
    if (showHistory) return 'earnings';
    return 'home';
  }, [showInbox, showProfile, showAnalytics, showHistory]);

  const handleSignOut = () => {
    setAlertConfig({
      title: 'Cerrar sesión',
      message: '¿Estás seguro de que quieres cerrar sesión?',
      confirmText: 'Cerrar sesión',
      cancelText: 'Cancelar',
      isDestructive: true,
      onConfirm: async () => {
        setDrawerOpen(false);
        closeDrawer();
        try { await closeSession(); } catch { /* ignore */ }
        // SCRUM-140: limpiar estado de órdenes — las subscriptions se desmontan automáticamente
        resetOrderState();
        // Limpiar todo el estado local
        setDriverAccount(null);
        setAuthUser(null);
        setShowHistory(false);
        setIsUnlocked(true);
      },
      onCancel: () => setAlertConfig(null),
    });
  };

  const attemptBiometrics = async (force: boolean = false) => {
    if (!ENABLE_BIOMETRICS_LOCK) { setIsUnlocked(true); return; }
    try {
      const { available } = await rnBiometrics.isSensorAvailable();
      if (!available) { setIsUnlocked(true); return; }
      if (!force) {
        const last = await AsyncStorage.getItem(BIOMETRICS_VERIFIED_KEY);
        if (last && Date.now() - parseInt(last, 10) < 43200000) { setIsUnlocked(true); return; }
      }
      const { success } = await rnBiometrics.simplePrompt({
        promptMessage: t('app.verifyIdentity', 'Confirma tu identidad'),
      });
      if (success) await AsyncStorage.setItem(BIOMETRICS_VERIFIED_KEY, Date.now().toString());
      setIsUnlocked(true);
    } catch { setIsUnlocked(true); }
  };

  // ─── Animaciones ───────────────────────────────────────────────────────────
  const openDrawer = () => {
    setDrawerOpen(true);
    Animated.spring(drawerAnim, { toValue: 1, useNativeDriver: true, tension: 65, friction: 11 }).start();
  };

  const closeDrawer = () => {
    Animated.timing(drawerAnim, {
      toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true,
    }).start(() => setDrawerOpen(false));
  };

  const openHistory = () => {
    setShowHistory(true);
    historyAnim.setValue(0);
    Animated.timing(historyAnim, {
      toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start();
  };

  const closeHistory = () => {
    Animated.timing(historyAnim, {
      toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true,
    }).start(() => setShowHistory(false));
  };

  const historyTranslateY = historyAnim.interpolate({
    inputRange: [0, 1], outputRange: [16, 0],
  });

  // ─── Screen renderers ──────────────────────────────────────────────────────
  const renderAuthScreen = () => {
    const AuthSessionScreen = require('./screens/AuthSessionScreen').default;
    return <AuthSessionScreen />;
  };

  const renderRegistrationScreen = () => {
    const DriverRegistrationScreen = require('./screens/DriverRegistrationScreen').default;
    return <DriverRegistrationScreen />;
  };

  const renderHomeScreen = () => {
    const HomeScreen = require('./screens/HomeScreen').default;
    return <HomeScreen onSwitchAccount={handleSignOut} onOpenDrawer={openDrawer} />;
  };

  const renderInboxScreen = () => {
    const InboxScreen = require('./screens/InboxScreen').default;
    return <InboxScreen activeOrder={activeOrder} onBack={() => setShowInbox(false)} />;
  };

  const renderProfileScreen = () => {
    const ProfileScreen = require('./screens/ProfileScreen').default;
    return <ProfileScreen onBack={() => setShowProfile(false)} />;
  };

  const renderHistoryScreen = () => {
    const EarningsHistoryScreen = require('./screens/EarningsHistoryScreen').default;
    return <EarningsHistoryScreen onClose={closeHistory} />;
  };

  const renderAnalyticsScreen = () => {
    const AnalyticsDashboardScreen = require('./screens/AnalyticsDashboardScreen').default;
    return <AnalyticsDashboardScreen onClose={() => setShowAnalytics(false)} />;
  };


  // ─── Shell del conductor (con perfil completo) ─────────────────────────────
  const renderDriverShell = () => {
    // Onboarding para conductor recién aprobado (US-65)
    if (showOnboarding) {
      return (
        <OnboardingScreen onDone={() => setShowOnboarding(false)} />
      );
    }

    if (showHistory) {
      return (
        <Animated.View style={{ flex: 1, opacity: historyAnim, transform: [{ translateY: historyTranslateY }] }}>
          {renderHistoryScreen()}
        </Animated.View>
      );
    }

    if (showAnalytics) {
      return renderAnalyticsScreen();
    }

    if (showProfile) {
      return renderProfileScreen();
    }

    if (showInbox) {
      return renderInboxScreen();
    }

    return (
      <View style={styles.container}>
        {renderHomeScreen()}

        <DrawerMenu
          visible={drawerOpen}
          slideAnim={drawerAnim}
          driverAccount={driverAccount!}
          activeRouteId={activeRouteId}
          email={authUser?.email}
          onClose={closeDrawer}
          onNavigateHome={() => { closeDrawer(); setShowInbox(false); setShowProfile(false); setShowAnalytics(false); setShowHistory(false); }}
          onNavigateInbox={() => { closeDrawer(); setShowInbox(true); setShowProfile(false); setShowAnalytics(false); setShowHistory(false); }}
          onNavigateAccount={() => { closeDrawer(); setShowProfile(true); setShowInbox(false); setShowAnalytics(false); setShowHistory(false); }}
          onNavigateEarnings={() => { openHistory(); setShowInbox(false); setShowProfile(false); setShowAnalytics(false); }}
          onNavigateAnalytics={() => { closeDrawer(); setShowAnalytics(true); setShowInbox(false); setShowProfile(false); setShowHistory(false); }}
          onSignOut={handleSignOut}
        />
      </View>
    );
  };

  const insets = useSafeAreaInsets();

  // ─── Root render ──────────────────────────────────────────────────────────
  // Mientras hydrata → pantalla negra (evita flash)
  if (authUser === undefined) {
    return (
      <>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <View style={styles.splashContainer} />
      </>
    );
  }

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" translucent={false} />
        <View style={{ flex: 1, backgroundColor: '#FFFFFF', paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <OfflineBanner />

          {/* Sin sesión → pantalla de login */}
          {!authUser && renderAuthScreen()}

          {/* Con sesión, sin perfil → registro de conductor */}
          {authUser && !driverAccount && renderRegistrationScreen()}

          {/* Con sesión + perfil, bloqueado por biometría */}
          {authUser && driverAccount && !isUnlocked && (
            <View style={styles.lockedWrap}>
              <Text style={styles.lockedText}>{t('app.appLocked', 'Aplicación bloqueada')}</Text>
              <TouchableOpacity style={styles.unlockButton} onPress={() => attemptBiometrics(true)}>
                <Text style={styles.unlockButtonText}>{t('app.unlock', 'Desbloquear')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Con sesión + perfil + desbloqueado + aprobado → shell principal */}
          {authUser && driverAccount && isUnlocked && driverAccount.status === 'APPROVED' && renderDriverShell()}

          {/* Con sesión + perfil en revisión → pantalla de espera */}
          {authUser && driverAccount && isUnlocked && driverAccount.status !== 'APPROVED' && (
            <PendingVerificationScreen
              onRefresh={() => {
                setAlertConfig({
                  title: 'Estado de validación',
                  message: 'Tus documentos continúan bajo revisión por nuestro equipo administrativo. Te notificaremos cuando tu cuenta sea aprobada y puedas comenzar a conducir.',
                  confirmText: 'Entendido'
                });
              }}
              onSignOut={handleSignOut}
            />
          )}
        </View>

        {/* Custom Alert Modal */}
        <Modal visible={!!alertConfig} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              {!!alertConfig?.title && (
                <Text style={styles.modalTitle}>{alertConfig.title}</Text>
              )}
              <Text style={styles.modalMessage}>{alertConfig?.message}</Text>
              <View style={styles.modalBtnRow}>
                {alertConfig?.cancelText && (
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.modalBtnCancel]}
                    onPress={() => {
                      if (alertConfig.onCancel) alertConfig.onCancel();
                      setAlertConfig(null);
                    }}
                  >
                    <Text style={styles.modalBtnCancelText}>{alertConfig.cancelText}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[
                    styles.modalBtn,
                    alertConfig?.cancelText && styles.modalBtnHalf,
                    alertConfig?.isDestructive ? styles.modalBtnDestructive : styles.modalBtnPrimary
                  ]}
                  onPress={() => {
                    if (alertConfig?.onConfirm) alertConfig.onConfirm();
                    setAlertConfig(null);
                  }}
                >
                  <Text
                    style={
                      alertConfig?.isDestructive
                        ? styles.modalBtnDestructiveText
                        : styles.modalBtnPrimaryText
                    }
                  >
                    {alertConfig?.confirmText || 'Aceptar'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  splashContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  lockedWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    gap: 20,
  },
  lockedText: {
    color: '#1C1C1E',
    fontSize: 18,
    fontWeight: '600',
  },
  unlockButton: {
    backgroundColor: '#1C1C1E',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 10,
  },
  unlockButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E5E5EA',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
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
    textAlign: 'center',
    marginBottom: 26,
    lineHeight: 22,
  },
  modalBtnRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  modalBtn: {
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnCancel: {
    flex: 1,
    backgroundColor: '#F9F9F9',
    borderWidth: 1,
    borderColor: '#E5E5EA',
  },
  modalBtnCancelText: {
    color: '#1C1C1E',
    fontSize: 15,
    fontWeight: '600',
  },
  modalBtnHalf: {
    flex: 1,
  },
  modalBtnPrimary: {
    backgroundColor: '#1C1C1E',
    width: '100%',
  },
  modalBtnPrimaryText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  modalBtnDestructive: {
    backgroundColor: 'rgba(255,59,48,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,59,48,0.3)',
  },
  modalBtnDestructiveText: {
    color: '#FF3B30',
    fontSize: 15,
    fontWeight: '700',
  },
});
