import { AppAlert as Alert } from '../store/useAppDialogStore';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactNativeBiometrics from 'react-native-biometrics';
import { useTranslation } from 'react-i18next';
import { syncLanguageWithDevice } from '../i18n';
import { LAST_LOCATION_KEY } from './useDriverLocation';
import { hasCompletedDriverOnboarding } from '../services/onboardingService';
import { setDriverAvailability } from '../services/driverApiService';
import { closeSession, deleteCurrentUserAccount, restoreCurrentSession } from '../services/authService';
import {
  clearLocalDriverSession,
  heartbeatDriverSession,
  isDriverSessionReplaced,
  releaseDriverSession,
  updateActiveSessionFcmToken,
  validateDriverSession,
} from '../services/driverSessionService';
import {
  clearProviderFcmToken,
  fetchProviderFcmToken,
  fetchFullProviderAccount,
  subscribeToProviderStatus,
} from '../services/providerOnboardingService';
import {
  getPushDiagnostics,
  initializePushNotificationsDetailed,
  registerForegroundMessageHandler,
  registerNotificationOpenedHandler,
  registerTokenRefreshListener,
  revokeFCMToken,
  setPushDriverService,
} from '../services/pushNotificationService';
import { useAuthStore } from '../store/useAuthStore';
import { useChatStore } from '../store/useChatStore';
import { resetChatMessagingQueue } from '../services/chatMessagingService';
import { useDriverStore } from '../store/useDriverStore';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { useOrderStore } from '../store/useOrderStore';
import { DriverAccount } from '../types';
import { ensureDriverCar } from '../services/driverVehicleService';
import { getSecureData, removeSecureData, saveSecureData } from '../utils/secureStorage';
import { sanitizeDiagnostics } from '../utils/secureDiagnostics';
import { prewarmDrawerStats } from './useDrawerStats';
import { resolveDriverBootstrapAccount } from './driverBootstrapPolicy';

const rnBiometrics = new ReactNativeBiometrics();
const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';
const BIOMETRICS_VERIFIED_KEY = '@godeluxe_last_biometric_verify';
const LOCAL_ACCOUNT_TIMEOUT_MS = 5000;
const REMOTE_ACCOUNT_TIMEOUT_MS = 15000;
const STARTUP_HYDRATION_TIMEOUT_MS = 25000;
const ENABLE_BIOMETRICS_LOCK = false;
const DRIVER_SESSION_HEARTBEAT_MS = 45000;

const logPushBootstrap = (message: string, meta?: Record<string, unknown>) => {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;
  console.info('[push][bootstrap]', sanitizeDiagnostics(meta ? { message, ...meta } : message));
};

const warnPushBootstrap = (message: string, meta?: Record<string, unknown>) => {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;
  console.warn('[push][bootstrap]', sanitizeDiagnostics(meta ? { message, ...meta } : message));
};

export interface AppAlertConfig {
  icon?: string;
  title: string;
  message: string;
  onConfirm?: () => void | Promise<void>;
  onCancel?: () => void;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
}

const withTimeout = async <T,>(promise: Promise<T>, ms: number): Promise<T | null> => {
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), ms);
      }),
    ]);
  } catch {
    return null;
  }
};

export function useDriverBootstrap() {
  const { t } = useTranslation();
  const { authUser, isUnlocked, setAuthUser, setIsUnlocked } = useAuthStore();
  const { driverAccount, setCar, setDriverAccount, setLastLocation } = useDriverStore();
  const { activeOrder, resetOrderState } = useOrderStore();
  const [alertConfig, setAlertConfig] = useState<AppAlertConfig | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [profileLoadFailed, setProfileLoadFailed] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);

  const provisionApprovedDriverCar = useCallback(async (userId: string, account: DriverAccount) => {
    if (account.status !== 'APPROVED') return null;
    if (useAuthStore.getState().authUser?.userId !== userId) return null;

    try {
      const car = await ensureDriverCar({
        userId,
        vehicleTier: account.vehicleTier,
      });
      if (useAuthStore.getState().authUser?.userId !== userId) return null;
      setCar(car);
      void prewarmDrawerStats(userId, car.id);
      return car;
    } catch {
      // The foreground retry below will try again without forcing the driver
      // to toggle availability or recreate the account.
      return null;
    }
  }, [setCar]);

  const deactivateAssignedCar = useCallback(async (userId: string) => {
    const currentCar = useDriverStore.getState().car;
    if (!currentCar || currentCar.userId !== userId || !currentCar.isActive) return;

    const result = await setDriverAvailability({
      carId: currentCar.id,
      isAvailable: false,
      idempotencyKey: `availability:deactivate:${currentCar.id}:${Date.now()}`,
    });
    setCar(result.car);
  }, [setCar]);

  const hydrateDriverData = useCallback(async (session: NonNullable<typeof authUser>) => {
    const isCurrentSession = () => useAuthStore.getState().authUser?.userId === session.userId;
    let account: DriverAccount | null = null;
    let cachedAccount: DriverAccount | null = null;
    const raw = await withTimeout(
      getSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`),
      LOCAL_ACCOUNT_TIMEOUT_MS,
    );

    if (raw) {
      try {
        cachedAccount = JSON.parse(raw) as DriverAccount;
      } catch {
        await removeSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`);
      }
    }

    // A cached APPROVED flag is presentation data only. Wait for the shared
    // Provider record before provisioning a Car or opening DriverShell.
    const remoteResult = await withTimeout(
      fetchFullProviderAccount(session.userId, session.email).then(value => ({ value })),
      REMOTE_ACCOUNT_TIMEOUT_MS,
    );
    if (!isCurrentSession()) return;
    if (remoteResult) {
      if (remoteResult.value) {
        await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`, JSON.stringify(remoteResult.value));
      } else {
        await removeSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`);
      }
    }

    const decision = resolveDriverBootstrapAccount(cachedAccount, {
      completed: Boolean(remoteResult),
      account: remoteResult?.value ?? null,
    });
    account = decision.account;
    setProfileLoadFailed(decision.requiresRemoteRetry);

    if (!isCurrentSession()) return;
    if (account) {
      if (decision.mayProvisionVehicle) {
        await provisionApprovedDriverCar(session.userId, account);
      }
      setDriverAccount(account);
    } else {
      setDriverAccount(null);
    }

    setIsUnlocked(true);

    try {
      const rawLocation = await AsyncStorage.getItem(LAST_LOCATION_KEY);
      if (rawLocation) setLastLocation(JSON.parse(rawLocation));
    } catch {
      // Last known location is a convenience cache only.
    }

    const onboardingDone = await hasCompletedDriverOnboarding(session.userId).catch(() => false);
    setShowOnboarding(!onboardingDone);
  }, [provisionApprovedDriverCar, setDriverAccount, setIsUnlocked, setLastLocation]);

  useEffect(() => {
    syncLanguageWithDevice();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncLanguageWithDevice();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    useOfflineQueueStore.getState().initStore();
    const hydrate = async () => {
      try {
        const session = await withTimeout(restoreCurrentSession(), STARTUP_HYDRATION_TIMEOUT_MS);
        if (!session) {
          setAuthUser(null);
          setIsUnlocked(true);
          return;
        }
        try {
          await validateDriverSession();
        } catch (error) {
          if (!isDriverSessionReplaced(error)) {
            // Keep the Cognito session while the device is temporarily
            // offline or the session service is unavailable.
            setAuthUser(session);
            await withTimeout(hydrateDriverData(session), STARTUP_HYDRATION_TIMEOUT_MS);
            return;
          }
          await closeSession().catch(() => undefined);
          await clearLocalDriverSession().catch(() => undefined);
          setAuthUser(null);
          setIsUnlocked(true);
          return;
        }
        setAuthUser(session);
        await withTimeout(hydrateDriverData(session), STARTUP_HYDRATION_TIMEOUT_MS);
      } catch {
        setAuthUser(null);
        setIsUnlocked(true);
      } finally {
        setIsHydrating(false);
        setIsLoadingProfile(false);
      }
    };

    void hydrate();
  }, [hydrateDriverData, setAuthUser, setIsUnlocked]);

  useEffect(() => {
    if (!authUser?.userId) return;

    let stopped = false;
    const endInvalidSession = async () => {
      if (stopped) return;
      resetChatMessagingQueue();
      await closeSession().catch(() => undefined);
      await clearLocalDriverSession().catch(() => undefined);
      resetOrderState();
      useChatStore.getState().clearAll();
      setDriverAccount(null);
      setCar(null);
      setAuthUser(null);
      setIsUnlocked(true);
    };

    const beat = () => {
      heartbeatDriverSession().catch((error) => {
        // Only a session replaced by a newer device signs this driver out.
        // Network outages and transient backend errors must not do so.
        if (isDriverSessionReplaced(error)) {
          void endInvalidSession();
        }
      });
    };

    beat();
    const interval = setInterval(beat, DRIVER_SESSION_HEARTBEAT_MS);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') beat();
    });

    return () => {
      stopped = true;
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [authUser?.userId, resetOrderState, setAuthUser, setCar, setDriverAccount, setIsUnlocked]);

  useEffect(() => () => {
    // Module-level retries must never survive an authenticated identity change.
    resetChatMessagingQueue();
  }, [authUser?.userId]);

  useEffect(() => {
    if (!authUser?.userId || !driverAccount) return;

    const unsubscribe = subscribeToProviderStatus(authUser.userId, async (newStatus) => {
      if (newStatus === driverAccount.status) return;
      const fullAccount = await fetchFullProviderAccount(authUser.userId, authUser.email);
      if (!fullAccount || useAuthStore.getState().authUser?.userId !== authUser.userId) return;

      if (fullAccount.status === 'APPROVED') {
        await provisionApprovedDriverCar(authUser.userId, fullAccount);
      } else {
        await deactivateAssignedCar(authUser.userId).catch(() => {
          // Provider authorization is already revoked remotely, so hide the
          // local vehicle even if its availability projection needs repair.
          setCar(null);
        });
      }

      setDriverAccount(fullAccount);
      await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`, JSON.stringify(fullAccount));
    });

    return () => unsubscribe();
  }, [authUser?.email, authUser?.userId, deactivateAssignedCar, driverAccount, provisionApprovedDriverCar, setCar, setDriverAccount]);

  useEffect(() => {
    if (!authUser?.userId || driverAccount?.status !== 'APPROVED') return;

    const retryProvisioning = () => {
      if (useAuthStore.getState().authUser?.userId !== authUser.userId) return;
      void provisionApprovedDriverCar(authUser.userId, driverAccount);
    };

    retryProvisioning();
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') retryProvisioning();
    });

    return () => appStateSubscription.remove();
  }, [authUser?.userId, driverAccount, provisionApprovedDriverCar]);

  useEffect(() => {
    if (!authUser?.userId || !driverAccount) return;
    if (driverAccount.status !== 'APPROVED') {
      void setPushDriverService(null);
      void clearProviderFcmToken(authUser.userId);
      return;
    }

    void setPushDriverService(driverAccount.vehicleTier);
    const unsubForeground = registerForegroundMessageHandler();
    const unsubNotificationOpened = registerNotificationOpenedHandler();
    const unsubRefresh = registerTokenRefreshListener((newToken) => {
      if (!authUser?.userId) return;
      if (useAuthStore.getState().authUser?.userId !== authUser.userId) return;
      void updateActiveSessionFcmToken(newToken).then(() => {
        logPushBootstrap('Refreshed FCM token confirmed by session backend', {
          userId: authUser.userId,
        });
      }).catch((error) => {
        warnPushBootstrap('Refreshed FCM token was not confirmed by session backend', {
          userId: authUser.userId,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    });

    void fetchProviderFcmToken(authUser.userId)
      .then((providerToken) => initializePushNotificationsDetailed(providerToken))
      .then(async (result) => {
        logPushBootstrap('Push diagnostics after initialization', {
          userId: authUser.userId,
          success: result.success,
          reason: result.reason,
          diagnostics: result.diagnostics,
        });

        if (!result.token) return;

        if (useAuthStore.getState().authUser?.userId !== authUser.userId) return;
        await updateActiveSessionFcmToken(result.token);
        const providerToken = await fetchProviderFcmToken(authUser.userId);
        const diagnostics = await getPushDiagnostics(providerToken);
        logPushBootstrap('Push diagnostics after Provider token update', {
          userId: authUser.userId,
          diagnostics,
        });
      })
      .catch((error) => {
        warnPushBootstrap('Push initialization chain failed', {
          userId: authUser.userId,
          error: error instanceof Error ? error.message : String(error),
        });
      });

    return () => {
      unsubForeground();
      unsubNotificationOpened();
      unsubRefresh();
    };
  }, [authUser?.userId, driverAccount]);

  useEffect(() => {
    if (!authUser || driverAccount) return;
    setIsLoadingProfile(true);

    const loadProfileAndData = async () => {
      try {
        await hydrateDriverData(authUser);
      } finally {
        setTimeout(() => setIsLoadingProfile(false), 800);
      }
    };

    void loadProfileAndData();
  }, [authUser, driverAccount, hydrateDriverData]);

  const retryProfileLoad = useCallback(async () => {
    if (!authUser) return;
    setIsLoadingProfile(true);
    try {
      await hydrateDriverData(authUser);
    } finally {
      setIsLoadingProfile(false);
    }
  }, [authUser, hydrateDriverData]);

  const handleSignOut = useCallback(() => {
    if (activeOrder) {
      Alert.alert(
        t('home.activeTrip', 'Viaje activo'),
        t('home.cannotSignOutDuringTrip', 'No puedes cerrar sesion mientras tienes un viaje activo.'),
      );
      return;
    }

    setAlertConfig({
      icon: 'logout',
      title: t('driverAlerts.signOutTitle', 'Sign out'),
      message: t('driverAlerts.signOutMessage', 'Are you sure you want to sign out?'),
      confirmText: t('driverAlerts.signOutTitle', 'Sign out'),
      cancelText: t('app.cancel', 'Cancel'),
      isDestructive: true,
      onConfirm: async () => {
        // Remote cleanup is best effort. A backend outage must not trap the
        // driver in the signed-in screen; local credentials are cleared below.
        if (authUser?.userId) await deactivateAssignedCar(authUser.userId).catch(() => undefined);
        resetChatMessagingQueue();
        const carId = useDriverStore.getState().car?.id;
        await releaseDriverSession(carId).catch(() => undefined);
        await closeSession().catch(() => undefined);
        resetOrderState();
        useChatStore.getState().clearAll();
        if (authUser?.userId) {
          await removeSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`);
        }
        await clearLocalDriverSession();
        await revokeFCMToken();
        setCar(null);
        setDriverAccount(null);
        setAuthUser(null);
        setIsUnlocked(true);
      },
      onCancel: () => setAlertConfig(null),
    });
  }, [activeOrder, authUser?.userId, deactivateAssignedCar, resetOrderState, setAuthUser, setCar, setDriverAccount, setIsUnlocked, t]);

  const handleDeleteAccount = useCallback(() => {
    if (activeOrder) {
      Alert.alert(
        t('home.activeTrip', 'Viaje activo'),
        t('home.cannotDeleteAccountDuringTrip', 'No puedes eliminar tu cuenta mientras tienes un viaje activo.'),
      );
      return;
    }

    setAlertConfig({
      icon: 'person-remove',
      title: t('driverAlerts.deleteTitle', 'Delete account'),
      message: t('driverAlerts.deleteMessage', 'Are you sure you want to permanently delete your account? This action cannot be undone and you will lose your history.'),
      confirmText: t('driverAlerts.deleteConfirm', 'Delete account'),
      cancelText: t('app.cancel', 'Cancel'),
      isDestructive: true,
      onConfirm: async () => {
        try {
          if (authUser?.userId) await deactivateAssignedCar(authUser.userId);
          resetChatMessagingQueue();
          const carId = useDriverStore.getState().car?.id;
          await releaseDriverSession(carId);
          await deleteCurrentUserAccount();
          resetOrderState();
          useChatStore.getState().clearAll();
          if (authUser?.userId) await removeSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`);
          await clearLocalDriverSession();
          await revokeFCMToken();
          setCar(null);
          setDriverAccount(null);
          setAuthUser(null);
          setIsUnlocked(true);
        } catch (e: any) {
          Alert.alert(t('app.error', 'Error'), e?.message || t('driverAlerts.deleteError', 'Could not delete the account. Please try again.'));
        }
      },
      onCancel: () => setAlertConfig(null),
    });
  }, [activeOrder, authUser?.userId, deactivateAssignedCar, resetOrderState, setAuthUser, setCar, setDriverAccount, setIsUnlocked, t]);

  const attemptBiometrics = useCallback(async (force = false) => {
    if (!ENABLE_BIOMETRICS_LOCK) {
      setIsUnlocked(true);
      return;
    }

    try {
      const { available } = await rnBiometrics.isSensorAvailable();
      if (!available) {
        setIsUnlocked(true);
        return;
      }
      if (!force) {
        const last = await AsyncStorage.getItem(BIOMETRICS_VERIFIED_KEY);
        if (last && Date.now() - parseInt(last, 10) < 43200000) {
          setIsUnlocked(true);
          return;
        }
      }
      const { success } = await rnBiometrics.simplePrompt({
        promptMessage: t('app.verifyIdentity', 'Confirma tu identidad'),
      });
      if (success) {
        await AsyncStorage.setItem(BIOMETRICS_VERIFIED_KEY, Date.now().toString());
        setIsUnlocked(true);
      } else {
        setIsUnlocked(false);
      }
    } catch {
      setIsUnlocked(false);
    }
  }, [setIsUnlocked, t]);

  const refreshPendingStatus = useCallback(async () => {
    if (!authUser) return;
    try {
      const updated = await fetchFullProviderAccount(authUser.userId, authUser.email);
      if (!updated) return;
      if (updated.status === 'APPROVED') {
        await provisionApprovedDriverCar(authUser.userId, updated);
        setDriverAccount(updated);
        await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`, JSON.stringify(updated));
        setAlertConfig({
          title: t('driverAlerts.approvedTitle', 'Excellent!'),
          message: t('driverAlerts.approvedMessage', 'Your account has been approved. Welcome to GO DELUXE.'),
          confirmText: t('driverAlerts.enter', 'Enter'),
        });
      } else {
        setAlertConfig({
          title: t('driverAlerts.profileReviewTitle', 'Profile under review'),
          message: t('driverAlerts.profileReviewMessage', 'Your documentation is still being validated by our support team. We will notify you soon.'),
          confirmText: t('auth.understood', 'Got it'),
        });
      }
    } catch {
      setAlertConfig({
        title: t('app.error', 'Error'),
        message: t('driverAlerts.statusErrorMessage', 'We could not verify your status right now. Try again later.'),
        confirmText: t('app.accept', 'OK'),
      });
    }
  }, [authUser, provisionApprovedDriverCar, setDriverAccount, t]);

  return {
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
    refreshPendingStatus,
    retryProfileLoad,
    setAlertConfig,
    setShowOnboarding,
    showOnboarding,
  };
}
