import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactNativeBiometrics from 'react-native-biometrics';
import { useTranslation } from 'react-i18next';
import { syncLanguageWithDevice } from '../i18n';
import { normalizeServiceType, TIER_MOCK_DATA } from '../constants/driverConstants';
import { LAST_LOCATION_KEY } from './useDriverLocation';
import { ONBOARDING_DONE_KEY } from '../screens/OnboardingScreen';
import { createDriverCar, listUserCars, updateDriverCar } from '../services/amplifyDataService';
import { closeSession, deleteCurrentUserAccount, restoreCurrentSession } from '../services/authService';
import {
  clearProviderFcmToken,
  fetchFullProviderAccount,
  subscribeToProviderStatus,
  updateProviderFcmToken,
  updateProviderMultiplier,
} from '../services/providerOnboardingService';
import {
  initializePushNotifications,
  registerForegroundMessageHandler,
  registerTokenRefreshListener,
  revokeFCMToken,
} from '../services/pushNotificationService';
import { useAuthStore } from '../store/useAuthStore';
import { useChatStore } from '../store/useChatStore';
import { useDriverStore } from '../store/useDriverStore';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { restoreDailyEarnings, useOrderStore } from '../store/useOrderStore';
import { DriverAccount } from '../types';
import { getSecureData, removeSecureData, saveSecureData } from '../utils/secureStorage';
import { prewarmDrawerStats } from './useDrawerStats';

const rnBiometrics = new ReactNativeBiometrics();
const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';
const BIOMETRICS_VERIFIED_KEY = '@godeluxe_last_biometric_verify';
const STARTUP_HYDRATION_TIMEOUT_MS = 10000;
const ENABLE_BIOMETRICS_LOCK = false;

export interface AppAlertConfig {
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
  const { activeOrder, resetOrderState, setTotalEarnings } = useOrderStore();
  const [alertConfig, setAlertConfig] = useState<AppAlertConfig | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [showOnboarding, setShowOnboarding] = useState(false);

  const hydrateDriverData = useCallback(async (session: NonNullable<typeof authUser>) => {
    let account: DriverAccount | null = null;
    const raw = await withTimeout(
      getSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`),
      STARTUP_HYDRATION_TIMEOUT_MS,
    );

    if (raw) {
      account = JSON.parse(raw) as DriverAccount;
      void fetchFullProviderAccount(session.userId, session.email)
        .then((remote) => {
          if (!remote) return;
          setDriverAccount(remote);
          void saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`, JSON.stringify(remote));
        })
        .catch(() => undefined);
    } else {
      const remoteAccount = await withTimeout(
        fetchFullProviderAccount(session.userId, session.email),
        STARTUP_HYDRATION_TIMEOUT_MS,
      );
      if (remoteAccount) {
        account = remoteAccount;
        await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${session.userId}`, JSON.stringify(account));
      }
    }

    if (account) {
      setDriverAccount(account);
      const cars = await withTimeout(listUserCars(session.userId), STARTUP_HYDRATION_TIMEOUT_MS).catch(() => []);
      const existingCar = cars?.[0];
      if (existingCar) {
        const normalizedCarType = normalizeServiceType(existingCar.type) ?? account.vehicleTier;
        const nextCar = { ...existingCar, type: account.vehicleTier, isActive: false };
        setCar(nextCar);
        if (existingCar.isActive || normalizedCarType !== account.vehicleTier) {
          void updateDriverCar(
            { id: existingCar.id, isActive: false, type: account.vehicleTier },
            { allowOfflineQueue: false },
          ).catch(() => undefined);
        }
        void prewarmDrawerStats(session.userId, existingCar.id);
      } else {
        const newCar = await createDriverCar({
          userId: session.userId,
          type: account.vehicleTier,
          isActive: false,
          latitude: 0,
          longitude: 0,
        }).catch(() => null);
        if (newCar) setCar(newCar);
      }
    }

    setIsUnlocked(true);

    void restoreDailyEarnings(session.userId)
      .then((saved) => {
        if (saved > 0) setTotalEarnings(saved, session.userId);
      })
      .catch(() => undefined);

    try {
      const rawLocation = await AsyncStorage.getItem(LAST_LOCATION_KEY);
      if (rawLocation) setLastLocation(JSON.parse(rawLocation));
    } catch {
      // Last known location is a convenience cache only.
    }

    const onboardingDone = await AsyncStorage.getItem(ONBOARDING_DONE_KEY).catch(() => null);
    if (!onboardingDone) setShowOnboarding(true);
  }, [setCar, setDriverAccount, setIsUnlocked, setLastLocation, setTotalEarnings]);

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
        setAuthUser(session);
        await hydrateDriverData(session);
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
    if (!authUser?.userId || !driverAccount || driverAccount.status === 'APPROVED') return;

    const unsubscribe = subscribeToProviderStatus(authUser.userId, async (newStatus) => {
      if (newStatus === driverAccount.status) return;
      const fullAccount = await fetchFullProviderAccount(authUser.userId, authUser.email);
      if (!fullAccount) return;
      const serviceType = normalizeServiceType(fullAccount.vehicleTier) ?? 'Go Taxi';
      const tierInfo = TIER_MOCK_DATA[serviceType];
      if (tierInfo && fullAccount.earningsMultiplier === 1.0 && tierInfo.multiplier !== 1.0) {
        void updateProviderMultiplier(authUser.userId, tierInfo.multiplier).catch(() => undefined);
        fullAccount.earningsMultiplier = tierInfo.multiplier;
      }
      setDriverAccount(fullAccount);
      await saveSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`, JSON.stringify(fullAccount));
    });

    return () => unsubscribe();
  }, [authUser?.email, authUser?.userId, driverAccount, setDriverAccount]);

  useEffect(() => {
    if (!authUser?.userId || !driverAccount) return;
    if (driverAccount.status !== 'APPROVED') {
      void clearProviderFcmToken(authUser.userId);
      return;
    }

    const unsubForeground = registerForegroundMessageHandler();
    const unsubRefresh = registerTokenRefreshListener((newToken) => {
      if (authUser?.userId) void updateProviderFcmToken(authUser.userId, newToken);
    });

    void initializePushNotifications()
      .then((token) => {
        if (token && authUser?.userId) void updateProviderFcmToken(authUser.userId, token);
      })
      .catch(() => undefined);

    return () => {
      unsubForeground();
      unsubRefresh();
    };
  }, [authUser?.userId, driverAccount?.status]);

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

  const handleSignOut = useCallback(() => {
    if (activeOrder) {
      Alert.alert(
        t('home.activeTrip', 'Viaje activo'),
        t('home.cannotSignOutDuringTrip', 'No puedes cerrar sesion mientras tienes un viaje activo.'),
      );
      return;
    }

    setAlertConfig({
      title: t('driverAlerts.signOutTitle', 'Sign out'),
      message: t('driverAlerts.signOutMessage', 'Are you sure you want to sign out?'),
      confirmText: t('driverAlerts.signOutTitle', 'Sign out'),
      cancelText: t('app.cancel', 'Cancel'),
      isDestructive: true,
      onConfirm: async () => {
        try {
          await closeSession();
        } catch {
          // Closing a stale session should still clear local state.
        }
        resetOrderState();
        useChatStore.getState().clearAll();
        if (authUser?.userId) {
          await clearProviderFcmToken(authUser.userId);
          await removeSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`);
        }
        await revokeFCMToken();
        setDriverAccount(null);
        setAuthUser(null);
        setIsUnlocked(true);
      },
      onCancel: () => setAlertConfig(null),
    });
  }, [activeOrder, authUser?.userId, resetOrderState, setAuthUser, setDriverAccount, setIsUnlocked, t]);

  const handleDeleteAccount = useCallback(() => {
    if (activeOrder) {
      Alert.alert(
        t('home.activeTrip', 'Viaje activo'),
        t('home.cannotDeleteAccountDuringTrip', 'No puedes eliminar tu cuenta mientras tienes un viaje activo.'),
      );
      return;
    }

    setAlertConfig({
      title: t('driverAlerts.deleteTitle', 'Delete account'),
      message: t('driverAlerts.deleteMessage', 'Are you sure you want to permanently delete your account? This action cannot be undone and you will lose your history.'),
      confirmText: t('driverAlerts.deleteConfirm', 'Delete account'),
      cancelText: t('app.cancel', 'Cancel'),
      isDestructive: true,
      onConfirm: async () => {
        try {
          await deleteCurrentUserAccount();
          resetOrderState();
          useChatStore.getState().clearAll();
          if (authUser?.userId) await removeSecureData(`${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`);
          setDriverAccount(null);
          setAuthUser(null);
          setIsUnlocked(true);
        } catch (e: any) {
          Alert.alert(t('app.error', 'Error'), e?.message || t('driverAlerts.deleteError', 'Could not delete the account. Please try again.'));
        }
      },
      onCancel: () => setAlertConfig(null),
    });
  }, [activeOrder, authUser?.userId, resetOrderState, setAuthUser, setDriverAccount, setIsUnlocked, t]);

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
  }, [authUser, setDriverAccount, t]);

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
    refreshPendingStatus,
    setAlertConfig,
    setShowOnboarding,
    showOnboarding,
  };
}
