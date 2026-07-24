## Driver App (React Native CLI)

Estructura base para la app del conductor. Incluye autenticación Amplify, mapa, tracking de ubicación y cola de órdenes.

### 1) Instalación local

Requisitos: Node.js 20 o superior, el entorno nativo de React Native y acceso
al backend de desarrollo.

```sh
cd DriverApp
npm ci
cp .env.example .env
npm start
```

Completa `.env` con valores locales válidos antes de ejecutar Android o iOS.
El archivo contiene configuración sensible y nunca debe subirse.

```sh
npm run android
# o
npm run ios
```

En iOS, ejecuta `bundle install` y `bundle exec pod install` dentro de `ios/`
después de cambiar dependencias nativas.

### 2) Conectar con Amplify

1. Colócate en `DriverApp` y ejecuta:

```sh
amplify pull --appId <APP_ID> --envName <ENV> --providers awscloudformation --pullBackend --yes --disable-iam-auth
```

La app consume `src/amplifyconfiguration.json` y debe usar Cognito User Pools,
no API Key. Los archivos `src/amplifyconfiguration.json`, `src/aws-exports.js`,
`amplify_outputs.json`, `amplify/#current-cloud-backend` y `.config/local-*`
son generados o locales y no se versionan. El código fuente de infraestructura
que sí se mantiene en Git está en `amplify/backend`.

### 3) Claves de Google Maps

- Android: coloca la clave en `android/app/src/main/res/values/strings.xml` (`google_maps_api_key`).
- iOS: añade la clave en AppDelegate/GoogleMaps si usas provider Google o deja vacío para Apple Maps por defecto.

### 4) Flujo por partes implementado

1. **Sesión Amplify (Auth/Cognito)**
  - Login, registro y recuperación de contraseña en `src/screens/AuthSessionScreen.tsx`.
  - Manejo de sesión en `src/App.tsx` usando `src/services/authService.ts`.
2. **Registro de conductor/proveedor**
  - El conductor completa onboarding y se envía a GraphQL con estado `PENDING_APPROVAL`.
  - Se persisten documentos y metadata en `Provider`.
3. **Notificación administrativa**
  - Al enviar onboarding se crea `AdminNotification` para revisión en panel admin.
4. **Respuesta al proveedor**
  - La app se suscribe a cambios de `Provider.status` y notifica `APPROVED/REJECTED`.
  - Sólo muestra `HomeScreen` cuando el estado está `APPROVED`.

### 5) Esquema GraphQL (documentado)

```graphql
input AMPLIFY { globalAuthRule: AuthRule = { allow: private, provider: userPools } }

type User @model @auth(rules: [{allow: private, provider: userPools}]) {
  id: ID!
  username: String!
  email: String
}

type Provider @model @auth(rules: [{allow: private, provider: userPools}]) {
  id: ID!
  email: AWSEmail!
  username: String!
  status: String!
  phone: String
  city: String
  curp: String
  vehicleModel: String
  vehiclePlate: String
  vehicleTier: String
  profilePhotoUri: String
  licensePhotoUri: String
  circulationCardPhotoUri: String
  reviewedAt: AWSDateTime
  rejectionReason: String
  userId: ID!
}

type AdminNotification @model @auth(rules: [{allow: private, provider: userPools}]) {
  id: ID!
  type: String!
  title: String!
  message: String!
  status: String!
  providerId: ID
  userId: ID
  createdAt: AWSDateTime
}

type Car @model @auth(rules: [{allow: private, provider: userPools}]) {
  id: ID!
  type: String!
  latitude: Float
  longitude: Float
  heading: Float
  isActive: Boolean!
  userId: ID!
  user: User @belongsTo
  orderID: ID
  order: Order @belongsTo
}

type Order @model @auth(rules: [{allow: private, provider: userPools}]) {
  id: ID!
  createdAt: String
  type: String!
  status: String!
  originLatitude: Float!
  originLongitude: Float!
  destLatitude: Float!
  destLongitude: Float!
  userId: ID!
  user: User @belongsTo
  carId: ID
  car: Car @belongsTo
}
```

### 6) Estructura clave

- `src/App.tsx`: sesión, onboarding y gating por aprobación.
- `src/screens/HomeScreen.tsx`: mapa, estado del conductor, GO, tracking y flujo de órdenes.
- `src/screens/AuthSessionScreen.tsx`: login/registro/recuperación.
- `src/components/NewOrderPopup.tsx`: pop-up para aceptar/rechazar.
- `src/graphql/*`: queries/mutations/subscriptions manuales.
- `src/services/amplifyConfig.ts`: inicialización de Amplify.
- `src/config/env.ts`: validación centralizada de las variables de `.env`.
- `src/services/authService.ts`: sesiones y recuperación de contraseña.
- `src/services/providerOnboardingService.ts`: alta de proveedor + notificación admin + suscripción de estado.
- `backend-lambdas/`: las tres Lambdas del conductor y sus instrucciones de despliegue.

### 7) Notas de comportamiento

- Para activar el schema/backend de conductor, ejecutar desde `DriverApp` (que ahora ya contiene su carpeta `amplify/`):

```sh
amplify push
```

- Para que login/recuperación funcionen, `amplifyconfiguration.json` debe incluir configuración de Cognito (User Pool).

- No subas APK, AAB, ZIP, logs, cachés, `node_modules`, builds nativos ni
  credenciales. Todos esos artefactos están cubiertos por `.gitignore`.

- El botón **GO** alterna `Car.isActive` en backend y activa suscripciones a órdenes nuevas.
- Al iniciar sesión se busca/crea `Car` (UberX, offline por defecto) y se actualiza en cada cambio de ubicación con throttle.
- Al aceptar una orden se marca `PICKING_UP_CLIENT`, asigna `carId` y traza ruta pickup → destino. Al completar se marca `COMPLETED` y vuelve a búsqueda.
