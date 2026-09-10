# Plan offline de autenticación AppSync

Este paquete genera un artefacto local `before / after / rollback` para revisar la autorización del AppSync compartido. No consulta AWS y no puede aplicar infraestructura.

## Garantías

- Sólo admite `environment: sandbox`.
- No importa AWS SDK, no ejecuta AWS CLI, no tiene red ni contiene operaciones de AppSync.
- `applySupported` siempre es `false`; no existe modo `--apply`.
- Rechaza campos desconocidos, material con apariencia de secreto, IDs inválidos y regiones incongruentes.
- Cuenta, nombre, ID y región forman un objetivo único protegido por `targetSha256`.
- `before`, `after` y `rollback` incluyen el autorizador predeterminado y el arreglo completo de proveedores adicionales.
- Soporta snapshots restaurables `AMAZON_COGNITO_USER_POOLS`, `API_KEY`, `AWS_IAM`, `OPENID_CONNECT` y `AWS_LAMBDA`, sin claves API ni secretos en claro.
- La salida completa tiene representación canónica y SHA-256 verificable.
- La verificación no confía únicamente en ese hash: reconstruye la regex desde los dos clientes admitidos y valida semánticamente objetivo, Cognito, proveedores adicionales, decisión, ownership y rollback.

## Entrada

Use [examples/appsync-auth-input.example.json](examples/appsync-auth-input.example.json) como estructura. La entrada incluye:

```json
{
  "schemaVersion": 1,
  "environment": "sandbox",
  "awsAccountId": "<12-digit AWS account ID>",
  "apiId": "<AppSync API ID>",
  "apiName": "<exact AppSync API name>",
  "region": "<AWS region>",
  "userPoolId": "<current shared User Pool ID>",
  "passengerClientId": "<passenger mobile client ID>",
  "driverClientId": "<driver mobile client ID>",
  "previousState": {
    "authenticationType": "AMAZON_COGNITO_USER_POOLS",
    "userPoolConfig": {
      "userPoolId": "<previous pool ID>",
      "awsRegion": "<AWS region>",
      "defaultAction": "ALLOW",
      "appIdClientRegex": "<previous regex>"
    },
    "additionalAuthenticationProviders": [
      { "authenticationType": "API_KEY" },
      { "authenticationType": "AWS_IAM" }
    ]
  }
}
```

Sin `previousState`, la decisión es `BLOCKED_CAPTURE_COMPLETE_CURRENT_STATE`. Un `previousState` sin `additionalAuthenticationProviders` también queda bloqueado: un arreglo vacío debe capturarse explícitamente como `[]`, nunca inferirse.

Cada proveedor conserva su configuración completa: `userPoolConfig`, `openIDConnectConfig` o `lambdaAuthorizerConfig`. Cognito default exige `defaultAction`; Cognito adicional no lo admite y conserva únicamente `userPoolId`, `awsRegion` y la regex opcional. Para `AWS_LAMBDA`, `authorizerUri` debe ser el ARN directo de la función Lambda en la misma cuenta, región y partición (`arn:<partition>:lambda:<region>:<account>:function:<name>[:qualifier]`), no una URI de integración API Gateway. API key e IAM no llevan configuración ni secretos. Si Cognito ya aparece como proveedor adicional y se propone convertirlo en default, el plan queda `BLOCKED_UNSUPPORTED_AUTH_MODE_MIGRATION`; preservarlo exactamente produciría un tipo duplicado inválido.

## Uso offline

Desde `DriverApp/backend/infra-plan`:

```powershell
npm run verify
node scripts/generate-appsync-auth-plan.mjs --input examples/appsync-auth-input.example.json --output artifacts/appsync-auth.plan.json
node scripts/verify-plan.mjs --file artifacts/appsync-auth.plan.json
node scripts/verify-observed-appsync-state.mjs --plan artifacts/appsync-auth.plan.json --observed artifacts/appsync-auth.observed.json
```

La salida se crea de forma exclusiva y no sobreescribe planes anteriores. `artifacts/` está ignorado por Git.

## Contenido del plan

- `target`: cuenta, nombre, ID y región exactos; `targetSha256` detecta sustitución del objetivo.
- `before`: estado anterior completo o `null` si la captura es incompleta.
- `after`: Cognito compartido con regex anclada para pasajero y conductor, conservando exactamente proveedores adicionales.
- `additionalAuthenticationProviders.exactCanonicalMatch`: evidencia que el arreglo adicional no cambia.
- `rollback.desiredGraphqlApiAuthentication`: default y adicionales exactos que se restaurarían.
- `planSha256` y `canonicalPlan`: integridad de todo el artefacto.

El plan incluye el nombre del API para no confundir recursos, pero no contiene comandos, clientes AWS ni un payload ejecutable de `UpdateGraphqlApi`.

## Ownership y drift

La promoción queda bloqueada mientras `origin/main:amplify/backend.ts` siga siendo propietario de una configuración que fija la regex sólo al cliente del pasajero. Un despliegue posterior de esa fuente podría expulsar nuevamente al conductor. Antes de promover, la regex exacta pasajero+conductor debe residir en el propietario compartido de infraestructura y revisarse por ambos clientes.

`verify-observed-appsync-state.mjs` no consulta AWS. Recibe un snapshot obtenido por un proceso externo de sólo lectura:

```json
{
  "target": {
    "service": "AWS AppSync",
    "awsAccountId": "...",
    "apiId": "...",
    "apiName": "...",
    "region": "..."
  },
  "authentication": {
    "authenticationType": "...",
    "additionalAuthenticationProviders": []
  }
}
```

La verificación pasa únicamente si objetivo, default auth, regex y proveedores adicionales coinciden exactamente con `postDeployVerification.expectedAuthentication`. Una regex sólo-pasajero se reporta como drift; nunca se corrige automáticamente.

## Preflight y rollback

Generar el plan no autoriza desplegarlo. Antes de construir un artefacto de aplicación separado se requiere autorización explícita, inventario fresco, ownership compartido resuelto y pruebas contractuales de ambos clientes.

Un rollback futuro debe comprobar que el estado desplegado aún coincide con `after` y restaurar `rollback.desiredGraphqlApiAuthentication` completo. Sin captura completa no existe rollback seguro y el plan permanece bloqueado.
