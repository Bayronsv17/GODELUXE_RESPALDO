# Guía de Integración Técnica: App Cliente ↔ App Conductor

Esta guía detalla los requisitos técnicos que debe cumplir la aplicación del **Pasajero (Cliente)** para sincronizarse correctamente con la **App del Conductor** y el Backend de GoDeluxe.

---

## 1. Modelo de Datos (Esquema GraphQL)

Para asegurar la compatibilidad, la tabla `Order` debe usar los siguientes nombres de campos. Se han eliminado los campos antiguos (legacy) para mayor limpieza.

### Objeto `Order`
| Campo | Tipo | Requerido | Descripción |
| :--- | :--- | :--- | :--- |
| `id` | ID | Sí | Identificador único del viaje. |
| `type` | String | Sí | Categoría: "Go Lite", "Go Black", "Go Deluxe". |
| `status` | Enum/String | Sí | Valores: `PENDING`, `ACCEPTED`, `ARRIVED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`. |
| `originLatitude` | Float | Sí | Latitud de recogida (Nombre largo obligatorio). |
| `originLongitude`| Float | Sí | Longitud de recogida (Nombre largo obligatorio). |
| `destLatitude` | Float | Sí | Latitud de destino. |
| `destLongitude` | Float | Sí | Longitud de destino. |
| `fareTotal` | Float | Sí | **CRÍTICO**: El costo total del viaje en MXN. |
| `originAddress` | String | No | Nombre de la calle de origen. |
| `destAddress` | String | No | Nombre de la calle de destino. |
| `passengerUsername`| String | Sí | Nombre del pasajero que verá el conductor. |
| `preferences` | [String] | No | Arreglo de opciones (ej: `["ac", "quiet_ride"]`). |
| `userId` | String | Sí | ID de Cognito del pasajero. |
| `carId` | String | No | Se llena automáticamente cuando un conductor acepta. |

---

## 2. Creación del Viaje (Mutación)

El cliente debe crear la orden en estado `PENDING`. **No usar nombres de campos cortos (originLat, etc)**.

```graphql
mutation CreateOrder($input: CreateOrderInput!) {
  createOrder(input: $input) {
    id
    status
  }
}
```

### Ejemplo de Input:
```json
{
  "userId": "UUID-CLIENTE",
  "passengerUsername": "Alex Principal",
  "status": "PENDING",
  "type": "Go Black",
  "originLatitude": 21.503945,
  "originLongitude": -104.894721,
  "destLatitude": 21.485012,
  "destLongitude": -104.850023,
  "fareTotal": 125.50,
  "originAddress": "Av. Insurgentes 1000, Tepic",
  "destAddress": "Plaza Forum Tepic",
  "preferences": ["ac", "quiet_ride"]
}
```

---

## 3. Ciclo de Vida y Suscripciones

### Para el Cliente:
1.  **Crear Orden**: Estado inicial `PENDING`.
2.  **Suscribirse a la Orden**: El cliente debe escuchar cambios en su orden. Cuando el `status` cambie a `ACCEPTED`, debe leer el `carId`.
3.  **Rastrear Conductor**: Una vez tiene el `carId`, debe suscribirse al modelo `Car` para obtener `latitude`, `longitude` y `heading` del conductor en tiempo real.

### Reglas de Negocio en la App del Conductor:
*   **Rechazos**: Si un conductor rechaza el viaje, la app lo bloqueará localmente por **2 minutos** para ese conductor específico. La orden seguirá en `PENDING` en el servidor para que otros conductores puedan verla.
*   **Direcciones**: Si el cliente no envía `originAddress`, el DriverApp hará una geocodificación inversa automática para mostrar la calle, pero se recomienda enviarla desde el inicio para ahorrar costos de API.

---

## 4. Tipos de Vehículo y Tarifas

| Tipo | Etiqueta | Multiplicador sugerido |
| :--- | :--- | :--- |
| Go Lite | `GO LITE` | 1.0x |
| Go Black | `GO BLACK` | 1.4x |
| Go Deluxe| `GO DELUXE`| 2.0x |

---
*Documento generado el 2026-05-07 para la sincronización de la infraestructura GoDeluxe.*
