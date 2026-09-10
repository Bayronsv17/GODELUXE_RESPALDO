/**
 * Narrow AppSync adapter for shared passenger/driver read models.
 * Onboarding, trip commands, availability, location, offers, history and
 * money deliberately live behind driverApiService instead.
 */
import { authClient } from './amplifyConfig';
import type { Car, Order } from '../types';

export const describeAppSyncError = (value: unknown, fallback = 'Error de AppSync'): string => {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (value instanceof Error && value.message) return value.message;
  if (Array.isArray(value)) {
    const message = value.map(item => describeAppSyncError(item, '')).filter(Boolean).join(' | ');
    return message || fallback;
  }
  if (typeof value === 'object') {
    const error = value as Record<string, any>;
    const graphQLErrors = error.errors ?? error.data?.errors ?? error.response?.errors ?? error.graphQLErrors;
    if (Array.isArray(graphQLErrors) && graphQLErrors.length) {
      return graphQLErrors
        .map(item => item?.message ?? item?.errorType ?? item?.errorInfo ?? describeAppSyncError(item, 'GraphQL error'))
        .join(' | ');
    }
    if (typeof error.message === 'string' && error.message) return error.message;
    if (typeof error.error?.message === 'string' && error.error.message) return error.error.message;
    if (typeof error.name === 'string' && error.name) return error.name;
  }
  return fallback;
};

const graphQL = async (query: string, variables?: Record<string, unknown>) => {
  try {
    return await authClient.graphql({ query, variables }) as any;
  } catch (error) {
    throw new Error(describeAppSyncError(error, 'No autorizado. Inicia sesion de nuevo.'));
  }
};

const CAR_FIELDS = 'id type latitude longitude heading isActive userId orderID';
const ORDER_FIELDS = 'id type status fareTotal baseFare multiplierApplied distance originAddress destAddress originLatitude originLongitude destLatitude destLongitude passengerUsername preferences userId carId paymentIntentId paymentStatus paymentProvider currency amountCapturedCents providerEarningsAmountCents platformFeeAmountCents createdAt updatedAt scheduledFor';

const LIST_CARS_BY_USER = /* GraphQL */ `
  query ListCarsByUser($userId: ID!, $limit: Int, $nextToken: String) {
    listCars(filter: { userId: { eq: $userId } }, limit: $limit, nextToken: $nextToken) {
      items { ${CAR_FIELDS} }
      nextToken
    }
  }
`;

const GET_CAR = /* GraphQL */ `
  query GetCar($id: ID!) {
    getCar(id: $id) { ${CAR_FIELDS} }
  }
`;

const GET_ORDER = /* GraphQL */ `
  query GetOrder($id: ID!) {
    getOrder(id: $id) { ${ORDER_FIELDS} }
  }
`;

const ON_UPDATE_ORDER = /* GraphQL */ `
  subscription OnUpdateOrder($filter: ModelSubscriptionOrderFilterInput) {
    onUpdateOrder(filter: $filter) {
      ${ORDER_FIELDS}
    }
  }
`;

const normalizeOrder = (value: unknown): Order => {
  const order = value as Partial<Order> | null;
  if (
    !order ||
    typeof order.id !== 'string' ||
    typeof order.type !== 'string' ||
    typeof order.userId !== 'string' ||
    typeof order.originLatitude !== 'number' ||
    typeof order.originLongitude !== 'number' ||
    typeof order.destLatitude !== 'number' ||
    typeof order.destLongitude !== 'number'
  ) {
    throw new Error('INVALID_APPSYNC_ORDER_RESPONSE');
  }
  return order as Order;
};

export const listUserCars = async (userId: string): Promise<Car[]> => {
  if (!userId) return [];
  try {
    const direct = await graphQL(GET_CAR, { id: userId });
    if (direct?.data?.getCar?.userId === userId) return [direct.data.getCar];
  } catch {
    // Historical cars may not use Cognito sub as their model ID.
  }

  const cars = new Map<string, Car>();
  const seenTokens = new Set<string>();
  let nextToken: string | null = null;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const page = await graphQL(LIST_CARS_BY_USER, { userId, limit: 100, nextToken });
    if (Array.isArray(page?.errors) && page.errors.length) {
      throw new Error(describeAppSyncError(page.errors, 'No se pudieron listar los vehiculos del conductor.'));
    }
    for (const car of page?.data?.listCars?.items ?? []) {
      if (car?.id && car.userId === userId) cars.set(car.id, car);
    }
    nextToken = page?.data?.listCars?.nextToken ?? null;
    if (!nextToken) return [...cars.values()];
    if (seenTokens.has(nextToken)) throw new Error('CAR_LOOKUP_CURSOR_REPEATED');
    seenTokens.add(nextToken);
  }
  throw new Error('CAR_LOOKUP_PAGE_LIMIT_EXCEEDED');
};

export const getOrder = async (id: string): Promise<Order | null> => {
  const result = await graphQL(GET_ORDER, { id });
  if (Array.isArray(result?.errors) && result.errors.length) {
    throw new Error(describeAppSyncError(result.errors, 'No se pudo obtener la orden.'));
  }
  return result?.data?.getOrder ? normalizeOrder(result.data.getOrder) : null;
};

export const subscribeToOrderUpdates = (
  orderId: string,
  onNext: (order: Order) => void,
  onError?: (error: unknown) => void,
) => {
  const subscription = (authClient.graphql({
    query: ON_UPDATE_ORDER,
    variables: { filter: { id: { eq: orderId } } },
  }) as any).subscribe({
    next: ({ data }: any) => {
      if (!data?.onUpdateOrder) return;
      try {
        onNext(normalizeOrder(data.onUpdateOrder));
      } catch (error) {
        onError?.(error);
      }
    },
    error: (error: unknown) => onError?.(error),
  });
  return () => subscription.unsubscribe();
};
