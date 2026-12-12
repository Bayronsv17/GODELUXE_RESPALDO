# Arquitectura de despliegue AWS para goDeluxe

## Estado actual encontrado en AWS

Cuenta activa inspeccionada:

- Cuenta AWS: `699167785952`
- Usuario IAM actual: `godeluxe-amplify-dev`
- Amplify App: `da9f9sk0pug5f` (`godeluxe`)

Backend Amplify Gen 2 activo en `us-east-1`:

- Cognito User Pool usado por la app: `us-east-1_jTdzMaY2V`
- AppSync API activa: `amplifyData`
- GraphQL endpoint activo: `https://2a5aa2rnr5aopclwlxluwiw7yq.appsync-api.us-east-1.amazonaws.com/graphql`
- Tablas DynamoDB activas detectadas: `Car-7mmummmhabfcxakfyl3p6dl4xy-NONE`, `Order-7mmummmhabfcxakfyl3p6dl4xy-NONE`, `User-7mmummmhabfcxakfyl3p6dl4xy-NONE`
- Lambdas Amplify detectadas: `postConfirmation` y `UpdateRolesWithIDP`

Infraestructura REST/Lambda separada en `us-east-2`:

- HTTP API `godeluxe-driver-update-API`
- HTTP API `godeluxe-api-v1`
- Lambdas detectadas: `godeluxe-driver-update`, `godeluxe-create-trip`, `godeluxe-trips-estimate`, `godeluxe-auth-sync`, `godeluxe-geo-query`, `godeluxe-update-trip-status`, `godeluxe-register-driver`, `godeluxe-get-driver-detail`, `godeluxe-get-driver-history`, `godeluxe-update-driver-availability`
- Rutas detectadas en `godeluxe-api-v1`:
  - `POST /auth/signup`
  - `POST /drivers`
  - `GET /drivers/{driverId}`
  - `PATCH /drivers/{driverId}/status`
  - `GET /drivers/nearby`
  - `POST /driver/location`
  - `POST /trips`
  - `POST /trips/estimate`
  - `PATCH /trips/{tripId}`
  - `GET /trips/driver/{driverId}`

Recursos paralelos o legados detectados en `us-east-1`:

- AppSync `godeluxe-dev` con auth `API_KEY`
- Cognito `authgodeluxe_userpool_68a3bcac-dev`
- Tablas DynamoDB `*-dev`

## Lectura técnica del estado actual

Hoy no estás partiendo de cero. Ya existe una base válida sobre AWS administrados:

- Amplify Gen 2 ya gobierna autenticación y datos tipados para la app móvil.
- La app ya consume Cognito + AppSync + DynamoDB desde `amplify_outputs.json`.
- Los flujos REST más operativos siguen fuera de Amplify, publicados por HTTP API + Lambda en otra región.

El problema principal no es falta de infraestructura; es falta de una sola fuente de verdad para despliegues.

## Recomendación de arquitectura

### Fuente de verdad

Usa el repo como fuente única de infraestructura para backend nuevo y para la migración progresiva de backend existente.

- Amplify Gen 2 como capa principal para Cognito, AppSync, DynamoDB, Storage y Lambdas propias del dominio.
- Custom resources dentro de Amplify Gen 2 cuando necesites HTTP API, colas, EventBridge o integración con VPC.
- GitHub Actions como mecanismo de despliegue controlado.
- AWS Secrets Manager y OIDC de GitHub en lugar de credenciales estáticas en CI.

### Ambientes

Modelo recomendado:

- `sandbox`: entorno efímero por desarrollador con `ampx sandbox`
- `dev`: integración compartida
- `staging`: preproducción
- `main` o `prod`: producción

### Región

La recomendación inicial es consolidar en `us-east-1`, porque ahí ya vive el backend Amplify que usa la app móvil hoy.

Solo considera mover todo a `us-east-2` si RDS, Redis u otras dependencias críticas ya están allí y el costo operativo de mantener dos regiones se vuelve alto. Mientras no tomes esa decisión, evita seguir creando recursos nuevos mezclados entre `us-east-1` y `us-east-2`.

## Qué instalar o usar localmente

Ya tienes lo necesario en esta máquina:

- AWS CLI v2
- Node.js 20
- npm 10
- Amplify Gen 2 CLI vía `npx ampx`

No necesitas instalar el CLI legacy de Amplify para empezar con este repo.

## Scripts agregados al repo

Se agregaron estos scripts en `package.json`:

- `npm run ampx:sandbox`
- `npm run ampx:sandbox:once`
- `npm run ampx:generate -- --app-id <app-id> --branch <branch>`
- `npm run ampx:pipeline-deploy -- --app-id <app-id> --branch <branch>`

Uso recomendado:

```sh
npm run ampx:sandbox
```

```sh
npm run ampx:generate -- --app-id da9f9sk0pug5f --branch dev
```

```sh
npm run ampx:pipeline-deploy -- --app-id da9f9sk0pug5f --branch dev
```

## Workflow agregado para despliegue

Se agregó un workflow manual en GitHub Actions:

- Archivo: `.github/workflows/amplify-backend-deploy.yml`
- Tipo: `workflow_dispatch`
- Requiere secrets:
  - `AWS_ROLE_ARN`
  - `AMPLIFY_APP_ID`

Estado actual de la integración OIDC/IAM ya configurado:

- Proveedor OIDC creado en AWS IAM: `arn:aws:iam::699167785952:oidc-provider/token.actions.githubusercontent.com`
- Rol creado para GitHub Actions: `arn:aws:iam::699167785952:role/github-actions-godeluxe-amplify-deploy`
- Trust policy limitada al repo: `repo:AlexPrincipal/godeluxe:*`
- Policy adjunta al rol: `arn:aws:iam::aws:policy/service-role/AmplifyBackendDeployFullAccess`
- Secrets ya cargados en GitHub Actions del repo:
   - `AWS_ROLE_ARN`
   - `AMPLIFY_APP_ID`

Recomendación para CI/CD:

1. Configura un rol IAM asumible por GitHub OIDC.
2. Guarda `AWS_ROLE_ARN` y `AMPLIFY_APP_ID` en secrets del repo.
3. Crea primero las branches del proyecto en Amplify Console o define tu estrategia de ramas.
4. Ejecuta el workflow manualmente para `dev` antes de automatizar despliegues por `push`.

## Cómo empezar sin romper lo que ya existe

### Fase 1

Mantén el backend actual funcionando y gobierna solo el backend Amplify desde el repo.

Pasos:

1. Confirma que `us-east-1` será la región objetivo para backend nuevo.
2. Crea las branches `dev`, `staging` y `main` dentro de la Amplify App `da9f9sk0pug5f`.
3. Regenera `amplify_outputs.json` desde la branch correcta cuando cambie el backend.
4. Despliega únicamente cambios dentro de `amplify/` usando el workflow nuevo o `ampx pipeline-deploy`.

### Fase 2

Migra una capacidad REST a la vez hacia la misma arquitectura.

Orden sugerido:

1. `driver location`
   - Hoy: `POST /driver/location` en HTTP API.
   - Meta: mutation o function dentro de Amplify que actualice `Car` y aproveche subscriptions/AppSync.

2. `trips`
   - Hoy: `POST /trips`, `POST /trips/estimate`, `PATCH /trips/{tripId}` en HTTP API.
   - Meta: custom resolvers o functions conectadas a AppSync para mantener auth, tiempo real y modelo de datos en un solo sitio.

3. `auth/signup` legado
   - Hoy existe REST aparte.
   - Meta: dejar Cognito como única entrada de identidad y usar triggers/functions solo donde haga falta sincronización adicional.

## Qué no haría ahora

- No seguiría creando Lambdas manualmente desde consola para features nuevas.
- No mezclaría `API_KEY` como auth principal para producción.
- No automatizaría despliegues por `push` hasta definir branches reales en Amplify.
- No movería de inmediato todo el backend REST sin antes elegir región objetivo y prioridades de migración.

## Próxima decisión técnica

Antes de tocar infraestructura nueva, define esto:

- Opción A: `us-east-1` como región única y migración gradual del REST existente.
- Opción B: `us-east-2` como región única, recreando Cognito/AppSync/Amplify allí.

Para este repo, la opción más barata y rápida hoy es la A.