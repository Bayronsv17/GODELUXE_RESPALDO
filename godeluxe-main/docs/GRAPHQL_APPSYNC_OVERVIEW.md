# Resumen: GraphQL y AppSync en goDeluxe

## Propósito
Este documento explica cómo GraphQL y AWS AppSync soportan la arquitectura de la app `goDeluxe`, qué responsabilidades tienen, dónde están los puntos de integración en el código y cómo probar / depurar rápidamente.

## Qué aporta GraphQL
- Punto único de acceso para datos: queries (lectura), mutations (escritura) y subscriptions (eventos en tiempo real).
- Esquema tipado: `Car`, `Order`, `User` y el enum `OrderStatus` definen el contrato entre frontend y backend.
- Consultas precisas: el cliente pide exactamente los campos que necesita.
- Suscripciones: permiten actualizaciones en tiempo real sin WebSocket manual.

## Qué aporta AppSync (AWS)
- API GraphQL administrada (hosting, escala, WebSocket para subscriptions).
- Resolvers conectados a DynamoDB y Lambda (sin escribir infraestructura low-level).
- Mecanismos de autorización integrados: `userPool`, `apiKey`, `iam` y reglas por tipo (ej. `owner`).
- Monitoreo y logging (CloudWatch), cache y throttling.

## Cómo está integrado en esta repo
- Esquema Gen2: [amplify/data/resource.ts](amplify/data/resource.ts) — define `OrderStatus`, `Car`, `Order`, `User` y reglas de autorización.
- Cliente tipado Gen2: `src/services/amplifyDataService.ts` — `generateClient<ClientSchema<Schema>>()` y funciones `listCars()`, `createOrder()`, `subscribeToCars()`.
- Hook de UI: `src/hooks/useCars.ts` — usa `observeQuery`/subscriptions para mantener la lista de coches en tiempo real.
- UI: `src/screens/HomeScreen/index.jsx` usa `useCars()` y renderiza pines en el mapa; `src/screens/SearchResults` usa `createOrder()`.

## Endpoints y recursos en AWS
- AppSync API endpoint (sandbox): se imprimió tras `npx ampx sandbox` durante el despliegue. Puedes encontrar la API en la consola AppSync.
- Tablas DynamoDB: `Car-<id>-sandbox`, `Order-<id>-sandbox`, `User-<id>-sandbox`.

## Comandos y pruebas rápidas
- Ejecutar consultas desde AppSync Console → **Queries**:

Query: listar coches
```graphql
query {
  listCars {
    items { id driverUsername latitude longitude isAvailable }
  }
}
```

Mutation: crear coche de prueba
```graphql
mutation {
  createCar(input: {
    driverUsername: "test-driver"
    latitude: 21.5
    longitude: -104.9
    isAvailable: true
    type: "UberX"
  }) {
    id
    driverUsername
  }
}
```

Subscription: en AppSync Console puedes suscribirte a `onCreateCar`:
```graphql
subscription {
  onCreateCar {
    id
    driverUsername
    latitude
    longitude
  }
}
```
- Prueba en la app: con la app corriendo en el simulador, ejecuta la `createCar` en AppSync Console — si `useCars()` y las suscripciones están funcionando, verás el pin aparecer en el mapa sin recargar.

## Debugging rápido
- Errores de autorización: revisa el `defaultAuthorizationMode` en `amplify/data/resource.ts` y verifica el modo usado por la app (Cognito userPool vs apiKey).
- Si no ves updates en tiempo real: confirma que la AppSync sandbox está desplegada (`npx ampx sandbox`) y que la app usa el mismo endpoint/credenciales.
- Consultas fallando en la app: abre Metro console y revisa logs; también revisa CloudWatch Logs para AppSync y Lambdas.

## Notas de implementación y buenas prácticas
- Mantén enums a nivel de `schema` (no inline) para que las tipificaciones generadas sean correctas.
- Usa `ClientSchema<Schema>` cuando llames a `generateClient<T>()` para obtener tipados correctos en TypeScript.
- Usa `observeQuery` o subscriptions provistas por Amplify para actualizar UI en tiempo real.
- Evita `npm audit fix --force` en dependencias de Amplify Gen2: puede romper compatibilidad del backend local.

## Dónde seguir trabajando
- Implementar mutaciones desde el "driver" para actualizar `Car` position en tiempo real.
- Añadir flujo de aceptación de `Order` (driver acepta → mutation `updateOrder` con `carId` y `status: ACCEPTED`).
- Añadir pruebas end-to-end que validen la latencia de subscriptions y la consistencia eventual en DynamoDB.

---
Archivo generado automáticamente por el asistente. Si quieres, lo adapto con más diagramas, ejemplos de payloads o comandos `curl`/`aws` para interactuar con la API.