import { client } from './amplifyConfig';
import { APP_CONFIG } from '../config/appConfig';
import { createAdminNotification, createProvider, createUser, updateProvider } from '../graphql/mutations';
import { providersByUserId } from '../graphql/queries';
import { onUpdateProviderByUserId } from '../graphql/subscriptions';
import { AuthSessionUser, DriverAccount, ProviderStatus } from '../types';
import { uploadProviderDocumentsIfNeeded } from './documentUploadService';
import { getDriverDetail } from './goDeluxeApiService';

type ProviderRecord = {
  id: string;
  status: ProviderStatus;
  rejectionReason?: string | null;
};

const isDuplicateCreateError = (error: unknown) => {
  const message = String((error as any)?.message ?? '');
  return message.includes('ConditionalCheckFailedException');
};

const getProviderByUserId = async (userId: string): Promise<ProviderRecord | null> => {
  const response: any = await client.graphql({
    query: providersByUserId,
    variables: { userId },
  });

  const first = response?.data?.providersByUserId?.items?.[0];
  if (!first?.id) return null;

  return {
    id: first.id,
    status: first.status,
    rejectionReason: first.rejectionReason,
  };
};

const ensureUser = async (sessionUser: AuthSessionUser) => {
  try {
    await client.graphql({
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

  const providerInput = {
    email: sessionUser.email,
    username: `${account.firstName} ${account.lastName}`.trim() || sessionUser.username,
    userId: sessionUser.userId,
    status: 'PENDING_APPROVAL',
    statusIndex: 'PENDING_APPROVAL',
    phone: accountWithUploadedDocuments.phone,
    city: accountWithUploadedDocuments.city,
    curp: accountWithUploadedDocuments.curp,
    vehicleModel: accountWithUploadedDocuments.vehicleModel,
    vehiclePlate: accountWithUploadedDocuments.vehiclePlate,
    vehicleTier: accountWithUploadedDocuments.vehicleTier,
    profilePhotoUri: accountWithUploadedDocuments.documents.profilePhotoUri,
    licensePhotoUri: accountWithUploadedDocuments.documents.licensePhotoUri,
    circulationCardPhotoUri: accountWithUploadedDocuments.documents.circulationCardPhotoUri,
    reviewedAt: null,
    rejectionReason: null,
  };

  let providerId = existing?.id;

  if (providerId) {
    await client.graphql({
      query: updateProvider,
      variables: {
        input: {
          id: providerId,
          ...providerInput,
        },
      },
    });
  } else {
    const created: any = await client.graphql({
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

  await client.graphql({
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

  // Sincronizar en segundo plano con la nueva base de datos RDS PostgreSQL
  void syncDriverProfileToRDS(sessionUser, accountWithUploadedDocuments);

  return {
    providerId,
    account: accountWithUploadedDocuments,
  };
};

/**
 * Sincroniza el perfil del conductor con la tabla drivers_profile en RDS.
 * Se llama después del onboarding de Amplify como registro complementario.
 * Fire & forget: si RDS no responde, el onboarding de Amplify ya quedó guardado.
 *
 * La tabla drivers_profile usa driver_id como PK y los datos deben
 * coincidir con lo que la app cliente ve en /drivers/{driverId}.
 */
export async function syncDriverProfileToRDS(
  sessionUser: AuthSessionUser,
  account: DriverAccount,
): Promise<void> {
  try {
    // Verificar si ya existe registro en RDS antes de intentar crear
    const existing = await getDriverDetail(sessionUser.userId);
    if (existing) {
      console.log('[providerOnboarding] Perfil ya registrado en RDS:', sessionUser.userId);
      return;
    }
    console.log('[providerOnboarding] Perfil de conductor listo para RDS. Enviando a POST /drivers');
    const response = await fetch(`${APP_CONFIG.REST_API.MAIN_BASE_URL}/drivers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        driverId: sessionUser.userId,
        fullName: `${account.firstName} ${account.lastName}`.trim(),
        carModel: account.vehicleModel,
        carColor: 'No especificado',
        plates: account.vehiclePlate,
        photoUrl: account.documents.profilePhotoUri || null,
        email: sessionUser.email || '',
        phoneNumber: account.phone || '',
        licenseNumber: account.curp || '',
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.warn('[providerOnboarding] Error al guardar en RDS:', errorText);
    } else {
      console.log('[providerOnboarding] Conductor registrado exitosamente en RDS');
    }
  } catch (error) {
    console.warn('[providerOnboarding] syncDriverProfileToRDS falló (no bloquea onboarding):', error);
  }
}

export const fetchProviderStatus = async (userId: string): Promise<ProviderStatus | null> => {
  const provider = await getProviderByUserId(userId);
  return provider?.status ?? null;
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
