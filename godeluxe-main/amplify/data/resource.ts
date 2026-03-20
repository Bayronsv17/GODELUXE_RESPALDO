import { defineData, a } from '@aws-amplify/backend';

/**
 * goDeluxe — Data resource (Gen2)
 *
 * Modelos:
 *  - User: tabla de perfiles. La Lambda postConfirmation escribe con apiKey.
 *  - Car: posición en tiempo real del conductor.
 *  - Order: pedido de viaje del pasajero.
 *
 * Autorización por defecto: userPool (usuarios autenticados).
 * apiKey se mantiene como modo secundario para la Lambda postConfirmation.
 */

const schema = a.schema({
  // ─── Enum de estado del pedido ──
  OrderStatus: a.enum(['PENDING', 'ACCEPTED', 'COMPLETED', 'CANCELLED']),

  // ─── Perfil de usuario ────────────────────────────────────────────────────
  User: a
    .model({
      username: a.string().required(),
      email: a.string().required(),
      createdAt: a.string(),
    })
    .authorization((allow) => [
      allow.publicApiKey(), 
      allow.owner(),        
    ]),

  // ─── Vehículo / conductor ─────────────────────────────────────────────────
  Car: a
    .model({
      driverUsername: a.string().required(),
      latitude: a.float().required(),
      longitude: a.float().required(),
      heading: a.float(),
      isAvailable: a.boolean().required(),
      type: a.string(), // "UberX" | "Comfort" | etc.
    })
    .authorization((allow) => [
      allow.owner(),        
      allow.publicApiKey(), 
    ]),

  // ─── Pedido de viaje ──────────────────────────────────────────────────────
  Order: a
    .model({
      passengerUsername: a.string().required(),
      originLat: a.float().required(),
      originLng: a.float().required(),
      destLat: a.float().required(),
      destLng: a.float().required(),
      status: a.ref('OrderStatus'),
      carId: a.string(), // ID del Car asignado
    })
    .authorization((allow) => [
      allow.owner(), 
      allow.publicApiKey(),
    ]),
});

export type Schema = typeof schema;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
    apiKeyAuthorizationMode: {
      expiresInDays: 30,
    },
  },
});
