/**
 * amplifyDataService.ts
 *
 * Capa de acceso a datos exclusivamente sobre AppSync godeluxe-dev.
 * Usa graphql() de aws-amplify/api con API_KEY como modo de autenticación.
 *
 * Schema godeluxe-dev (campos reales):
 *   Car:   id, type, latitude, longitude, heading, isActive, userId, orderID
 *   Order: id, type, status, originLatitude, originLongitude, destLatitude,
 *          destLongitude, userId, carId, createdAt
 */

import { client } from './amplifyConfig';
import { Car, Order } from '../types';
import { haversineDistanceKm } from '../utils/locationUtils';
import { calculateFare } from '../utils/fareUtils';
import { APP_CONFIG } from '../config/appConfig';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';

interface MutationExecutionOptions {
  allowOfflineQueue?: boolean;
}

const getGraphQLErrorMessage = (result: any, fallback: string) => {
  const errors = result?.errors;
  if (!Array.isArray(errors) || errors.length === 0) {
    return fallback;
  }

  return errors
    .map((error: any) => error?.message || error?.errorType || 'GraphQL error')
    .join(' | ');
};

const requireGraphQLField = <T,>(result: any, fieldName: string, fallbackMessage: string): T => {
  if (Array.isArray(result?.errors) && result.errors.length > 0) {
    throw new Error(getGraphQLErrorMessage(result, fallbackMessage));
  }

  const value = result?.data?.[fieldName];
  if (value == null) {
    throw new Error(fallbackMessage);
  }

  return value as T;
};

// ─── Queries ──────────────────────────────────────────────────────────────────

const LIST_CARS_BY_USER = /* GraphQL */ `
  query CarsByUserId($userId: ID!) {
    carsByUserId(userId: $userId) {
      items {
        id type latitude longitude heading isActive userId orderID
      }
    }
  }
`;

const GET_CAR = /* GraphQL */ `
  query GetCar($id: ID!) {
    getCar(id: $id) {
      id type latitude longitude heading isActive userId orderID
    }
  }
`;

const ORDER_FIELDS = `id type status
      originLatitude originLongitude destLatitude destLongitude
      userId carId createdAt fareTotal distance passengerUsername preferences
      baseFare multiplierApplied quoteAdjustment pricingVersion currency lockedAt
      providerRating providerComment providerReviewedAt originAddress destAddress
      passengerRating passengerComment passengerReviewedAt
      paymentIntentId paymentStatus`;


const GET_ORDER = /* GraphQL */ `
  query GetOrder($id: ID!) {
    getOrder(id: $id) {
      ${ORDER_FIELDS}
    }
  }
`;

const GET_USER = /* GraphQL */ `
  query GetUser($id: ID!) {
    getUser(id: $id) {
      id username email
    }
  }
`;

const LIST_PENDING_ORDERS = /* GraphQL */ `
  query ListPendingOrders($filter: ModelOrderFilterInput) {
    listOrders(filter: $filter) {
      items { ${ORDER_FIELDS} }
    }
  }
`;

const LIST_ORDERS_BY_CAR = /* GraphQL */ `
  query OrdersByCarId($carId: ID!, $limit: Int) {
    ordersByCarId(carId: $carId, limit: $limit) {
      items { ${ORDER_FIELDS} }
    }
  }
`;

const LIST_COMPLETED_ORDERS_BY_CAR = /* GraphQL */ `
  query CompletedOrdersByCarId($carId: ID!) {
    ordersByCarId(carId: $carId) {
      items { ${ORDER_FIELDS} }
    }
  }
`;

// ─── Mutations ────────────────────────────────────────────────────────────────

const CREATE_CAR = /* GraphQL */ `
  mutation CreateCar($input: CreateCarInput!) {
    createCar(input: $input) {
      id type latitude longitude heading isActive userId orderID
    }
  }
`;

const UPDATE_CAR = /* GraphQL */ `
  mutation UpdateCar($input: UpdateCarInput!) {
    updateCar(input: $input) {
      id type latitude longitude heading isActive userId orderID
      user { username }
    }
  }
`;

const UPDATE_ORDER = /* GraphQL */ `
  mutation UpdateOrder($input: UpdateOrderInput!, $condition: ModelOrderConditionInput) {
    updateOrder(input: $input, condition: $condition) {
      ${ORDER_FIELDS}
      car {
        id latitude longitude heading
        user { username }
      }
    }
  }
`;

// ─── Subscriptions ────────────────────────────────────────────────────────────

const ON_CREATE_ORDER = /* GraphQL */ `
  subscription OnCreateOrder {
    onCreateOrder {
      ${ORDER_FIELDS}
    }
  }
`;

const ON_UPDATE_ORDER = /* GraphQL */ `
  subscription OnUpdateOrder($filter: ModelSubscriptionOrderFilterInput) {
    onUpdateOrder(filter: $filter) {
      ${ORDER_FIELDS}
      car {
        id latitude longitude heading
        user { username }
      }
    }
  }
`;

const ON_UPDATE_CAR = /* GraphQL */ `
  subscription OnUpdateCar($filter: ModelSubscriptionCarFilterInput) {
    onUpdateCar(filter: $filter) {
      id type latitude longitude heading isActive userId orderID
      user { username }
    }
  }
`;

// ─── Car operations ───────────────────────────────────────────────────────────

export const listUserCars = async (userId: string): Promise<Car[]> => {
  const res: any = await client.graphql({ query: LIST_CARS_BY_USER, variables: { userId } });
  if (Array.isArray(res?.errors) && res.errors.length > 0) {
    throw new Error(getGraphQLErrorMessage(res, 'No se pudieron listar los vehículos del conductor.'));
  }
  return res?.data?.carsByUserId?.items ?? [];
};

export const getCarById = async (id: string): Promise<Car | null> => {
  const res: any = await client.graphql({ query: GET_CAR, variables: { id } });
  if (Array.isArray(res?.errors) && res.errors.length > 0) {
    throw new Error(getGraphQLErrorMessage(res, 'No se pudo obtener el vehículo.'));
  }
  return res?.data?.getCar ?? null;
};

export const createDriverCar = async (input: Partial<Car> & { userId: string; type: string; isActive: boolean }): Promise<Car> => {
  const res: any = await client.graphql({ query: CREATE_CAR, variables: { input } });
  return requireGraphQLField<Car>(res, 'createCar', 'No se pudo crear el vehículo del conductor.');
};

export const updateDriverCar = async (
  input: Partial<Car> & { id: string },
  options: MutationExecutionOptions = {},
): Promise<Car> => {
  const { isConnected, enqueue } = useOfflineQueueStore.getState();
  const allowOfflineQueue = options.allowOfflineQueue ?? true;

  if (!isConnected) {
    if (!allowOfflineQueue) {
      throw new Error('OFFLINE_QUEUE_BLOCKED_UPDATE_CAR');
    }
    console.log('[amplifyDataService] Dispositivo offline, encolando updateDriverCar:', input);
    void enqueue('UPDATE_CAR', input);
    return {
      ...input,
    } as Car;
  }

  try {
    const res: any = await client.graphql({ query: UPDATE_CAR, variables: { input } });
    return requireGraphQLField<Car>(res, 'updateCar', 'No se pudo actualizar el vehículo del conductor.');
  } catch (error: any) {
    const isNetworkError =
      error.message?.toLowerCase().includes('network') ||
      error.message?.toLowerCase().includes('failed to fetch') ||
      error.name === 'TypeError';

    if (isNetworkError) {
      if (!allowOfflineQueue) {
        throw new Error('OFFLINE_QUEUE_BLOCKED_UPDATE_CAR');
      }
      console.log('[amplifyDataService] Error de red en updateDriverCar, encolando:', input);
      void enqueue('UPDATE_CAR', input);
      return {
        ...input,
      } as Car;
    }
    throw error;
  }
};

/**
 * Actualiza la posición GPS del conductor en DynamoDB vía AppSync.
 * Reemplaza el antiguo reportDriverLocation() REST.
 * Frecuencia recomendada: cada 30 segundos mientras esté activo.
 */
export const updateDriverLocation = async (
  carId: string,
  latitude: number,
  longitude: number,
  heading?: number,
): Promise<void> => {
  try {
    await client.graphql({
      query: UPDATE_CAR,
      variables: { input: { id: carId, latitude, longitude, ...(heading != null ? { heading } : {}) } },
    });
  } catch (err) {
    // Non-blocking — nunca interrumpir el flujo del conductor
    console.warn('[amplifyDataService] updateDriverLocation error:', err);
  }
};

// ─── Order operations ─────────────────────────────────────────────────────────

/**
 * Normaliza una orden del schema godeluxe-dev.
 * - Unifica los campos de coordenadas legacy (originLat/Lng) y nuevos (originLatitude/Longitude).
 * - Usa el fareTotal del servidor si existe. Solo calcula localmente como FALLBACK cuando
 *   el servidor genuinamente no envió precio (null o undefined), nunca para 0.
 */
const normalizeOrder = (o: any): Order => {
  const originLatitude = o.originLatitude ?? 0;
  const originLongitude = o.originLongitude ?? 0;
  const destLatitude = o.destLatitude ?? 0;
  const destLongitude = o.destLongitude ?? 0;
  const originAddress = o.originAddress ?? null;
  const destAddress = o.destAddress ?? null;

  // PRIORIDAD: Respetar CUALQUIER precio numérico del servidor (incluyendo 0).
  // Solo recalculamos localmente si fareTotal es null o undefined.
  if (o.fareTotal != null) {
    return {
      ...o,
      originLatitude,
      originLongitude,
      destLatitude,
      destLongitude,
      originAddress,
      destAddress,
    };
  }

  // FALLBACK: Calcular precio localmente cuando el servidor no envió fareTotal.
  // Determinar multiplicador según el tipo de vehículo (Insensible a mayúsculas)
  const distKm = haversineDistanceKm(originLatitude, originLongitude, destLatitude, destLongitude);
  const vehicleType = (o.type || '').toLowerCase();
  let multiplier = 1.0;
  if (vehicleType.includes('black')) multiplier = 1.8;
  else if (vehicleType.includes('comfort')) multiplier = 1.3;
  else if (vehicleType.includes('xl')) multiplier = 1.5;

  const fareTotal = calculateFare(distKm, multiplier);
  console.warn('[normalizeOrder] fareTotal ausente del servidor, usando cálculo local de emergencia:', fareTotal);

  return {
    ...o,
    originLatitude,
    originLongitude,
    destLatitude,
    destLongitude,
    originAddress,
    destAddress,
    fareTotal,
  };
};

export const getOrder = async (id: string): Promise<Order | null> => {
  const res: any = await client.graphql({ query: GET_ORDER, variables: { id } });
  if (Array.isArray(res?.errors) && res.errors.length > 0) {
    throw new Error(getGraphQLErrorMessage(res, 'No se pudo obtener la orden.'));
  }
  const o = res?.data?.getOrder;
  return o ? normalizeOrder(o) : null;
};

export const getUserById = async (id: string): Promise<{ id: string; username: string; email?: string } | null> => {
  try {
    const res: any = await client.graphql({ query: GET_USER, variables: { id } });
    return res?.data?.getUser ?? null;
  } catch {
    return null;
  }
};

export const updateOrderData = async (
  input: Partial<Order> & { id: string },
  condition?: any,
  options: MutationExecutionOptions = {},
): Promise<Order> => {
  const { isConnected, enqueue } = useOfflineQueueStore.getState();
  const allowOfflineQueue = options.allowOfflineQueue ?? true;

  if (!isConnected) {
    if (!allowOfflineQueue) {
      throw new Error('OFFLINE_QUEUE_BLOCKED_UPDATE_ORDER');
    }
    console.log('[amplifyDataService] Dispositivo offline, encolando updateOrderData:', input);
    void enqueue('UPDATE_ORDER', input, condition);
    return {
      ...input,
    } as Order;
  }

  try {
    const res: any = await client.graphql({ query: UPDATE_ORDER, variables: { input, condition } });
    return requireGraphQLField<Order>(res, 'updateOrder', 'No se pudo actualizar la orden.');
  } catch (error: any) {
    const isNetworkError =
      error.message?.toLowerCase().includes('network') ||
      error.message?.toLowerCase().includes('failed to fetch') ||
      error.name === 'TypeError';

    if (isNetworkError) {
      if (!allowOfflineQueue) {
        throw new Error('OFFLINE_QUEUE_BLOCKED_UPDATE_ORDER');
      }
      console.log('[amplifyDataService] Error de red en updateOrderData, encolando:', input);
      void enqueue('UPDATE_ORDER', input, condition);
      return {
        ...input,
      } as Order;
    }
    throw error;
  }
};

export const fetchNewOrders = async (): Promise<Order[]> => {
  const res: any = await client.graphql({
    query: LIST_PENDING_ORDERS,
    variables: { filter: { status: { eq: 'PENDING' } } },
  });
  const items: Order[] = (res?.data?.listOrders?.items ?? []).map(normalizeOrder);
  // Doble filtro de seguridad: solo permitimos lo que realmente esté PENDING
  return items.filter(o => o.status === 'PENDING');
};

export const fetchUnfulfilledOrders = async (carId: string): Promise<Order[]> => {
  const res: any = await client.graphql({
    query: LIST_ORDERS_BY_CAR,
    variables: { carId, limit: 50 },
  });
  const items: Order[] = (res?.data?.ordersByCarId?.items ?? []).map(normalizeOrder);
  return items.filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED');
};

/**
 * Historial de viajes completados del conductor (reemplaza getDriverTripHistory REST).
 */
export const fetchCompletedOrders = async (carId: string): Promise<Order[]> => {
  console.log('[fetchCompletedOrders] Invocado con carId:', carId);
  try {
    const res: any = await client.graphql({
      query: LIST_COMPLETED_ORDERS_BY_CAR,
      variables: { carId },
    });
    console.log('[fetchCompletedOrders] Resultado GraphQL exitoso para carId:', carId, 'Items:', res?.data?.ordersByCarId?.items?.length ?? 0);
    const items: Order[] = (res?.data?.ordersByCarId?.items ?? []).map(normalizeOrder);
    const completed = items.filter((o) => o.status === 'COMPLETED');
    console.log('[fetchCompletedOrders] Total completados filtrados:', completed.length);
    return completed;
  } catch (error: any) {
    console.error('[fetchCompletedOrders] Error en query GraphQL:', error);
    throw error;
  }
};

/**
 * Obtiene todas las órdenes asignadas a un vehículo (completadas, canceladas, etc.)
 * para calcular métricas reales de analítica en el dashboard de estrategia.
 */
export const fetchAllOrdersByCar = async (carId: string): Promise<Order[]> => {
  const res: any = await client.graphql({
    query: LIST_ORDERS_BY_CAR,
    variables: { carId, limit: 1000 },
  });
  return (res?.data?.ordersByCarId?.items ?? []).map(normalizeOrder);
};

// ─── Subscriptions ────────────────────────────────────────────────────────────

export const subscribeToNewOrders = (onNext: (order: Order) => void, onError?: (err: any) => void) => {
  const sub = (client.graphql({ query: ON_CREATE_ORDER }) as any).subscribe({
    next: ({ data }: any) => {
      const raw = data?.onCreateOrder;
      if (raw) onNext(normalizeOrder(raw));
    },
    error: (err: any) => {
      console.warn('[amplifyDataService] subscribeToNewOrders error:', err);
      if (onError) onError(err);
    },
  });
  return () => sub.unsubscribe();
};

export const subscribeToOrderUpdates = (
  orderId: string,
  onNext: (order: Order) => void,
  onError?: (err: any) => void,
) => {
  const sub = (client.graphql({
    query: ON_UPDATE_ORDER,
    variables: { filter: { id: { eq: orderId } } },
  }) as any).subscribe({
    next: ({ data }: any) => {
      const raw = data?.onUpdateOrder;
      if (raw) onNext(normalizeOrder(raw));
    },
    error: (err: any) => {
      console.warn('[amplifyDataService] subscribeToOrderUpdates error:', err);
      if (onError) onError(err);
    },
  });
  return () => sub.unsubscribe();
};

export const subscribeToAllOrderUpdates = (onNext: (order: Order) => void, onError?: (err: any) => void) => {
  const sub = (client.graphql({ query: ON_UPDATE_ORDER }) as any).subscribe({
    next: ({ data }: any) => {
      const raw = data?.onUpdateOrder;
      if (raw) onNext(normalizeOrder(raw));
    },
    error: (err: any) => {
      console.warn('[amplifyDataService] subscribeToAllOrderUpdates error:', err);
      if (onError) onError(err);
    },
  });
  return () => sub.unsubscribe();
};

export const subscribeToCarUpdates = (
  carId: string,
  onNext: (car: Car) => void,
  onError?: (err: any) => void,
) => {
  const sub = (client.graphql({
    query: ON_UPDATE_CAR,
    variables: { filter: { id: { eq: carId } } },
  }) as any).subscribe({
    next: ({ data }: any) => {
      const car: Car | undefined = data?.onUpdateCar;
      if (car) onNext(car);
    },
    error: (err: any) => {
      console.warn('[amplifyDataService] subscribeToCarUpdates error:', err);
      if (onError) onError(err);
    },
  });
  return () => sub.unsubscribe();
};
