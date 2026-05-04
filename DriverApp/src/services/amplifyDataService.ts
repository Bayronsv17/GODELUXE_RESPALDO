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
      originLat originLng destLat destLng
      userId carId createdAt`;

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
  mutation UpdateOrder($input: UpdateOrderInput!) {
    updateOrder(input: $input) {
      id type status originLatitude originLongitude destLatitude destLongitude userId carId createdAt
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
      id type status originLatitude originLongitude destLatitude destLongitude userId carId createdAt
    }
  }
`;

const ON_UPDATE_ORDER = /* GraphQL */ `
  subscription OnUpdateOrder($filter: ModelSubscriptionOrderFilterInput) {
    onUpdateOrder(filter: $filter) {
      id type status originLatitude originLongitude destLatitude destLongitude userId carId createdAt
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
  return res?.data?.carsByUserId?.items ?? [];
};

export const getCarById = async (id: string): Promise<Car | null> => {
  const res: any = await client.graphql({ query: GET_CAR, variables: { id } });
  return res?.data?.getCar ?? null;
};

export const createDriverCar = async (input: Partial<Car> & { userId: string; type: string; isActive: boolean }): Promise<Car> => {
  const res: any = await client.graphql({ query: CREATE_CAR, variables: { input } });
  return res?.data?.createCar;
};

export const updateDriverCar = async (input: Partial<Car> & { id: string }): Promise<Car> => {
  const res: any = await client.graphql({ query: UPDATE_CAR, variables: { input } });
  return res?.data?.updateCar;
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
 * - Calcula fareTotal automáticamente desde la distancia (precio no se guarda en DynamoDB).
 */
const normalizeOrder = (o: any): Order => {
  const originLatitude  = o.originLatitude  ?? o.originLat  ?? 0;
  const originLongitude = o.originLongitude ?? o.originLng  ?? 0;
  const destLatitude    = o.destLatitude    ?? o.destLat    ?? 0;
  const destLongitude   = o.destLongitude   ?? o.destLng    ?? 0;

  // Calcular precio desde coordenadas (igual que Uber/Didi)
  const distKm = haversineDistanceKm(originLatitude, originLongitude, destLatitude, destLongitude);
  const fareTotal = calculateFare(distKm, 1.0);

  return {
    ...o,
    originLatitude,
    originLongitude,
    destLatitude,
    destLongitude,
    fareTotal,
  };
};

export const getOrder = async (id: string): Promise<Order | null> => {
  const res: any = await client.graphql({ query: GET_ORDER, variables: { id } });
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

export const updateOrderData = async (input: Partial<Order> & { id: string }): Promise<Order> => {
  const res: any = await client.graphql({ query: UPDATE_ORDER, variables: { input } });
  return res?.data?.updateOrder;
};

export const fetchNewOrders = async (): Promise<Order[]> => {
  const res: any = await client.graphql({
    query: LIST_PENDING_ORDERS,
    variables: { filter: { status: { eq: 'PENDING' } } },
  });
  return (res?.data?.listOrders?.items ?? []).map(normalizeOrder);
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
  const res: any = await client.graphql({
    query: LIST_COMPLETED_ORDERS_BY_CAR,
    variables: { carId },
  });
  const items: Order[] = (res?.data?.ordersByCarId?.items ?? []).map(normalizeOrder);
  return items.filter((o) => o.status === 'COMPLETED');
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
