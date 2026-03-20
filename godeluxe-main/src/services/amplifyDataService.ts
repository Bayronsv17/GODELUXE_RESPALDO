/**
 * amplifyDataService — Capa de datos Amplify Gen2 para goDeluxe.
 *
 * generateClient<T>() espera un ClientSchema (tipo procesado), NO el ModelSchema crudo.
 * ClientSchema<Schema> mapea cada modelo a { __entityType: 'model', type, ... }
 * que es lo que ModelTypes<T> necesita para derivar client.models.Car/Order.
 */
import { generateClient } from 'aws-amplify/data';
import type { ClientSchema } from '@aws-amplify/data-schema';
import type { Schema } from '../../amplify/data/resource';

// Tipo procesado que generateClient entiende para exponer client.models.Car, etc.
type AppSchema = ClientSchema<Schema>;

// ─── Cliente singleton ────────────────────────────────────────────────────────

const client = generateClient<AppSchema>();

// ─── Tipos públicos ───────────────────────────────────────────────────────────

// Tipos inferidos directamente del cliente — patrón correcto para Gen2
export type Car = NonNullable<
  Awaited<ReturnType<typeof client.models.Car.list>>['data'][number]
>;
export type Order = NonNullable<
  Awaited<ReturnType<typeof client.models.Order.list>>['data'][number]
>;

export type OrderStatus = 'PENDING' | 'ACCEPTED' | 'COMPLETED' | 'CANCELLED';

export interface CreateOrderParams {
  passengerUsername: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  status?: OrderStatus;
  carId?: string;
  type?: string;
}

// ─── Subscription type ───────────────────────────────────────────────────────

type ObserveQuerySubscription = ReturnType<
  ReturnType<typeof client.models.Car.observeQuery>['subscribe']
>;

// ─── Cars ─────────────────────────────────────────────────────────────────────

export const listCars = async (): Promise<Car[]> => {
  const { data: cars, errors } = await client.models.Car.list();
  if (errors?.length) {
    throw new Error(errors.map((e: { message: string }) => e.message).join(', '));
  }
  return cars;
};

/**
 * Suscripción en tiempo real a cambios en la colección de Cars (AppSync observeQuery).
 * Reemplaza el WebSocket manual de realTimeCarService.
 * Llama a `.unsubscribe()` en el cleanup del hook.
 */
export const subscribeToCars = (
  onSnapshot: (cars: Car[]) => void,
): ObserveQuerySubscription => {
  return client.models.Car.observeQuery().subscribe({
    next: ({ items }: { items: Car[] }) => onSnapshot(items),
  });
};

// ─── Orders ───────────────────────────────────────────────────────────────────

export const createOrder = async (params: CreateOrderParams): Promise<Order> => {
  const { data: order, errors } = await client.models.Order.create({
    ...params,
    status: params.status ?? 'PENDING',
  });
  if (errors?.length) {
    throw new Error(errors.map((e: { message: string }) => e.message).join(', '));
  }
  if (!order) {
    throw new Error('createOrder: sin datos en respuesta');
  }
  return order;
};

/**
 * Lista los últimos `limit` viajes del usuario autenticado.
 * La autorización `allow.owner()` del modelo filtra automáticamente por usuario.
 */
export const listRecentOrders = async (limit = 5): Promise<Order[]> => {
  const { data: orders, errors } = await client.models.Order.list({
    limit,
  });
  if (errors?.length) {
    throw new Error(errors.map((e: { message: string }) => e.message).join(', '));
  }
  return orders ?? [];
};
