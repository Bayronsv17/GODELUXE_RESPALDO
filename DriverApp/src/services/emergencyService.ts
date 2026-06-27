import { authClient } from './amplifyConfig';
import { createAdminNotification } from '../graphql/mutations';

interface SOSParams {
  driverUserId: string;
  driverName: string;
  providerId?: string;
  orderId?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export async function sendSOSAlert({
  driverUserId,
  driverName,
  providerId,
  orderId,
  lat,
  lng,
}: SOSParams) {
  try {
    const response = await authClient.graphql({
      query: createAdminNotification,
      variables: {
        input: {
          type: 'SOS_ALERT',
          title: '🚨 ¡SOS ACTIVO! 🚨',
          message: `El conductor ${driverName} ha activado el botón de emergencias.`,
          status: 'PENDING',
          providerId: providerId || driverUserId,
          userId: driverUserId,
          driverUserId,
          orderId: orderId || null,
          driverName,
          lat: lat || null,
          lng: lng || null,
        },
      },
    });
    console.log('[EmergencyService] SOS Alert sent successfully:', response);
    return response.data?.createAdminNotification;
  } catch (error) {
    console.error('[EmergencyService] Failed to send SOS Alert:', error);
    throw error;
  }
}
