import { authClient, client } from './amplifyConfig';

// ── Mutación específica para actualizar solo el FCM token (campo ligero) ───────
const UPDATE_PROVIDER_FCM_TOKEN = /* GraphQL */ `
  mutation UpdateProvider($input: UpdateProviderInput!) {
    updateProvider(input: $input) {
      id
      userId
      fcmToken
    }
  }
`;
import { createAdminNotification, createProvider, createUser, updateProvider } from '../graphql/mutations';
import { providersByUserId } from '../graphql/queries';
import { onUpdateProviderByUserId } from '../graphql/subscriptions';
import { AuthSessionUser, DriverAccount, ProviderStatus } from '../types';
import { hasProviderDocumentsNeedingUpload, uploadProviderDocumentsIfNeeded } from './documentUploadService';
import { normalizeServiceType, SERVICE_TIER_CONFIG } from '../constants/driverConstants';

const isDuplicateCreateError = (error: any) => {
  const errors = error?.errors || [];
  return errors.some((e: any) => 
    e.errorType === 'DynamoDB:ConditionalCheckFailedException' || 
    String(e.message).includes('ConditionalCheckFailedException')
  );
};

const LIST_PROVIDERS_SAFE = /* GraphQL */ `
  query ListProvidersSafe($userId: ID!) {
    listProviders(filter: { userId: { eq: $userId } }) {
      items {
        id email username status statusIndex userId phone city curp
        vehicleModel vehiclePlate vehicleTier profilePhotoUri licensePhotoUri
        circulationCardPhotoUri reviewedAt rejectionReason createdAt updatedAt
      }
    }
  }
`;

const GET_PROVIDER_SAFE = /* GraphQL */ `
  query GetProviderSafe($id: ID!) {
    getProvider(id: $id) {
      id email username status statusIndex userId phone city curp
      vehicleModel vehiclePlate vehicleTier profilePhotoUri licensePhotoUri
      circulationCardPhotoUri reviewedAt rejectionReason createdAt updatedAt
    }
  }
`;

const CREATE_PROVIDER_SAFE = /* GraphQL */ `
  mutation CreateProviderSafe($input: CreateProviderInput!) {
    createProvider(input: $input) {
      id email username status statusIndex userId phone city curp
      vehicleModel vehiclePlate vehicleTier profilePhotoUri licensePhotoUri
      circulationCardPhotoUri createdAt updatedAt
    }
  }
`;

const UPDATE_PROVIDER_SAFE = /* GraphQL */ `
  mutation UpdateProviderSafe($input: UpdateProviderInput!) {
    updateProvider(input: $input) {
      id email username status statusIndex userId phone city curp
      vehicleModel vehiclePlate vehicleTier profilePhotoUri licensePhotoUri
      circulationCardPhotoUri createdAt updatedAt
    }
  }
`;

const getProviderByUserId = async (userId: string): Promise<any | null> => {
  if (!userId) return null;

  // 1. Intentar getProvider directo por ID (usualmente ID === userId)
  try {
    const directRes: any = await client.graphql({
      query: GET_PROVIDER_SAFE,
      variables: { id: userId },
    });
    if (directRes?.data?.getProvider?.id) {
      return directRes.data.getProvider;
    }
  } catch {
    // Continuar al siguiente intento
  }

  // 2. Intentar listProviders con filtro por userId (Gen 2 standard)
  try {
    const listRes: any = await client.graphql({
      query: LIST_PROVIDERS_SAFE,
      variables: { userId },
    });
    const item = listRes?.data?.listProviders?.items?.find((p: any) => p && p.userId === userId);
    if (item?.id) return item;
  } catch {
    // Continuar al siguiente intento
  }

  // 3. Fallback a query legacy si existe el índice secundario
  try {
    const response: any = await client.graphql({
      query: providersByUserId,
      variables: { userId },
    });
    const first = response?.data?.providersByUserId?.items?.[0];
    if (first?.id) return first;
  } catch {
    // Si no existe providersByUserId en el esquema, ignorar
  }

  return null;
};

const logProviderPush = (message: string, meta?: Record<string, unknown>) => {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;
  console.info('[push][provider]', meta ? { message, ...meta } : message);
};

const warnProviderPush = (message: string, meta?: Record<string, unknown>) => {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;
  console.warn('[push][provider]', meta ? { message, ...meta } : message);
};

const serializeError = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
};

export const fetchProviderFcmToken = async (userId: string): Promise<string | null> => {
  try {
    const provider = await getProviderByUserId(userId);
    return provider?.fcmToken ?? null;
  } catch (err) {
    warnProviderPush('Could not fetch Provider FCM token', {
      userId,
      error: serializeError(err),
    });
    return null;
  }
};

const executeGraphQL = async ({ query, variables }: { query: string; variables?: Record<string, any> }) => {
  try {
    return await authClient.graphql({ query, variables });
  } catch (error: any) {
    const errorMsg = error?.message || (Array.isArray(error?.errors) ? error.errors[0]?.message : '') || '';
    if (
      errorMsg.includes('Unauthorized') ||
      errorMsg.includes('Not Authorized') ||
      errorMsg.includes('No current user') ||
      errorMsg.includes('Validation error')
    ) {
      return await client.graphql({ query, variables });
    }
    throw error;
  }
};

const ensureUser = async (sessionUser: AuthSessionUser) => {
  try {
    await executeGraphQL({
      query: createUser,
      variables: {
        input: {
          id: sessionUser.userId,
          username: sessionUser.username || sessionUser.email,
          email: sessionUser.email,
        },
      },
    });
  } catch (error) {
    if (!isDuplicateCreateError(error)) {
      throw error;
    }
  }
};

export const submitProviderOnboarding = async (sessionUser: AuthSessionUser, account: DriverAccount) => {
  const accountWithUploadedDocuments = hasProviderDocumentsNeedingUpload(sessionUser, account)
    ? await uploadProviderDocumentsIfNeeded(sessionUser, account)
    : account;
  const vehicleTier = normalizeServiceType(accountWithUploadedDocuments.vehicleTier) ?? account.vehicleTier;
  const earningsMultiplier = SERVICE_TIER_CONFIG[vehicleTier].multiplier;

  await ensureUser(sessionUser);

  const existing = await getProviderByUserId(sessionUser.userId);
  const newStatus = existing?.status === 'APPROVED' ? 'APPROVED' : 'PENDING_APPROVAL';

  const providerInput = {
    email: sessionUser.email || `${sessionUser.userId}@godeluxe.com`,
    username: `${account.firstName} ${account.lastName}`.trim() || sessionUser.username || 'Driver',
    userId: sessionUser.userId,
    status: newStatus,
    statusIndex: newStatus,
    phone: accountWithUploadedDocuments.phone,
    city: accountWithUploadedDocuments.city,
    curp: accountWithUploadedDocuments.curp,
    vehicleBrand: account.vehicleBrand,
    vehicleModel: account.vehicleModel,
    vehicleYear: account.vehicleYear,
    vehiclePlate: accountWithUploadedDocuments.vehiclePlate,
    vehicleTier,
    earningsMultiplier,
    profilePhotoUri: accountWithUploadedDocuments.documents.profilePhotoUri,
    licensePhotoUri: accountWithUploadedDocuments.documents.licensePhotoUri,
    inePhotoUri: accountWithUploadedDocuments.documents.inePhotoUri,
    circulationCardPhotoUri: accountWithUploadedDocuments.documents.circulationCardPhotoUri,
    licenseNumber: account.licenseNumberText,
    autoColor: account.autoColor,
    reviewedAt: null,
    rejectionReason: null,
  };

  let providerId = existing?.id;

  const safeInput = {
    id: sessionUser.userId,
    email: sessionUser.email || `${sessionUser.userId}@godeluxe.com`,
    username: `${account.firstName} ${account.lastName}`.trim() || sessionUser.username || 'Driver',
    userId: sessionUser.userId,
    status: newStatus,
    statusIndex: newStatus,
    phone: accountWithUploadedDocuments.phone || undefined,
    city: accountWithUploadedDocuments.city || undefined,
    curp: accountWithUploadedDocuments.curp || undefined,
    vehicleModel: account.vehicleModel || undefined,
    vehiclePlate: accountWithUploadedDocuments.vehiclePlate || undefined,
    vehicleTier: vehicleTier || undefined,
    profilePhotoUri: accountWithUploadedDocuments.documents.profilePhotoUri || undefined,
    licensePhotoUri: accountWithUploadedDocuments.documents.licensePhotoUri || undefined,
    circulationCardPhotoUri: accountWithUploadedDocuments.documents.circulationCardPhotoUri || undefined,
  };

  if (providerId) {
    try {
      await executeGraphQL({
        query: updateProvider,
        variables: {
          input: {
            id: providerId,
            ...providerInput,
          },
        },
      });
    } catch {
      await executeGraphQL({
        query: UPDATE_PROVIDER_SAFE,
        variables: {
          input: {
            ...safeInput,
            id: providerId,
          },
        },
      });
    }
  } else {
    try {
      const created: any = await executeGraphQL({
        query: createProvider,
        variables: {
          input: {
            id: sessionUser.userId,
            ...providerInput,
          },
        },
      });
      providerId = created?.data?.createProvider?.id || sessionUser.userId;
    } catch {
      const createdSafe: any = await executeGraphQL({
        query: CREATE_PROVIDER_SAFE,
        variables: {
          input: safeInput,
        },
      });
      providerId = createdSafe?.data?.createProvider?.id || sessionUser.userId;
    }
  }

  try {
    await executeGraphQL({
      query: createAdminNotification,
      variables: {
        input: {
          type: 'PROVIDER_REVIEW_REQUIRED',
          title: 'Nuevo proveedor pendiente',
          message: `${account.firstName} ${account.lastName} envió documentos para revisión.`,
          status: 'PENDING',
          providerId,
          userId: sessionUser.userId,
        },
      },
    });
  } catch (notifErr) {
    // Si la tabla de notificaciones admin no existe en el sandbox, no bloquear el registro
    void notifErr;
  }

  return {
    providerId,
    account: accountWithUploadedDocuments,
  };
};

export const updateProviderStatus = async (userId: string, status: string) => {
  const existing = await getProviderByUserId(userId);

  const res = await authClient.graphql({
    query: updateProvider,
    variables: {
      input: {
        id: existing.id,
        status,
        statusIndex: status,
      },
    },
  });
  return res;
};

export const fetchProviderStatus = async (userId: string): Promise<ProviderStatus | null> => {
  const provider = await getProviderByUserId(userId);
  return provider?.status ?? null;
};

export const fetchFullProviderAccount = async (userId: string, email?: string | null): Promise<DriverAccount | null> => {
  const p = await getProviderByUserId(userId);
  if (!p) return null;
  const vehicleTier = normalizeServiceType(p.vehicleTier) ?? 'Go Taxi';

  return {
    userId: p.userId || userId,
    firstName: p.username?.split(' ')[0] || '',
    lastName: p.username?.split(' ').slice(1).join(' ') || '',
    phone: p.phone || '',
    city: p.city || '',
    curp: p.curp || '',
    vehicleBrand: p.vehicleBrand || '',
    vehicleModel: p.vehicleModel || '',
    vehicleYear: p.vehicleYear || '',
    vehiclePlate: p.vehiclePlate || '',
    vehicleTier,
    licenseNumberText: p.licenseNumber || '',
    autoColor: p.autoColor || '',
    earningsMultiplier: p.earningsMultiplier || SERVICE_TIER_CONFIG[vehicleTier].multiplier,
    serviceType: 'AUTO',
    createdAt: p.createdAt || new Date().toISOString(),
    status: p.status,
    rejectionReason: p.rejectionReason,
    isBlocked: p.isBlocked ?? false,
    blockedReason: p.blockedReason ?? null,
    blockedAt: p.blockedAt ?? null,
    activeSessionId: p.activeSessionId ?? null,
    activeSessionStartedAt: p.activeSessionStartedAt ?? null,
    activeSessionLastSeenAt: p.activeSessionLastSeenAt ?? null,
    activeSessionExpiresAt: p.activeSessionExpiresAt ?? null,
    documents: {
      profilePhotoUri: p.profilePhotoUri || '',
      licensePhotoUri: p.licensePhotoUri || '',
      inePhotoUri: p.inePhotoUri || '',
      circulationCardPhotoUri: p.circulationCardPhotoUri || '',
    }
  } as DriverAccount;
};

export const updateProviderMultiplier = async (userId: string, multiplier: number) => {
  // Desactivado temporalmente para evitar errores de esquema hasta que se haga push
  void 0;
  return null;
};

export interface ProviderFcmTokenUpdateResult {
  success: boolean;
  providerId?: string;
  confirmedToken?: string | null;
  error?: string;
}

/**
 * Guarda o actualiza el FCM token del dispositivo en el registro del Provider.
 * Llamar al ponerse ONLINE o cuando Firebase rote el token.
 *
 * @param userId  - Cognito userId del conductor
 * @param fcmToken - Token FCM obtenido de @react-native-firebase/messaging
 */
export const updateProviderFcmToken = async (userId: string, fcmToken: string): Promise<ProviderFcmTokenUpdateResult> => {
  try {
    const existing = await getProviderByUserId(userId);
    if (!existing?.id) {
      const error = 'PROVIDER_NOT_FOUND';
      warnProviderPush('Cannot update FCM token because Provider was not found', { userId });
      return { success: false, error };
    }

    const response: any = await authClient.graphql({
      query: UPDATE_PROVIDER_FCM_TOKEN,
      variables: {
        input: {
          id: existing.id,
          fcmToken,
        },
      },
    });

    const confirmedToken =
      response?.data?.updateProvider?.fcmToken ??
      (await fetchProviderFcmToken(userId));
    const success = confirmedToken === fcmToken;

    if (success) {
      logProviderPush('Provider FCM token updated and confirmed', {
        userId,
        providerId: existing.id,
        tokenPreview: `${fcmToken.slice(0, 12)}...`,
      });
    } else {
      warnProviderPush('Provider FCM token update could not be confirmed', {
        userId,
        providerId: existing.id,
        hasConfirmedToken: Boolean(confirmedToken),
      });
    }

    return {
      success,
      providerId: existing.id,
      confirmedToken,
      error: success ? undefined : 'FCM_TOKEN_CONFIRMATION_FAILED',
    };
  } catch (err) {
    // Non-blocking: el conductor puede operar sin push notifications
    const error = serializeError(err);
    warnProviderPush('Provider FCM token update failed', { userId, error });
    return { success: false, error };
  }
};

/**
 * Elimina el token FCM persistido en DynamoDB cuando el conductor se desconecta.
 * Así evitamos que el backend siga enviando notificaciones a un conductor
 * que ya no está buscando viajes.
 */
export const clearProviderFcmToken = async (userId: string): Promise<ProviderFcmTokenUpdateResult> => {
  try {
    const existing = await getProviderByUserId(userId);
    if (!existing?.id) {
      const error = 'PROVIDER_NOT_FOUND';
      warnProviderPush('Cannot clear FCM token because Provider was not found', { userId });
      return { success: false, error };
    }

    const response: any = await authClient.graphql({
      query: UPDATE_PROVIDER_FCM_TOKEN,
      variables: {
        input: {
          id: existing.id,
          fcmToken: null,
        },
      },
    });

    const confirmedToken =
      response?.data?.updateProvider?.fcmToken ??
      (await fetchProviderFcmToken(userId));

    logProviderPush('Provider FCM token cleared', { userId, providerId: existing.id });
    return {
      success: confirmedToken == null,
      providerId: existing.id,
      confirmedToken,
      error: confirmedToken == null ? undefined : 'FCM_TOKEN_CLEAR_CONFIRMATION_FAILED',
    };
  } catch (err) {
    const error = serializeError(err);
    warnProviderPush('Provider FCM token clear failed', { userId, error });
    return { success: false, error };
  }
};

export const subscribeToProviderStatus = (
  userId: string,
  onStatusChange: (status: ProviderStatus, rejectionReason?: string | null) => void,
) => {
  const subscription = (client.graphql({
    query: onUpdateProviderByUserId,
    variables: { filter: { userId: { eq: userId } } },
  }) as any).subscribe({
    next: ({ data }: any) => {
      const updated = data?.onUpdateProvider;
      if (!updated?.status) return;
      onStatusChange(updated.status, updated.rejectionReason);
    },
    error: (error: unknown) => {
      void 0;
    },
  });

  return () => subscription.unsubscribe();
};
