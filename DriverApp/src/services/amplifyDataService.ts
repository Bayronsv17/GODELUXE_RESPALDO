import { client } from './amplifyConfig';
import { Car, Order } from '../types';
import { fetchAuthSession } from 'aws-amplify/auth';

/**
 * SCRUM-143: Re-autenticación automática por token expirado.
 * Si la primera llamada falla con error de autorización (401/Unauthorized),
 * fuerza un refresh del token de Cognito y reintenta una sola vez.
 */
async function withTokenRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    const msg = (err?.message ?? JSON.stringify(err)).toLowerCase();
    const isAuthError =
      msg.includes('unauthorized') ||
      msg.includes('token') ||
      msg.includes('401');

    if (isAuthError) {
      console.warn('[amplifyDataService] Token expirado — refrescando sesión y reintentando...');
      try {
        await fetchAuthSession({ forceRefresh: true });
      } catch (refreshErr) {
        console.error('[amplifyDataService] No se pudo refrescar el token:', refreshErr);
        throw refreshErr;
      }
      // Segundo intento tras el refresh
      return await fn();
    }
    throw err;
  }
}

export const listUserCars = async (userId: string): Promise<Car[]> => {
  const { data, errors }: any = await withTokenRetry(() =>
    client.models.Car.list({ filter: { driverUsername: { eq: userId } } }),
  );
  if (errors) console.warn(errors);
  return data || [];
};

export const createDriverCar = async (input: any): Promise<Car> => {
  const { data, errors }: any = await withTokenRetry(() =>
    client.models.Car.create(input),
  );
  if (errors) console.warn(errors);
  return data;
};

export const updateDriverCar = async (input: any): Promise<Car> => {
  const { data, errors }: any = await withTokenRetry(() =>
    client.models.Car.update(input),
  );
  if (errors) console.warn(errors);
  return data;
};

export const getOrder = async (id: string): Promise<Order | null> => {
  const { data, errors }: any = await withTokenRetry(() =>
    client.models.Order.get({ id }),
  );
  if (errors) console.warn(errors);
  return data;
};

export const updateOrderData = async (input: any): Promise<Order> => {
  const { data, errors }: any = await withTokenRetry(() =>
    client.models.Order.update(input),
  );
  if (errors) console.warn(errors);
  return data;
};

export const fetchNewOrders = async (): Promise<Order[]> => {
  const { data, errors }: any = await withTokenRetry(() =>
    client.models.Order.list({ filter: { status: { eq: 'PENDING' } } }),
  );
  if (errors) console.warn(errors);
  return data || [];
};

export const fetchUnfulfilledOrders = async (carId: string): Promise<Order[]> => {
  const { data, errors }: any = await withTokenRetry(() =>
    client.models.Order.list({
      filter: { carId: { eq: carId }, status: { ne: 'COMPLETED' } },
    }),
  );
  if (errors) console.warn(errors);
  return data || [];
};

export const fetchCarOrders = async (carId: string, limit = 20): Promise<Order[]> => {
  const { data, errors }: any = await withTokenRetry(() =>
    client.models.Order.list({ filter: { carId: { eq: carId } }, limit }),
  );
  if (errors) console.warn(errors);
  return data || [];
};
