# API de calificación del conductor para Pasajero

Esta integración vive completamente en el backend de `Conductor`. Sólo sirve
el promedio y el total de calificaciones evaluadas del conductor asignado; no crea, modifica ni
guarda reseñas. No se hizo ningún cambio en la app de Pasajero.

## Contrato para el ingeniero de Pasajero

Usar la URL base `DriverApiUrl` del stack, el `orderId` del viaje asignado y el
JWT normal de Cognito de Pasajero.

`GET /passenger/trips/{orderId}/driver-rating`

Encabezado requerido:

```http
Authorization: Bearer <JWT de Pasajero>
```

Respuesta `200` cuando existen reseñas válidas:

```json
{
  "rating": 4.86,
  "ratingCount": 100
}
```

Para un conductor sin reseñas válidas:

```json
{
  "rating": null,
  "ratingCount": 0
}
```

`rating` es el promedio, redondeado a dos decimales. `ratingCount` es el número
de calificaciones válidas usadas para calcular ese promedio; no es el total
de viajes ni la suma de estrellas. Ambos valores salen del mismo cálculo.

El ingeniero puede mostrar, por ejemplo, **4.86 ★ · 100 calificaciones**.
Debe mapear `rating` a `DriverInfo.rating` y consumir `ratingCount` para el
conteo. Con `rating: null` y `ratingCount: 0`, mostrar **Nuevo**.

## Seguridad y fuente

La ruta no es pública. API Gateway valida el issuer y app client de Pasajero,
y el grupo Cognito es opcional: se deja vacío cuando el User Pool no usa grupos. También
comprueba que el pasajero sea dueño de la orden y que la orden siga teniendo un
auto asignado antes de leer el promedio.

El promedio se calcula en el servidor desde los viajes del historial del
conductor que estén `COMPLETED`, conserven el mismo auto asignado en el
historial y tengan `Order.providerRating` entero entre 1 y 5. Así no pierde
calificaciones si un conductor cambia de auto. Sólo se devuelven el promedio
y el total de calificaciones evaluadas: nunca comentarios, identidad del pasajero,
identificador estable del conductor ni datos financieros.

`Order.providerRating` es la fuente de calificaciones existente. Como hoy es
un dato legado escrito por la integración de Pasajero, este cambio lo expone de
forma privada pero no cambia cómo se crea ni corrige esas calificaciones.

## Errores relevantes

| Código | Significado para la app |
| --- | --- |
| `ORDER_NOT_FOUND` | La orden no existe o no pertenece al pasajero autenticado. |
| `DRIVER_NOT_ASSIGNED` | Todavía no hay conductor para el viaje. |
| `AUTH_GROUP_REQUIRED` | Sólo aplica si se configuró explícitamente un grupo requerido. |
| `DRIVER_RATING_UNAVAILABLE` | No fue posible terminar la lectura del historial; reintentar sin mostrar un valor inventado. |

## Requisitos para el change set sandbox

Conservar los parámetros actuales del stack y proporcionar estos tres valores
no secretos:

| Parámetro | Valor esperado |
| --- | --- |
| `PassengerCognitoIssuer` | Issuer HTTPS del User Pool que usa Pasajero. |
| `PassengerAppClientId` | App client ID de Pasajero que emite el JWT. |
| `PassengerGroupName` | Vacío: el User Pool mostrado no tiene grupos. |

Antes de desplegar, confirmar en el sandbox que `DriverTripHistoryTable` cubre
los viajes esperados del conductor. El change set debe añadir solamente
`PassengerDriverRatingFunction`, `PassengerJwtAuthorizer` y el `GET` anterior
con permisos DynamoDB de sólo lectura. No debe añadir `POST`, tablas nuevas,
permisos de escritura, secretos, webhooks, Stripe ni cambios a Pasajero.
