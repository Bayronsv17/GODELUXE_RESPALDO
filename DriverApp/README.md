# GO DELUXE DriverApp

Aplicacion React Native del conductor. Esta rama usa a la app de pasajero como contrato de integracion, pero todo cambio se limita a `Conductor`.

## Desarrollo local

Requisitos: Node.js 20 o superior y el entorno nativo de React Native.

```sh
cd DriverApp
npm ci
cp .env.example .env
npm start
```

Completa `.env` con valores del sandbox. Nunca subas ese archivo ni credenciales.

No se construye/instala una APK ni se controla el emulador como parte de las validaciones normales. Esas acciones requieren una solicitud explicita.

## Configuracion y autenticacion

La unica fuente runtime es `.env`, validada por `src/config/env.ts`:

- `DRIVER_API_URL`
- `AMPLIFY_AUTH_USER_POOL_ID`
- `AMPLIFY_AUTH_USER_POOL_CLIENT_ID`
- `AMPLIFY_AUTH_IDENTITY_POOL_ID`
- `AMPLIFY_DATA_URL`
- `AMPLIFY_PROJECT_REGION`
- `AWS_S3_BUCKET` y `AWS_S3_BUCKET_REGION`
- `STRIPE_PUBLISHABLE_KEY` solo mientras exista una funcion cliente que realmente la necesite
- `CHAT_CRYPTO_SALT`

Los aliases antiguos no se aceptan: si falta un nombre canonico, la app falla de forma explicita antes de usar otro backend.

`src/amplifyconfiguration.json`, `src/aws-exports.js` y `amplify_outputs.json` no son fuentes runtime y no deben existir dentro del bundle: pueden contener una API key o apuntar a otro backend. AppSync se configura en `src/config/amplifyRuntimeConfig.ts` con `userPool` como unico modo movil.

No ejecutes `amplify pull`, `amplify push`, despliegues, reconciliaciones, commits o push de Git sin autorizacion expresa.

## Arquitectura

- `src/App.tsx`: gates globales de sesion, perfil y aprobacion.
- `src/app/DriverShell.tsx`: navegacion y layout.
- `src/screens/*`: presentacion; no importan servicios ni infraestructura.
- `src/hooks/*`: orquestacion de casos de uso.
- `src/services/*`: fronteras REST, Cognito, AppSync, S3 y dispositivo.
- `src/store/*`: estado local y cache, nunca autoridad del viaje o dinero.
- `src/types` y `src/config`: contratos compartidos.
- `backend/*`: API autoritativa, outboxes, ubicacion, push, chat, wallet y reconciliacion.

Consulta `docs/architecture.md` para las reglas completas. `__tests__/architectureBoundaries.test.ts` evita que las capas vuelvan a mezclarse.

## Viajes

El telefono no escribe el ciclo de viaje directamente en AppSync. Usa endpoints JWT de `DRIVER_API_URL`:

- `GET /driver/offers`
- `POST /driver/trips/{id}/claim`
- `POST /driver/trips/{id}/transition`
- `GET /driver/trips/active`
- `PUT /driver/availability`
- `PUT /driver/location`
- `POST /driver/trips/{id}/messages`
- `GET /driver/trips/{id}/messages`
- `GET /driver/support/messages`
- `GET /driver/profile` y `PUT /driver/profile`
- `PUT /driver/car`
- `POST /driver/onboarding`
- `POST /driver/emergency/sos`
- `GET /driver/wallet` y `GET /driver/payouts`
- `POST /driver/wallet/connect-session`
- `POST /driver/wallet/onboarding-link`

Todas las mutaciones REST viajan dentro de un sobre ligado a la sesion activa del dispositivo. Claim y transiciones son transacciones condicionadas e idempotentes y nunca se encolan offline. La ubicacion se confirma en `Car`; cercanos se calcula desde esa tabla canónica y AppSync publica el seguimiento. Un vehiculo asignado permanece activo para que Pasajero valide el viaje, pero se excluye de conductores cercanos.

## Dinero

DriverApp no captura PaymentIntents, no liquida viajes y no acredita ganancias. Al completar un viaje solo confirma `COMPLETED`. Captura, webhook, ledger y payout pertenecen al backend. Un pago con tarjeta solo se muestra liquidado con evidencia canonica `CAPTURED`; reembolsos y disputas reconcilian la posicion reconocida antes del siguiente payout; efectivo requiere clasificacion explicita y movimiento idempotente.

CURP, datos del vehiculo y documentos regulatorios se guardan mediante `/driver/profile` en la tabla privada del backend. El modelo compartido `Provider` conserva solamente los campos minimos de identidad, estado y presentacion que necesita el ecosistema.

Stripe Connect usa el componente oficial `ConnectAccountOnboarding`: la UI se
presenta dentro de DriverApp y recibe una `AccountSession` efimera desde el
backend. La clave secreta Stripe nunca entra en la app y el `client_secret` de
la sesion no se persiste. El endpoint de Account Link queda solo como
compatibilidad controlada, no como flujo principal del telefono.

El backend refresca capacidades y requisitos directamente con Stripe, y la
pestaña Depósitos consulta el estado bancario real. Los saldos positivos se
reservan atómicamente y se transfieren por el worker semanal con idempotencia;
un Transfer nunca se presenta como `PAID` hasta que Stripe reporte el payout
bancario. Configuración, despliegue y prueba sandbox:
`docs/stripe-driver-payouts.md`.

## Backend y planes seguros

`backend/template.yaml` define la pila SAM autoritativa del conductor. Incluye API JWT, Identity Pool autenticado exclusivo, rol S3 de minimo privilegio, tablas internas, claim atomico, outboxes AppSync, dispatcher FCM, sesion/heartbeat y reconciliacion de cancelaciones del pasajero. No requiere Redis. Los artefactos de consola se generan con `npm --prefix backend run build:console -- -ArtifactBucket <bucket>` y cualquier despliegue sigue requiriendo autorizacion explicita.

- `backend/infra-plan`: genera `before/after/rollback` offline para la autenticacion de AppSync. No contiene modo apply.
- `backend/reconciliation`: exporta y propone reconciliacion read-only con hashes. No contiene modo apply.
- `backend-lambdas`: implementacion legacy; permanece fuera de la fuente autoritativa hasta comprobar paridad y retirarla por separado.

## Validacion

```sh
npx tsc --noEmit
npm run lint -- --no-fix
npm test -- --runInBand
npm run check:backend
npm run test:backend
npm --prefix backend/reconciliation run verify
npm --prefix backend/infra-plan run verify
```

Estas pruebas son evidencia local. No demuestran que AWS, FCM, Stripe o un APK instalado esten funcionando hasta desplegar y ejecutar una prueba sandbox de extremo a extremo con autorizacion explicita.
