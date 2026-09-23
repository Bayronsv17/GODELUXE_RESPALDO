import { authClient } from './amplifyConfig';
import { onUpdateProviderByUserId } from '../graphql/subscriptions';
import type { AuthSessionUser, DriverAccount, ProviderStatus } from '../types';
import { hasProviderDocumentsNeedingUpload, uploadProviderDocumentsIfNeeded } from './documentUploadService';
import { normalizeServiceType, SERVICE_TIER_CONFIG } from '../constants/driverConstants';
import { clearDriverSessionFcmToken, updateActiveSessionFcmToken } from './driverSessionService';
import { getCachedFCMToken } from './pushNotificationService';
import { completeDriverOnboarding, getDriverAccountSnapshot, getDriverPrivateProfile } from './driverApiService';

const PROVIDER_FIELDS = `
  id email username status statusIndex userId vehicleModel vehiclePlate
  vehicleTier earningsMultiplier
  reviewedAt rejectionReason createdAt updatedAt
`;

const GET_PROVIDER = /* GraphQL */ `
  query GetProvider($id: ID!) {
    getProvider(id: $id) { ${PROVIDER_FIELDS} }
  }
`;

const LIST_PROVIDERS_BY_USER = /* GraphQL */ `
  query ListProvidersByUser($userId: ID!, $nextToken: String) {
    listProviders(filter: { userId: { eq: $userId } }, limit: 100, nextToken: $nextToken) {
      items { ${PROVIDER_FIELDS} }
      nextToken
    }
  }
`;

const graphQL = async (query: string, variables?: Record<string, unknown>) =>
  authClient.graphql({ query, variables }) as Promise<any>;

const describeLookupError = (error: unknown): unknown => {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, cause: (error as Error & { cause?: unknown }).cause };
  }
  try {
    return JSON.parse(JSON.stringify(error));
  } catch {
    return String(error);
  }
};

const getProviderByUserId = async (userId: string): Promise<any | null> => {
  if (!userId) return null;
  try {
    const direct = await graphQL(GET_PROVIDER, { id: userId });
    if (direct?.data?.getProvider?.userId === userId) return direct.data.getProvider;
  } catch (error) {
    console.warn('[bootstrap][provider-lookup] direct lookup failed', {
      userId,
      error: describeLookupError(error),
    });
    // A historical record may not use Cognito sub as its model ID.
  }

  const matches: any[] = [];
  const seenTokens = new Set<string>();
  let nextToken: string | null = null;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    let listed;
    try {
      listed = await graphQL(LIST_PROVIDERS_BY_USER, { userId, nextToken });
    } catch (error) {
      console.warn('[bootstrap][provider-lookup] list lookup failed', {
        userId,
        pageNumber,
        error: describeLookupError(error),
      });
      throw error;
    }
    matches.push(...(listed?.data?.listProviders?.items ?? []).filter(
      (provider: any) => provider?.userId === userId,
    ));
    nextToken = listed?.data?.listProviders?.nextToken ?? null;
    if (!nextToken) break;
    if (seenTokens.has(nextToken)) throw new Error('PROVIDER_LOOKUP_CURSOR_REPEATED');
    seenTokens.add(nextToken);
    if (pageNumber === 99) throw new Error('PROVIDER_LOOKUP_PAGE_LIMIT_EXCEEDED');
  }
  if (matches.length > 1) throw new Error('DUPLICATE_PROVIDER_IDENTITY');
  return matches[0] ?? null;
};

export const submitProviderOnboarding = async (
  sessionUser: AuthSessionUser,
  account: DriverAccount,
) => {
  const storedAccount = hasProviderDocumentsNeedingUpload(sessionUser, account)
    ? await uploadProviderDocumentsIfNeeded(sessionUser, account)
    : account;
  const result = await completeDriverOnboarding({
    email: sessionUser.email,
    idempotencyKey: `driver-onboarding:${sessionUser.userId}:${storedAccount.createdAt}`,
  });
  if (result.userId !== sessionUser.userId) throw new Error('DRIVER_ONBOARDING_IDENTITY_MISMATCH');
  return { providerId: result.providerId, account: storedAccount };
};

export const fetchProviderStatus = async (userId: string): Promise<ProviderStatus | null> => {
  const provider = await getProviderByUserId(userId);
  return provider?.status ?? null;
};

export const fetchFullProviderAccount = async (
  userId: string,
  _email?: string | null,
): Promise<DriverAccount | null> => {
  const accountSnapshot = await getDriverAccountSnapshot();
  const privateProfile = accountSnapshot.profile;
  const authenticatedProvider = accountSnapshot.provider;
  if (privateProfile && privateProfile.userId !== userId) {
    throw new Error('DRIVER_PROFILE_IDENTITY_MISMATCH');
  }
  if (authenticatedProvider && authenticatedProvider.userId !== userId) {
    throw new Error('DRIVER_PROVIDER_IDENTITY_MISMATCH');
  }
  if (privateProfile && authenticatedProvider) {
    const vehicleTier = normalizeServiceType(privateProfile.vehicleTier) ?? 'Go Taxi';
    return {
      ...privateProfile,
      serviceType: 'AUTO',
      vehicleTier,
      earningsMultiplier: authenticatedProvider.earningsMultiplier
        ?? SERVICE_TIER_CONFIG[vehicleTier].multiplier,
      createdAt: authenticatedProvider.createdAt ?? privateProfile.createdAt,
      status: authenticatedProvider.status,
      rejectionReason: authenticatedProvider.rejectionReason ?? undefined,
    };
  }

  const provider = await getProviderByUserId(userId);
  if (!provider) return null;
  const resolvedPrivateProfile = privateProfile ?? await getDriverPrivateProfile();
  if (resolvedPrivateProfile && resolvedPrivateProfile.userId !== userId) throw new Error('DRIVER_PROFILE_IDENTITY_MISMATCH');
  const vehicleTier = normalizeServiceType(provider.vehicleTier) ?? 'Go Taxi';
  return {
    userId: provider.userId || userId,
    firstName: resolvedPrivateProfile?.firstName ?? provider.username?.split(' ')[0] ?? '',
    lastName: resolvedPrivateProfile?.lastName ?? provider.username?.split(' ').slice(1).join(' ') ?? '',
    phone: resolvedPrivateProfile?.phone ?? provider.phone ?? '',
    city: resolvedPrivateProfile?.city ?? provider.city ?? '',
    curp: resolvedPrivateProfile?.curp ?? provider.curp ?? '',
    vehicleBrand: resolvedPrivateProfile?.vehicleBrand,
    vehicleModel: resolvedPrivateProfile?.vehicleModel ?? provider.vehicleModel ?? '',
    vehicleYear: resolvedPrivateProfile?.vehicleYear,
    vehiclePlate: resolvedPrivateProfile?.vehiclePlate ?? provider.vehiclePlate ?? '',
    vehicleTier: resolvedPrivateProfile?.vehicleTier ?? vehicleTier,
    licenseNumberText: resolvedPrivateProfile?.licenseNumberText,
    autoColor: resolvedPrivateProfile?.autoColor,
    earningsMultiplier: provider.earningsMultiplier ?? SERVICE_TIER_CONFIG[resolvedPrivateProfile?.vehicleTier ?? vehicleTier].multiplier,
    serviceType: 'AUTO',
    createdAt: resolvedPrivateProfile?.createdAt ?? provider.createdAt ?? new Date().toISOString(),
    status: provider.status,
    rejectionReason: provider.rejectionReason ?? undefined,
    documents: {
      profilePhotoUri: resolvedPrivateProfile?.documents.profilePhotoUri ?? provider.profilePhotoUri ?? '',
      licensePhotoUri: resolvedPrivateProfile?.documents.licensePhotoUri ?? provider.licensePhotoUri ?? '',
      inePhotoUri: resolvedPrivateProfile?.documents.inePhotoUri ?? '',
      ineBackPhotoUri: resolvedPrivateProfile?.documents.ineBackPhotoUri ?? '',
      circulationCardPhotoUri: resolvedPrivateProfile?.documents.circulationCardPhotoUri ?? provider.circulationCardPhotoUri ?? '',
    },
  };
};

const logPush = (level: 'info' | 'warn', message: string, meta?: Record<string, unknown>) => {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;
  console[level]('[push][provider]', meta ? { message, ...meta } : message);
};

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export const fetchProviderFcmToken = async (userId: string): Promise<string | null> => {
  if (!userId) return null;
  try {
    return await getCachedFCMToken();
  } catch (error) {
    logPush('warn', 'Could not read cached FCM token', { userId, error: errorMessage(error) });
    return null;
  }
};

export interface ProviderFcmTokenUpdateResult {
  success: boolean;
  providerId?: string;
  confirmedToken?: string | null;
  error?: string;
}

export const updateProviderFcmToken = async (
  userId: string,
  fcmToken: string,
): Promise<ProviderFcmTokenUpdateResult> => {
  try {
    await updateActiveSessionFcmToken(fcmToken);
    logPush('info', 'FCM token updated in the driver session store', {
      userId,
      tokenPreview: `${fcmToken.slice(0, 12)}...`,
    });
    return { success: true, providerId: userId, confirmedToken: fcmToken };
  } catch (error) {
    const message = errorMessage(error);
    logPush('warn', 'FCM token update failed', { userId, error: message });
    return { success: false, providerId: userId, error: message };
  }
};

export const clearProviderFcmToken = async (
  userId: string,
): Promise<ProviderFcmTokenUpdateResult> => {
  try {
    await clearDriverSessionFcmToken();
    return { success: true, providerId: userId, confirmedToken: null };
  } catch (error) {
    return { success: false, providerId: userId, error: errorMessage(error) };
  }
};

export const subscribeToProviderStatus = (
  userId: string,
  onStatusChange: (status: ProviderStatus, rejectionReason?: string | null) => void,
) => {
  const subscription = (authClient.graphql({
    query: onUpdateProviderByUserId,
    variables: { filter: { userId: { eq: userId } } },
  }) as any).subscribe({
    next: ({ data }: any) => {
      const provider = data?.onUpdateProvider;
      if (provider?.status) onStatusChange(provider.status, provider.rejectionReason);
    },
    error: () => undefined,
  });
  return () => subscription.unsubscribe();
};
