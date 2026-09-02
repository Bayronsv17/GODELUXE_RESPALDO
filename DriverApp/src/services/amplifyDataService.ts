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

import { authClient, client } from './amplifyConfig';
import { Car, Order } from '../types';
import { haversineDistanceKm } from '../utils/locationUtils';
import { calculateFare } from '../utils/fareUtils';
import { APP_CONFIG } from '../config/appConfig';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { normalizeServiceType, serviceAliasesFor, SERVICE_TIER_CONFIG } from '../constants/driverConstants';
import { logOrderDiagnostic as orderDiagnostics } from '../utils/secureDiagnostics';
import { createDriverOrderDecline } from '../graphql/mutations';

interface MutationExecutionOptions {
  allowOfflineQueue?: boolean;
}

export const describeAppSyncError = (value: unknown, fallback = 'Error de AppSync'): string => {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (value instanceof Error && value.message) return value.message;
  if (Array.isArray(value)) {
    const message: string = value.map((item: unknown) => describeAppSyncError(item, '')).filter(Boolean).join(' | ');
    return message || fallback;
  }

  if (typeof value === 'object') {
    const err = value as any;
    const graphQLErrors = err.errors || err.data?.errors || err.response?.errors || err.graphQLErrors;
    if (Array.isArray(graphQLErrors) && graphQLErrors.length > 0) {
      return graphQLErrors
        .map((error: any): string => error?.message || error?.errorType || error?.errorInfo || describeAppSyncError(error, 'GraphQL error'))
        .join(' | ');
    }

    if (typeof err.message === 'string' && err.message) return err.message;
    if (typeof err.error?.message === 'string' && err.error.message) return err.error.message;
    if (typeof err.name === 'string' && err.name) return err.name;

    try {
      const json = JSON.stringify(err);
      return json && json !== '{}' ? json.slice(0, 700) : fallback;
    } catch {
      return fallback;
    }
  }

  return fallback;
};

const getGraphQLErrorMessage = (result: any, fallback: string) => {
  const errors = result?.errors;
  if (!Array.isArray(errors) || errors.length === 0) {
    return fallback;
  }

  return describeAppSyncError(errors, fallback);
};

const isAppSyncAuthError = (value: unknown): boolean => {
  const message = describeAppSyncError(value, '').toLowerCase();
  return [
    'unauthorized',
    'not authorized',
    'no current user',
    'valid authorization header not provided',
    'validation error',
  ].some((marker) => message.includes(marker));
};

const authenticatedGraphQL = async ({ query, variables }: { query: string; variables?: Record<string, any> }) => {
  try {
    const res: any = await authClient.graphql({ query, variables });
    if (Array.isArray(res?.errors) && res.errors.length > 0 && isAppSyncAuthError(res.errors)) {
      return await client.graphql({ query, variables });
    }
    return res;
  } catch (error) {
    if (isAppSyncAuthError(error)) {
      try {
        return await client.graphql({ query, variables });
      } catch (clientErr) {
        throw new Error(describeAppSyncError(clientErr, 'Error de AppSync'));
      }
    }
    throw new Error(describeAppSyncError(error, 'No autorizado. Inicia sesion de nuevo.'));
  }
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

const CARS_BY_USER_ID = /* GraphQL */ `
  query CarsByUserId($userId: ID!, $limit: Int, $nextToken: String) {
    carsByUserId(userId: $userId, limit: $limit, nextToken: $nextToken) {
      items {
        id type latitude longitude heading isActive userId orderID
      }
      nextToken
    }
  }
`;

const LIST_CARS_BY_USER = /* GraphQL */ `
  query ListCarsByUser($userId: ID!, $limit: Int, $nextToken: String) {
    listCars(filter: { userId: { eq: $userId } }, limit: $limit, nextToken: $nextToken) {
      items {
        id type latitude longitude heading isActive userId orderID
      }
      nextToken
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

const ORDER_FIELDS = `id type status fareTotal baseFare multiplierApplied distance originAddress destAddress originLatitude originLongitude destLatitude destLongitude passengerUsername preferences userId carId paymentIntentId paymentStatus currency providerEarningsAmountCents platformFeeAmountCents createdAt updatedAt`;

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
  query ListPendingOrders($filter: ModelOrderFilterInput, $limit: Int, $nextToken: String) {
    listOrders(filter: $filter, limit: $limit, nextToken: $nextToken) {
      items { ${ORDER_FIELDS} }
      nextToken
    }
  }
`;

const PENDING_ORDERS_PAGE_LIMIT = 1000;
const COMPLETED_ORDERS_CURSOR_PREFIX = 'completedOrdersCursor:';
const COMPLETED_ORDERS_INTERNAL_PAGE_LIMIT = 50;

const LIST_ORDERS_BY_CAR = /* GraphQL */ `
  query OrdersByCarId($carId: ID!, $limit: Int, $nextToken: String) {
    ordersByCarId(carId: $carId, limit: $limit, nextToken: $nextToken) {
      items { ${ORDER_FIELDS} }
      nextToken
    }
  }
`;

const LIST_COMPLETED_ORDERS_BY_CAR = /* GraphQL */ `
  query CompletedOrdersByCarId($carId: ID!, $fromDate: String, $limit: Int, $nextToken: String) {
    ordersByCarCreatedAt(
      carId: $carId
      createdAt: { ge: $fromDate }
      sortDirection: DESC
      limit: $limit
      nextToken: $nextToken
    ) {
      items { ${ORDER_FIELDS} }
      nextToken
    }
  }
`;

const LIST_COMPLETED_ORDERS_BY_CAR_RANGE = /* GraphQL */ `
  query CompletedOrdersByCarIdRange($carId: ID!, $fromDate: String, $toDate: String, $limit: Int, $nextToken: String) {
    ordersByCarCreatedAt(
      carId: $carId
      createdAt: { between: [$fromDate, $toDate] }
      sortDirection: DESC
      limit: $limit
      nextToken: $nextToken
    ) {
      items { ${ORDER_FIELDS} }
      nextToken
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
    }
  }
`;

const UPDATE_ORDER = /* GraphQL */ `
  mutation UpdateOrder($input: UpdateOrderInput!, $condition: ModelOrderConditionInput) {
    updateOrder(input: $input, condition: $condition) {
      ${ORDER_FIELDS}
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
  if (!userId) return [];

  const variables = { userId, limit: 20, nextToken: null };

  try {
    const byIndex: any = await authenticatedGraphQL({ query: CARS_BY_USER_ID, variables });
    if (Array.isArray(byIndex?.errors) && byIndex.errors.length > 0) {
      throw new Error(getGraphQLErrorMessage(byIndex, 'No se pudieron listar los vehiculos del conductor por indice.'));
    }
    const indexedItems = byIndex?.data?.carsByUserId?.items?.filter(Boolean) ?? [];
    if (indexedItems.length > 0) return indexedItems;
  } catch (err) {
    void 0;
  }

  const byFilter: any = await authenticatedGraphQL({ query: LIST_CARS_BY_USER, variables });
  if (Array.isArray(byFilter?.errors) && byFilter.errors.length > 0) {
    throw new Error(getGraphQLErrorMessage(byFilter, 'No se pudieron listar los vehiculos del conductor.'));
  }
  return byFilter?.data?.listCars?.items?.filter(Boolean) ?? [];
};

export const getCarById = async (id: string): Promise<Car | null> => {
  const res: any = await authenticatedGraphQL({ query: GET_CAR, variables: { id } });
  if (Array.isArray(res?.errors) && res.errors.length > 0) {
    throw new Error(getGraphQLErrorMessage(res, 'No se pudo obtener el vehículo.'));
  }
  return res?.data?.getCar ?? null;
};

export const createDriverCar = async (input: Partial<Car> & { userId: string; type: string; isActive: boolean }): Promise<Car> => {
  const normalizedType = normalizeServiceType(input.type) ?? 'Go Taxi';
  const cleanInput = {
    id: input.id || input.userId,
    userId: input.userId,
    type: normalizedType,
    isActive: Boolean(input.isActive),
    ...(typeof input.latitude === 'number' ? { latitude: input.latitude } : {}),
    ...(typeof input.longitude === 'number' ? { longitude: input.longitude } : {}),
    ...(typeof input.heading === 'number' ? { heading: input.heading } : {}),
  };

  const res: any = await authenticatedGraphQL({ query: CREATE_CAR, variables: { input: cleanInput } });
  return requireGraphQLField<Car>(res, 'createCar', 'No se pudo crear el vehículo del conductor.');
};

export const updateDriverCar = async (
  input: Partial<Car> & { id: string },
  options: MutationExecutionOptions = {},
): Promise<Car> => {
  if (
    Object.prototype.hasOwnProperty.call(input, 'userId') ||
    Object.prototype.hasOwnProperty.call(input, 'orderID')
  ) {
    throw new Error('DIRECT_CAR_ASSIGNMENT_UPDATE_BLOCKED');
  }

  const { isConnected, enqueue } = useOfflineQueueStore.getState();
  const allowOfflineQueue = options.allowOfflineQueue ?? true;

  if (!isConnected) {
    if (!allowOfflineQueue) {
      throw new Error('OFFLINE_QUEUE_BLOCKED_UPDATE_CAR');
    }
    void 0;
    void enqueue('UPDATE_CAR', input);
    return {
      ...input,
    } as Car;
  }

  try {
    const res: any = await authenticatedGraphQL({ query: UPDATE_CAR, variables: { input } });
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
      void 0;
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
    await authenticatedGraphQL({
      query: UPDATE_CAR,
      variables: { input: { id: carId, latitude, longitude, ...(heading != null ? { heading } : {}) } },
    });
  } catch (err) {
    // Non-blocking — nunca interrumpir el flujo del conductor
    void 0;
  }
};

// ─── Order operations ─────────────────────────────────────────────────────────

/**
 * Normaliza una orden del schema godeluxe-dev.
 * - Unifica los campos de coordenadas legacy (originLat/Lng) y nuevos (originLatitude/Longitude).
 * - Usa el fareTotal del servidor si existe. Solo calcula localmente como FALLBACK cuando
 *   el servidor genuinamente no envió precio (null o undefined), nunca para 0.
 */
export interface DriverOrderDeclineRecord {
  id: string;
  orderId: string;
  driverUserId: string;
  declinedAt: string;
  ttl: number;
}

export const recordDriverOrderDecline = async (
  orderId: string,
  driverUserId: string,
  declinedAtMs = Date.now(),
): Promise<DriverOrderDeclineRecord> => {
  const declinedAt = new Date(declinedAtMs).toISOString();
  const input: DriverOrderDeclineRecord = {
    id: `${driverUserId}:${orderId}:${declinedAtMs}`,
    orderId,
    driverUserId,
    declinedAt,
    ttl: Math.floor(declinedAtMs / 1000) + 24 * 60 * 60,
  };
  const response: any = await authenticatedGraphQL({
    query: createDriverOrderDecline,
    variables: { input },
  });
  return requireGraphQLField<DriverOrderDeclineRecord>(
    response,
    'createDriverOrderDecline',
    'No se pudo programar la reoferta del viaje.',
  );
};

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
  const serviceType = normalizeServiceType(o.type);
  const multiplier = serviceType ? SERVICE_TIER_CONFIG[serviceType].multiplier : 1.0;

  const fareTotal = calculateFare(distKm, multiplier);
  void 0;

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
  if (
    Object.prototype.hasOwnProperty.call(input, 'status') ||
    Object.prototype.hasOwnProperty.call(input, 'carId') ||
    Object.prototype.hasOwnProperty.call(input, 'userId')
  ) {
    throw new Error('DIRECT_TRIP_LIFECYCLE_UPDATE_BLOCKED');
  }

  const { isConnected, enqueue } = useOfflineQueueStore.getState();
  const allowOfflineQueue = options.allowOfflineQueue ?? true;

  if (!isConnected) {
    if (!allowOfflineQueue) {
      throw new Error('OFFLINE_QUEUE_BLOCKED_UPDATE_ORDER');
    }
    void 0;
    void enqueue('UPDATE_ORDER', input, condition);
    return {
      ...input,
    } as Order;
  }

  try {
    const res: any = await authenticatedGraphQL({ query: UPDATE_ORDER, variables: { input, condition } });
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
      void 0;
      void enqueue('UPDATE_ORDER', input, condition);
      return {
        ...input,
      } as Order;
    }
    throw error;
  }
};

export const fetchNewOrders = async (driverServiceType?: string | null): Promise<Order[]> => {
  const orders: Order[] = [];
  let nextToken: string | null | undefined;
  let pageCount = 0;
  const serviceAliases = serviceAliasesFor(driverServiceType);
  const filter =
    serviceAliases.length > 0
      ? {
          and: [
            { status: { eq: 'PENDING' } },
            { or: serviceAliases.map((alias) => ({ type: { eq: alias } })) },
          ],
        }
      : { status: { eq: 'PENDING' } };

  do {
    const res: any = await client.graphql({
      query: LIST_PENDING_ORDERS,
      variables: {
        filter,
        limit: PENDING_ORDERS_PAGE_LIMIT,
        nextToken,
      },
    });

    const connection = res?.data?.listOrders;
    const pageItems = (connection?.items ?? []).map(normalizeOrder);
    pageCount += 1;
    orderDiagnostics('appsync_pending_orders_page', {
      page: pageCount,
      page_total: pageItems.length,
      has_next_page: Boolean(connection?.nextToken),
      service_filter: normalizeServiceType(driverServiceType) ?? null,
    });
    orders.push(...pageItems);
    nextToken = connection?.nextToken;
  } while (nextToken);
  // Doble filtro de seguridad: solo permitimos lo que realmente esté PENDING
  const available = orders.filter(o => o.status === 'PENDING' && !o.carId);
  orderDiagnostics('appsync_pending_orders_result', {
    pages: pageCount,
    pending_total: orders.length,
    available_total: available.length,
    taken_or_assigned_total: orders.length - available.length,
    service_filter: normalizeServiceType(driverServiceType) ?? null,
  });
  return available;
};

export const fetchUnfulfilledOrders = async (carId: string): Promise<Order[]> => {
  const items = await fetchOrdersByCarPages(carId, LIST_ORDERS_BY_CAR, 200);
  return items.filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED');
};

const fetchOrdersByCarPages = async (carId: string, query: string, pageLimit = 1000): Promise<Order[]> => {
  const orders: Order[] = [];
  let nextToken: string | null | undefined;

  do {
    const res: any = await client.graphql({
      query,
      variables: { carId, limit: pageLimit, nextToken },
    });
    const connection = res?.data?.ordersByCarId;
    orders.push(...((connection?.items ?? []).map(normalizeOrder)));
    nextToken = connection?.nextToken;
  } while (nextToken);

  return orders.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
};

export interface CompletedOrdersPage {
  items: Order[];
  nextToken: string | null;
  hasMore: boolean;
}

interface CompletedOrdersPageCursor {
  appSyncNextToken: string | null;
  bufferedItems: Order[];
}

const encodeCompletedOrdersCursor = (cursor: CompletedOrdersPageCursor): string =>
  `${COMPLETED_ORDERS_CURSOR_PREFIX}${encodeURIComponent(JSON.stringify(cursor))}`;

const decodeCompletedOrdersCursor = (token?: string | null): CompletedOrdersPageCursor => {
  if (!token) {
    return { appSyncNextToken: null, bufferedItems: [] };
  }

  if (!token.startsWith(COMPLETED_ORDERS_CURSOR_PREFIX)) {
    return { appSyncNextToken: token, bufferedItems: [] };
  }

  try {
    const parsed = JSON.parse(decodeURIComponent(token.slice(COMPLETED_ORDERS_CURSOR_PREFIX.length)));
    return {
      appSyncNextToken: parsed?.appSyncNextToken ?? null,
      bufferedItems: Array.isArray(parsed?.bufferedItems) ? parsed.bufferedItems : [],
    };
  } catch {
    return { appSyncNextToken: null, bufferedItems: [] };
  }
};

const isCompletedOrderInRange = (order: Order, fromDate: string, toDate?: string | null): boolean => {
  if (order.status !== 'COMPLETED') return false;
  if (!order.createdAt) return true;

  const createdAt = Date.parse(order.createdAt);
  if (!Number.isFinite(createdAt)) return false;
  if (createdAt < Date.parse(fromDate)) return false;
  return toDate ? createdAt <= Date.parse(toDate) : true;
};

export const fetchCompletedOrdersPage = async ({
  carId,
  limit = 20,
  nextToken,
  fromDate,
  toDate,
}: {
  carId: string;
  limit?: number;
  nextToken?: string | null;
  fromDate: string;
  toDate?: string | null;
}): Promise<CompletedOrdersPage> => {
  const visibleLimit = Math.max(1, limit);
  const cursor = decodeCompletedOrdersCursor(nextToken);
  const collected: Order[] = cursor.bufferedItems
    .map(normalizeOrder)
    .filter((order) => isCompletedOrderInRange(order, fromDate, toDate));
  let appSyncNextToken = cursor.appSyncNextToken;
  let shouldFetch = !nextToken;

  while (collected.length <= visibleLimit && (shouldFetch || appSyncNextToken)) {
    shouldFetch = false;

    const res: any = await client.graphql({
      query: toDate ? LIST_COMPLETED_ORDERS_BY_CAR_RANGE : LIST_COMPLETED_ORDERS_BY_CAR,
      variables: {
        carId,
        fromDate,
        ...(toDate ? { toDate } : {}),
        limit: Math.max(COMPLETED_ORDERS_INTERNAL_PAGE_LIMIT, visibleLimit + 1),
        nextToken: appSyncNextToken ?? null,
      },
    });

    const connection = res?.data?.ordersByCarCreatedAt;
    const pageItems: Order[] = (connection?.items ?? []).map(normalizeOrder);
    collected.push(...pageItems.filter((order) => isCompletedOrderInRange(order, fromDate, toDate)));
    appSyncNextToken = connection?.nextToken ?? null;
  }

  const visibleItems = collected.slice(0, visibleLimit);
  const bufferedItems = collected.slice(visibleLimit);
  const hasMore = visibleItems.length === visibleLimit && bufferedItems.length > 0;

  return {
    items: visibleItems,
    nextToken: hasMore ? encodeCompletedOrdersCursor({ appSyncNextToken, bufferedItems }) : null,
    hasMore,
  };
};

/**
 * Historial de viajes completados del conductor (reemplaza getDriverTripHistory REST).
 */
export const fetchCompletedOrders = async (carId: string): Promise<Order[]> => {
  void 0;
  try {
    const items = await fetchOrdersByCarPages(carId, LIST_ORDERS_BY_CAR);
    void 0;
    const completed = items.filter((o) => o.status === 'COMPLETED');
    void 0;
    return completed;
  } catch (error: any) {
    void 0;
    throw error;
  }
};

/**
 * Obtiene todas las órdenes asignadas a un vehículo (completadas, canceladas, etc.)
 * para calcular métricas reales de analítica en el dashboard de estrategia.
 */
export const fetchAllOrdersByCar = async (carId: string): Promise<Order[]> => {
  return fetchOrdersByCarPages(carId, LIST_ORDERS_BY_CAR);
};

// ─── Subscriptions ────────────────────────────────────────────────────────────

export const subscribeToNewOrders = (onNext: (order: Order) => void, onError?: (err: any) => void) => {
  orderDiagnostics('subscription_new_orders_start');
  const sub = (client.graphql({ query: ON_CREATE_ORDER }) as any).subscribe({
    next: ({ data }: any) => {
      const raw = data?.onCreateOrder;
      if (raw) {
        const order = normalizeOrder(raw);
        orderDiagnostics('subscription_order_received', {
          orderId: order.id,
          status: order.status,
          carId: order.carId ?? null,
          type: order.type,
        });
        onNext(order);
      }
    },
    error: (err: any) => {
      orderDiagnostics('subscription_new_orders_error', {
        message: describeAppSyncError(err, 'Subscription error'),
      });
      if (onError) onError(err);
    },
  });
  return () => {
    orderDiagnostics('subscription_new_orders_stop');
    sub.unsubscribe();
  };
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
      void 0;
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
      void 0;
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
      void 0;
      if (onError) onError(err);
    },
  });
  return () => sub.unsubscribe();
};
