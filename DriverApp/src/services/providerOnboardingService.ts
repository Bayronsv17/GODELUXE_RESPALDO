import { authClient, client } from './amplifyConfig';

// ── Mutación específica para actualizar solo el FCM token (campo ligero) ───────
const UPDATE_PROVIDER_FCM_TOKEN = /* GraphQL */ `
  mutation UpdateProvider($input: UpdateProviderInput!) {
    updateProvider(input: $input) {
      id
      userId
    }
  }
`;
import { createAdminNotification, createProvider, createUser, updateProvider } from '../graphql/mutations';
import { providersByUserId } from '../graphql/queries';
import { onUpdateProviderByUserId } from '../graphql/subscriptions';
import { AuthSessionUser, DriverAccount, ProviderStatus, VehicleTier } from '../types';
import { uploadProviderDocumentsIfNeeded } from './documentUploadService';
import { TIER_MOCK_DATA } from '../constants/driverConstants';

const isDuplicateCreateError = (error: any) => {
  const errors = error?.errors || [];
  return errors.some((e: any) => 
    e.errorType === 'DynamoDB:ConditionalCheckFailedException' || 
    String(e.message).includes('ConditionalCheckFailedException')
  );
};

const getProviderByUserId = async (userId: string): Promise<any | null> => {
  const response: any = await client.graphql({
    query: providersByUserId,
    variables: { userId },
  });

  const first = response?.data?.providersByUserId?.items?.[0];
  if (!first?.id) return null;

  return first;
};


const ensureUser = async (sessionUser: AuthSessionUser) => {
  try {
    await authClient.graphql({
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
  const accountWithUploadedDocuments = await uploadProviderDocumentsIfNeeded(sessionUser, account);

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
    vehicleTier: accountWithUploadedDocuments.vehicleTier,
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

  if (providerId) {
    await authClient.graphql({
      query: updateProvider,
      variables: {
        input: {
          id: providerId,
          ...providerInput,
        },
      },
    });
  } else {
    const created: any = await authClient.graphql({
      query: createProvider,
      variables: {
        input: {
          id: sessionUser.userId,
          ...providerInput,
        },
      },
    });

    providerId = created?.data?.createProvider?.id || sessionUser.userId;
  }

  await authClient.graphql({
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

  return {
    providerId,
    account: accountWithUploadedDocuments,
  };
};

export const updateProviderStatus = async (userId: string, status: string) => {
  const existing = await getProviderByUserId(userId);
  if (!existing?.id) return null;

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
    vehicleTier: (p.vehicleTier || 'LITE') as VehicleTier,
    licenseNumberText: p.licenseNumber || '',
    autoColor: p.autoColor || '',
    earningsMultiplier: p.earningsMultiplier || (TIER_MOCK_DATA[p.vehicleTier as VehicleTier]?.multiplier || 1.0),
    serviceType: 'AUTO',
    createdAt: p.createdAt || new Date().toISOString(),
    status: p.status,
    rejectionReason: p.rejectionReason,
    isBlocked: p.isBlocked ?? false,
    blockedReason: p.blockedReason ?? null,
    blockedAt: p.blockedAt ?? null,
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
  console.log('[Service] Multiplier update skipped to avoid schema error:', multiplier);
  return null;
};

/**
 * Guarda o actualiza el FCM token del dispositivo en el registro del Provider.
 * Llamar al ponerse ONLINE o cuando Firebase rote el token.
 *
 * @param userId  - Cognito userId del conductor
 * @param fcmToken - Token FCM obtenido de @react-native-firebase/messaging
 */
export const updateProviderFcmToken = async (userId: string, fcmToken: string): Promise<void> => {
  try {
    const existing = await getProviderByUserId(userId);
    if (!existing?.id) {
      console.warn('[providerOnboardingService] updateProviderFcmToken: Provider no encontrado para userId:', userId);
      return;
    }

    await authClient.graphql({
      query: UPDATE_PROVIDER_FCM_TOKEN,
      variables: {
        input: {
          id: existing.id,
          fcmToken,
        },
      },
    });

    console.log('[providerOnboardingService] FCM token guardado en DynamoDB para userId:', userId);
  } catch (err) {
    // Non-blocking: el conductor puede operar sin push notifications
    console.warn('[providerOnboardingService] updateProviderFcmToken error:', err);
  }
};

/**
 * Elimina el token FCM persistido en DynamoDB cuando el conductor se desconecta.
 * Así evitamos que el backend siga enviando notificaciones a un conductor
 * que ya no está buscando viajes.
 */
export const clearProviderFcmToken = async (userId: string): Promise<void> => {
  try {
    const existing = await getProviderByUserId(userId);
    if (!existing?.id) {
      console.warn('[providerOnboardingService] clearProviderFcmToken: Provider no encontrado para userId:', userId);
      return;
    }

    await authClient.graphql({
      query: UPDATE_PROVIDER_FCM_TOKEN,
      variables: {
        input: {
          id: existing.id,
          fcmToken: null,
        },
      },
    });

    console.log('[providerOnboardingService] FCM token borrado en DynamoDB para userId:', userId);
  } catch (err) {
    console.warn('[providerOnboardingService] clearProviderFcmToken error:', err);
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
      console.warn('Provider status subscription error', error);
    },
  });

  return () => subscription.unsubscribe();
};
