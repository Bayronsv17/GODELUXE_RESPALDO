import { AppAlert as Alert } from '../store/useAppDialogStore';
import { useCallback } from 'react';
import { sendSOSAlert } from '../services/emergencyService';

interface SOSLocation {
  latitude: number;
  longitude: number;
}

interface UseSOSAlertOptions {
  carId: string | null;
  orderId: string | null;
  location: SOSLocation | null;
}

export const useSOSAlert = ({ carId, orderId, location }: UseSOSAlertOptions) => {
  const triggerSOS = useCallback(async () => {
    if (!carId) return;

    try {
      await sendSOSAlert({
        carId,
        orderId,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
      });
      Alert.alert(
        'Alerta de Emergencia',
        'Se ha enviado tu ubicación y datos de emergencia en tiempo real al equipo de seguridad de GO DELUXE. Te contactaremos de inmediato.',
      );
    } catch {
      Alert.alert(
        'Error de red',
        'No se pudo enviar la alerta digital a soporte, pero por favor continúa con tu llamada telefónica al 911.',
      );
    }
  }, [carId, location?.latitude, location?.longitude, orderId]);

  return { triggerSOS };
};
