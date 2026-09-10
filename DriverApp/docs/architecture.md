# Arquitectura de GO DELUXE DriverApp

Este documento fija la separacion que DriverApp comparte conceptualmente con la app de pasajero, sin copiar sus fallbacks ni sus modulos monoliticos.

## Capas

```text
src/App.tsx
  -> gate de sesion, perfil, aprobacion y composicion global
src/app/DriverShell.tsx
  -> navegacion y layout; no ejecuta operaciones remotas
src/screens/**
  -> render, accesibilidad y eventos de UI
src/hooks/**
  -> casos de uso y coordinacion de estado
src/services/**
  -> fronteras REST, AppSync, Cognito, S3 y dispositivo
src/store/**
  -> estado local y caches; no es fuente autoritativa
src/types + src/config
  -> contratos compartidos y configuracion validada
backend/src/**
  -> comandos autoritativos, proyecciones y adaptadores
```

`__tests__/architectureBoundaries.test.ts` impide que pantallas y hooks importen AppSync, GraphQL o Stripe directamente, y exige que las pantallas no importen servicios.

## Viajes

- `useOrderDiscovery` consulta ofertas compatibles cada cinco segundos y reacciona a push.
- `useTripActions` envia `claim`, transiciones, disponibilidad y feedback; nunca encola esos comandos offline.
- `useActiveTrip` valida periodicamente el snapshot canonico.
- `useTripRecovery` restaura un viaje solo cuando `Order`, `Car` y lock son reciprocos.
- `HomeScreen` compone directamente estos hooks enfocados; no existe una fachada monolitica de compatibilidad.

El backend es la unica autoridad para:

```text
PENDING -> ACCEPTED
ACCEPTED -> ARRIVED | CANCELLED
ARRIVED -> IN_PROGRESS | CANCELLED
IN_PROGRESS -> COMPLETED | CANCELLED
```

Claim y transiciones son transacciones DynamoDB condicionadas e idempotentes. `Car.isActive` representa un vehiculo operativo; `Car.orderID` y el runtime interno determinan si aparece como disponible. Un vehiculo asignado conserva `isActive=true` para que Pasajero pueda validar y seguir el viaje, pero se excluye de cercanos.

La primera provision de `Car` tambien pasa por el backend autenticado (`PUT /driver/car`), valida Provider aprobado y crea como maximo un vehiculo por `sub`; el telefono no ejecuta `createCar` directamente.

## Autenticacion

- El APK usa un unico cliente AppSync con `userPool`.
- DriverApp reutiliza el User Pool canonico, pero su pila crea un Identity Pool autenticado y un rol IAM exclusivos del cliente conductor. El rol del pasajero no se modifica.
- El rol movil solo puede leer objetos `public`/`protected` y escribir bajo su propio `protected/{identityId}` o `private/{identityId}`; no puede listar el bucket ni borrar objetos.
- La API REST recibe JWT validado por API Gateway y vuelve a comprobar `issuer`, `aud/client_id` y `sub`.
- Cada comando mutativo tambien presenta `sessionId` y un token de dispositivo rotatorio; una sesion reemplazada no puede seguir aceptando viajes ni escribiendo ubicacion.
- `sub` es la identidad estable; IDs, correos o nombres visibles no sustituyen esa identidad.
- La API key no forma parte de la configuracion runtime movil. Cualquier compatibilidad temporal con API key es backend-only.
- Solo se aceptan nombres canonicos de configuracion; la ausencia de uno hace fallar el arranque de forma explicita.

## Realtime, ubicacion y push

Las transacciones escriben outboxes. El proyector de AppSync publica una mutacion condicionada para activar suscripciones; eventos viejos se reconocen como obsoletos y nunca revierten un estado nuevo. La ubicación y la consulta de cercanos utilizan `Car` en DynamoDB como fuente canónica; no existe una dependencia de Redis.

El dispatcher FCM consume nuevas ordenes canonicas y solo selecciona sesiones internas cuyo Provider esta aprobado, Car esta libre/compatible y runtime esta disponible. `Provider.fcmToken` y campos de sesion legacy no son fuentes operativas.

## Perfil, chat y dinero

CURP, vehiculo y documentos regulatorios pasan por el perfil privado autenticado del backend. El almacenamiento local de borradores usa Keychain; las versiones antiguas en texto plano se purgan. `Provider` queda como proyeccion compartida minima y no como deposito de PII operativa.

Los mensajes salientes y el historial del conductor pasan por endpoints autenticados que verifican pertenencia al viaje; soporte utiliza un canal derivado del `sub`. El conductor sincroniza el historial por REST. Para publicar el registro y activar el realtime de Pasajero, el backend reenvia a AppSync el JWT Cognito ya validado; nunca usa API key para `Message`.

El telefono no captura PaymentIntents, no liquida viajes y no acredita ganancias. Wallet, historial y payouts son lecturas del backend. Una tarjeta solo aparece liquidada con evidencia canonica `CAPTURED`; efectivo requiere una clasificacion explicita y un movimiento idempotente del backend.

## Cambios de infraestructura y datos

- `backend/infra-plan` genera un plan offline de autenticacion AppSync con before/after/rollback y nunca aplica.
- `backend/reconciliation` exporta y propone reconciliacion en modo de solo lectura; no contiene `--apply`.
- Desplegar, cambiar AWS, reconciliar registros, cancelar PaymentIntents, construir APK, usar emulador, hacer commit o push requieren autorizacion explicita independiente.
- `origin/main` y `.main-security` son contrato de lectura; este trabajo vive solo en `Conductor`.
