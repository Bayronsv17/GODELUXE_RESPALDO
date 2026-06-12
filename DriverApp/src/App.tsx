import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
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
  Image,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUrl } from 'aws-amplify/storage';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useTranslation } from 'react-i18next';
import ReactNativeBiometrics from 'react-native-biometrics';

// Fallback local StripeProvider if native modules are not linked/compiled.
let StripeProvider: React.ComponentType<any> = ({ children }: any) => <>{children}</>;
try {
  // Try to require the real native module, if present in the binary.
  const StripeModule = require('@stripe/stripe-react-native');
  if (StripeModule && StripeModule.StripeProvider) {
    StripeProvider = StripeModule.StripeProvider;
  }
} catch (e) {
  console.log('[StripeProvider] StripeSdk not available in native binary, using dummy fallback.');
}
import { APP_CONFIG } from './config/appConfig';
import { configureAmplify } from './services/amplifyConfig';
import { restoreCurrentSession, closeSession } from './services/authService';
import { fetchProviderStatus, fetchFullProviderAccount, subscribeToProviderStatus, updateProviderMultiplier } from './services/providerOnboardingService';
import { listUserCars, createDriverCar, fetchCompletedOrders } from './services/amplifyDataService';
import { LAST_LOCATION_KEY } from './hooks/useDriverLocation';
import { TIER_MOCK_DATA } from './constants/driverConstants';
import { initializePushNotifications, registerForegroundMessageHandler, registerTokenRefreshListener, revokeFCMToken } from './services/pushNotificationService';
import { clearProviderFcmToken, updateProviderFcmToken } from './services/providerOnboardingService';
import { AuthSessionUser, DriverAccount, VehicleTier } from './types';
import './i18n';
import { syncLanguageWithDevice } from './i18n';

import { DrawerMenu } from './components/DrawerMenu';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import { PendingVerificationScreen } from './screens/PendingVerificationScreen';
import OnboardingScreen, { ONBOARDING_DONE_KEY } from './screens/OnboardingScreen';
import AuthSessionScreen from './screens/AuthSessionScreen';
import { useOfflineQueueStore } from './store/useOfflineQueueStore';
import DriverRegistrationScreen from './screens/DriverRegistrationScreen';
import HomeScreen from './screens/HomeScreen';
import InboxScreen from './screens/InboxScreen';
import ProfileScreen from './screens/ProfileScreen';
import EarningsHistoryScreen from './screens/EarningsHistoryScreen';
import AnalyticsDashboardScreen from './screens/AnalyticsDashboardScreen';
import ChatScreen from './screens/ChatScreen';
import WalletScreen from './screens/WalletScreen';

import { useAuthStore } from './store/useAuthStore';
import { useDriverStore } from './store/useDriverStore';
import { useOrderStore } from './store/useOrderStore';
import { restoreDailyEarnings } from './store/useOrderStore';
import { useChatStore } from './store/useChatStore';
import { saveSecureData, getSecureData, removeSecureData } from './utils/secureStorage';

configureAmplify();
const rnBiometrics = new ReactNativeBiometrics();


const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';
const BIOMETRICS_VERIFIED_KEY = '@godeluxe_last_biometric_verify';
const STARTUP_HYDRATION_TIMEOUT_MS = 2500;
const ENABLE_BIOMETRICS_LOCK = true;

const withTimeout = async <T,>(promise: Promise<T>, ms: number): Promise<T | null> => {
  try {
    return await Promise.race([
      promise,
      new Promise<null>((r) => { setTimeout(() => r(null), ms); }),
    ]);
  } catch { return null; }
};

/**
 * Pre-calienta el caché de stats del Drawer (estilo Uber/DiDi).
 * Se ejecuta en background al arrancar la app, para que la primera apertura del drawer
 * muestre los datos instantáneamente desde AsyncStorage sin ninguna espera visible.
 */
const prewarmDrawerCache = async (userId: string, carId: string): Promise<void> => {
  try {
    const orders = await fetchCompletedOrders(carId);
    const rated = orders.filter(o => o.providerRating != null && (o.providerRating as number) > 0);
    const avg = rated.length > 0
      ? rated.reduce((acc, o) => acc + ((o.providerRating as number) || 0), 0) / rated.length
      : null;
    const stats = {
      rating: avg !== null ? avg.toFixed(1) : '--',
      completed: orders.length,
      totalHistory: orders.length,
      ratedTrips: rated.length,
    };
    await AsyncStorage.setItem(`drawer_stats_${userId}`, JSON.stringify(stats));
  } catch (e) {
    console.warn('[prewarmDrawerCache] Error:', e);
  }
};


export default function DriverApp() {
  return (
    <StripeProvider
      publishableKey={APP_CONFIG.REST_API.STRIPE_PUBLISHABLE_KEY}
      merchantIdentifier="merchant.com.godeluxe"
    >
      <SafeAreaProvider style={{ flex: 1 }}>
        <AppContent />
      </SafeAreaProvider>
    </StripeProvider>
  );
}

function AppContent() {
  const { t } = useTranslation();

  // ─── Stores ──────────────────────────────────────────────────────────
  const { authUser, setAuthUser, isUnlocked, setIsUnlocked } = useAuthStore();
  const { driverAccount, setDriverAccount, setCar, setPhotoUrl, setLastLocation } = useDriverStore();
  // SCRUM-140: para limpiar suscripciones al cerrar sesión
  const { resetOrderState, setTotalEarnings, activeOrder, driverStatus } = useOrderStore();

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
  const [showSupportChat, setShowSupportChat] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [acceptAllTypes, setAcceptAllTypes] = useState(false);
  // US-65: Onboarding para conductor recién aprobado
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [isHydrating, setIsHydrating] = useState(true);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);

  const historyAnim = useRef(new Animated.Value(0)).current;
  const drawerAnim = useRef(new Animated.Value(0)).current;

  // ─── Live Status Subscription (Uber/Didi Style) ───────────────────────────
  useEffect(() => {
    if (!authUser?.userId || !driverAccount) return;

    // Solo suscribirse si no está aprobado (si ya está aprobado, no hace falta escuchar cambios de status básicos)
    if (driverAccount.status === 'APPROVED') return;

    console.log('[App] Activando suscripción de estado en tiempo real para:', authUser.userId);

    const unsubscribe = subscribeToProviderStatus(authUser.userId, async (newStatus, reason) => {
      console.log('[App] Cambio de estado detectado vía suscripción:', newStatus);

      if (newStatus !== driverAccount.status) {
        // Bajamos el perfil completo para asegurar que tenemos todos los datos
        const fullAccount = await fetchFullProviderAccount(authUser.userId);
        if (fullAccount) {
          // Auto-healing de multiplicadores (GO Black, etc) para registros previos o erróneos
          const tierInfo = TIER_MOCK_DATA[fullAccount.vehicleTier as VehicleTier];
          if (tierInfo && fullAccount.earningsMultiplier === 1.0 && tierInfo.multiplier !== 1.0) {
            console.log(`[Hydration] Reparando multiplicador para ${fullAccount.vehicleTier}: 1.0 -> ${tierInfo.multiplier}`);
            updateProviderMultiplier(authUser.userId, tierInfo.multiplier).catch(() => { });
            fullAccount.earningsMultiplier = tierInfo.multiplier;
          }
          setDriverAccount(fullAccount);
          await saveSecureData(
            `${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`,
            JSON.stringify(fullAccount)
          );
        }
      }
    });

    return () => {
      console.log('[App] Desactivando suscripción de estado.');
      unsubscribe();
    };
  }, [authUser?.userId, driverAccount?.status]);

  // ─── Hydration ─────────────────────────────────────────────────────────────
  useEffect(() => {
    syncLanguageWithDevice();

    // Inicializar cola offline y listener de red
    useOfflineQueueStore.getState().initStore();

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

        // 2. Restaurar perfil de conductor (Local -> Remote)
        let account: DriverAccount | null = null;
        const raw = await withTimeout(
          getSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`),
          STARTUP_HYDRATION_TIMEOUT_MS,
        );
        if (raw) {
          account = JSON.parse(raw) as DriverAccount;
          fetchFullProviderAccount(session.userId).then((remote) => {
            console.log('[AppHydration] fetchFullProviderAccount result documents:', remote?.documents);
            if (remote) {
              setDriverAccount(remote);
              saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`, JSON.stringify(remote));
              if (remote.documents?.profilePhotoUri) {
                console.log('[AppHydration] Intentando getUrl (remote) con path:', remote.documents.profilePhotoUri);
                getUrl({
                  key: remote.documents.profilePhotoUri.replace(/^public\//, ''),
                  options: { accessLevel: 'guest', expiresIn: 3600 },
                }).then((res) => {
                  console.log('[AppHydration] getUrl ÉXITO (remote):', res.url.toString());
                  setPhotoUrl(res.url.toString().replace(/\+/g, '%2B'));
                }).catch((e) => {
                  console.error('[AppHydration] getUrl ERROR (remote):', e);
                });
              } else {
                console.log('[AppHydration] remote.documents.profilePhotoUri está VACÍO en DynamoDB!');
              }
            }
          }).catch((e) => {
            console.error('[AppHydration] fetchFullProviderAccount ERROR:', e);
          });
        } else {
          const remoteAccount = await withTimeout(fetchFullProviderAccount(session.userId), STARTUP_HYDRATION_TIMEOUT_MS);
          if (remoteAccount) {
            account = remoteAccount;
            await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`, JSON.stringify(account));
          }
        }
        if (account) setDriverAccount(account);

        // 3. Vincular Vehículo (Car) — CRÍTICO para robustez
        if (account) {
          const cars = await withTimeout(listUserCars(session.userId), STARTUP_HYDRATION_TIMEOUT_MS).catch(() => []);
          const existingCar = cars?.[0];
          if (existingCar) {
            setCar(existingCar);
            if (existingCar.isActive) setTotalEarnings(0, session.userId);
            // Pre-calentar caché del drawer en background — para que la primera apertura sea instantánea
            void prewarmDrawerCache(session.userId, existingCar.id);
          } else {
            // Si el conductor es nuevo o no tiene coche, creamos uno base (uberX)
            const newCar = await createDriverCar({
              userId: session.userId,
              type: 'UberX',
              isActive: false,
              latitude: 0, longitude: 0,
            }).catch(() => null);
            if (newCar) setCar(newCar);
          }
        }

        // 4. Seguridad Biométrica
        if (ENABLE_BIOMETRICS_LOCK) {
          setIsUnlocked(false);
          attemptBiometrics();
        } else {
          setIsUnlocked(true);
        }

        // 5. Ganancias y Onboarding
        restoreDailyEarnings(session.userId).then((saved) => {
          if (saved > 0) setTotalEarnings(saved, session.userId);
        }).catch(() => { });

        // 6. Pre-carga de Foto de Perfil (Uber/Didi Style)
        if (account?.documents?.profilePhotoUri) {
          console.log('[AppHydration] Intentando getUrl (local) con path:', account.documents.profilePhotoUri);
          getUrl({
            key: account.documents.profilePhotoUri.replace(/^public\//, ''),
            options: { accessLevel: 'guest', expiresIn: 3600 },
          }).then((res) => {
            console.log('[AppHydration] getUrl ÉXITO (local):', res.url.toString());
            const cleanUrl = res.url.toString().replace(/\+/g, '%2B');
            setPhotoUrl(cleanUrl);
          }).catch((e) => {
            console.error('[AppHydration] getUrl ERROR (local):', e);
            setPhotoUrl(null);
          });
        } else {
          console.log('[AppHydration] account.documents.profilePhotoUri (local) está VACÍO!');
        }

        // 7. Pre-carga de Última Ubicación (Uber/Didi Style) - Await para tener la ubicación cargada antes de desmontar el Splash
        try {
          const rawLocation = await AsyncStorage.getItem(LAST_LOCATION_KEY);
          if (rawLocation) {
            setLastLocation(JSON.parse(rawLocation));
          }
        } catch (err) {
          console.warn('[AppHydration] Error cargando ubicación cacheada:', err);
        }

        const onboardingDone = await AsyncStorage.getItem(ONBOARDING_DONE_KEY).catch(() => null);
        if (!onboardingDone) setShowOnboarding(true);

      } catch (e) {
        console.warn('[App] Pipeline de hidratación falló:', e);
        setAuthUser(null);
        setIsUnlocked(true);
      } finally {
        setIsHydrating(false);
        setIsLoadingProfile(false);
      }
    };

    hydrate();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncLanguageWithDevice();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Push Notifications: foreground listener + token refresh ────────────────
  useEffect(() => {
    if (!authUser?.userId || !driverAccount) return;

    const shouldEnablePush =
      driverAccount.status === 'APPROVED' &&
      driverStatus === 'ONLINE' &&
      !activeOrder;

    if (!shouldEnablePush) {
      void revokeFCMToken();
      void clearProviderFcmToken(authUser.userId);
      return;
    }

    // Listener de mensajes en foreground (mientras el conductor usa la app)
    const unsubForeground = registerForegroundMessageHandler();

    // Listener de refresh de token (Firebase puede rotar el token)
    const unsubRefresh = registerTokenRefreshListener((newToken) => {
      if (authUser?.userId) {
        void updateProviderFcmToken(authUser.userId, newToken);
      }
    });

    // Inicializar push notifications (permisos + canal + token → backend)
    initializePushNotifications().then((token) => {
      if (token && authUser?.userId) {
        void updateProviderFcmToken(authUser.userId, token);
      }
    });

    return () => {
      unsubForeground();
      unsubRefresh();
      void revokeFCMToken();
      void clearProviderFcmToken(authUser.userId);
    };
  }, [authUser?.userId, driverAccount?.status, driverStatus, activeOrder?.id]);


  // Fetch driver account dynamically if user signs in without reloading the app
  useEffect(() => {
    if (authUser && !driverAccount) {
      setIsLoadingProfile(true);

      const loadProfileAndData = async () => {
        try {
          // 1. Intentar local
          const raw = await getSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`);
          let account: DriverAccount | null = null;

          if (raw) {
            account = JSON.parse(raw) as DriverAccount;
            setDriverAccount(account);
          } else {
            // 2. Si no hay local, intentar remoto (nuevo dispositivo)
            console.log('[App] Perfil no encontrado localmente, intentando remoto para:', authUser.userId);
            account = await fetchFullProviderAccount(authUser.userId);
            if (account) {
              setDriverAccount(account);
              await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`, JSON.stringify(account));
            }
          }

          if (account) {
            // 3. Cargar Car (Vehículo) - Necesario para operar
            const cars = await listUserCars(authUser.userId).catch(() => []);
            const existingCar = cars?.[0];
            if (existingCar) {
              setCar(existingCar);
            } else {
              const newCar = await createDriverCar({
                userId: authUser.userId,
                type: 'UberX',
                isActive: false,
                latitude: 0, longitude: 0,
              }).catch(() => null);
              if (newCar) setCar(newCar);
            }

            // 4. Pre-carga de Foto si existe
            if (account.documents?.profilePhotoUri) {
              getUrl({
                path: account.documents.profilePhotoUri,
                options: { expiresIn: 3600 },
              }).then((res) => {
                setPhotoUrl(res.url.toString());
              }).catch(() => { });
            }

            // 5. Ganancias diarias
            restoreDailyEarnings(authUser.userId).then((saved) => {
              if (saved > 0) setTotalEarnings(saved, authUser.userId);
            }).catch(() => { });

            // 6. Pre-carga de Última Ubicación (Uber/Didi Style)
            try {
              const rawLocation = await AsyncStorage.getItem(LAST_LOCATION_KEY);
              if (rawLocation) {
                setLastLocation(JSON.parse(rawLocation));
              }
            } catch (err) {
              console.warn('[App] Error cargando ubicación cacheada tras login:', err);
            }
          }
        } catch (e) {
          console.warn('[App] Error cargando perfil tras login:', e);
        } finally {
          // Un pequeño delay para que el splash se vea suave
          setTimeout(() => setIsLoadingProfile(false), 800);
        }
      };

      loadProfileAndData();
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
    if (activeOrder) {
      Alert.alert(
        t('home.activeTrip', 'Viaje activo'),
        t('home.cannotSignOutDuringTrip', 'No puedes cerrar sesión mientras tienes un viaje activo.')
      );
      return;
    }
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
        // Limpiar caché de chat
        useChatStore.getState().clearAll();
        // Limpiar todo el estado local
        if (authUser?.userId) {
          await removeSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`);
        }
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
    Animated.spring(drawerAnim, { toValue: 1, useNativeDriver: false, tension: 65, friction: 11 }).start();
  };

  const closeDrawer = () => {
    Animated.timing(drawerAnim, {
      toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: false,
    }).start(() => setDrawerOpen(false));
  };

  const openHistory = () => {
    setShowHistory(true);
    historyAnim.setValue(0);
    Animated.timing(historyAnim, {
      toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false,
    }).start();
  };

  const closeHistory = () => {
    Animated.timing(historyAnim, {
      toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: false,
    }).start(() => setShowHistory(false));
  };

  const historyTranslateY = historyAnim.interpolate({
    inputRange: [0, 1], outputRange: [16, 0],
  });

  // ─── Screen renderers ──────────────────────────────────────────────────────
  const renderAuthScreen = () => {
    return <AuthSessionScreen />;
  };

  const renderRegistrationScreen = () => {
    return <DriverRegistrationScreen />;
  };

  const renderHomeScreen = () => {
    return <HomeScreen onSwitchAccount={handleSignOut} onOpenDrawer={openDrawer} acceptAllTypes={acceptAllTypes} />;
  };

  const renderInboxScreen = () => {
    return <InboxScreen activeOrder={activeOrder} onBack={() => setShowInbox(false)} />;
  };

  const renderProfileScreen = () => {
    return <ProfileScreen onBack={() => setShowProfile(false)} />;
  };

  const renderHistoryScreen = () => {
    return <EarningsHistoryScreen onClose={closeHistory} />;
  };

  const renderAnalyticsScreen = () => {
    return <AnalyticsDashboardScreen onClose={() => setShowAnalytics(false)} />;
  };

  const renderWalletScreen = () => {
    return <WalletScreen onClose={() => setShowWallet(false)} driverToken={authUser?.userId} />;
  };


  // ─── Shell del conductor (con perfil completo) ─────────────────────────────
  const renderDriverShell = () => {
    // Onboarding para conductor recién aprobado (US-65)
    if (showOnboarding) {
      return <OnboardingScreen onDone={() => setShowOnboarding(false)} />;
    }

    return (
      <View style={styles.container}>
        {/* El mapa siempre se queda montado en el fondo para evitar parpadeos y recargas de GPS */}
        {renderHomeScreen()}

        {/* Capas superiores (Overlays) */}
        {showHistory && (
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#FFF', opacity: historyAnim, transform: [{ translateY: historyTranslateY }] }]}>
            {renderHistoryScreen()}
          </Animated.View>
        )}

        {showAnalytics && (
          <View style={StyleSheet.absoluteFill}>
            {renderAnalyticsScreen()}
          </View>
        )}

        {showProfile && (
          <View style={StyleSheet.absoluteFill}>
            {renderProfileScreen()}
          </View>
        )}

        {showInbox && (
          <View style={StyleSheet.absoluteFill}>
            {renderInboxScreen()}
          </View>
        )}

        {showWallet && (
          <View style={StyleSheet.absoluteFill}>
            {renderWalletScreen()}
          </View>
        )}

        {/* Modal Chat de Soporte */}
        <Modal
          visible={showSupportChat}
          animationType="slide"
          presentationStyle="fullScreen"
          onRequestClose={() => setShowSupportChat(false)}
        >
          {authUser && driverAccount && (
            <ChatScreen
              orderId={`support-${authUser.userId}`}
              driver={driverAccount as any}
              passengerLocale="es"
              onClose={() => setShowSupportChat(false)}
            />
          )}
        </Modal>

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
          onNavigateSupport={() => { setShowSupportChat(true); }}
          onNavigateWallet={() => { closeDrawer(); setShowWallet(true); setShowInbox(false); setShowProfile(false); setShowAnalytics(false); setShowHistory(false); }}
          onSignOut={handleSignOut}
          acceptAllTypes={acceptAllTypes}
          onToggleAcceptAllTypes={() => setAcceptAllTypes(prev => !prev)}
          hasActiveOrder={Boolean(activeOrder)}
        />
      </View>
    );
  };

  const insets = useSafeAreaInsets();

  // Mientras hydrata o verifica cuenta → pantalla de Splash con logo
  const renderSplashScreen = () => (
    <View style={styles.splashContainer}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <Image
        source={require('./assets/images/logo.png')}
        style={styles.splashLogo}
        resizeMode="contain"
      />
    </View>
  );

  if (isHydrating || authUser === undefined) {
    return renderSplashScreen();
  }

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" translucent={false} />
        <View style={{ flex: 1, backgroundColor: '#FFFFFF', paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <OfflineBanner />

          {/* Sin sesión → pantalla de login */}
          {!authUser && renderAuthScreen()}

          {/* Con sesión, pero aún verificando si tiene perfil o cargando → Splash */}
          {authUser && isLoadingProfile && renderSplashScreen()}

          {/* Con sesión, ya verificamos y NO tiene perfil O está RECHAZADO → registro de conductor */}
          {authUser && !isLoadingProfile && (!driverAccount || driverAccount.status === 'REJECTED') && renderRegistrationScreen()}

          {/* Con sesión + perfil, bloqueado por biometría */}
          {authUser && driverAccount && !isLoadingProfile && !isUnlocked && (
            <View style={styles.lockedWrap}>
              <Text style={styles.lockedText}>{t('app.appLocked', 'Aplicación bloqueada')}</Text>
              <TouchableOpacity style={styles.unlockButton} onPress={() => attemptBiometrics(true)}>
                <Text style={styles.unlockButtonText}>{t('app.unlock', 'Desbloquear')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Con sesión + perfil + desbloqueado + aprobado → shell principal */}
          {authUser && driverAccount && !isLoadingProfile && isUnlocked && driverAccount.status === 'APPROVED' && renderDriverShell()}

          {/* Con sesión + perfil en revisión → pantalla de espera */}
          {authUser && driverAccount && !isLoadingProfile && isUnlocked &&
            driverAccount.status === 'PENDING_APPROVAL' && (
              <PendingVerificationScreen
                onRefresh={async () => {
                  if (!authUser) return;
                  try {
                    const updated = await fetchFullProviderAccount(authUser.userId);
                    if (updated) {
                      if (updated.status === 'APPROVED') {
                        setDriverAccount(updated);
                        await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`, JSON.stringify(updated));
                        setAlertConfig({
                          title: '¡Excelente!',
                          message: 'Tu cuenta ha sido aprobada. Bienvenido a GO DELUXE.',
                          confirmText: 'Entrar',
                        });
                      } else {
                        setAlertConfig({
                          title: 'Perfil en revisión',
                          message: 'Tu documentación sigue siendo validada por nuestro equipo de soporte. Te notificaremos pronto.',
                          confirmText: 'Entendido',
                        });
                      }
                    }
                  } catch (err) {
                    console.warn('[App] Error al verificar estado del perfil:', err);
                    setAlertConfig({
                      title: 'Error',
                      message: 'No pudimos verificar tu estado en este momento. Intenta más tarde.',
                      confirmText: 'Aceptar',
                    });
                  }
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashLogo: {
    width: 200,
    height: 100,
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
