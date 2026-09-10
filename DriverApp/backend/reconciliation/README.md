# Reconciliación Pasajero-Conductor (sandbox)

Este paquete produce evidencia y una **propuesta** de reconciliación. No aplica cambios. Está diseñado para revisar órdenes activas duplicadas asociadas al mismo vehículo sin modificar AWS, AppSync, DynamoDB, Stripe ni datos de usuario.

## Contrato de seguridad

- Sólo funciona cuando `RECONCILIATION_MODE=READ_ONLY` y `RECONCILIATION_ENVIRONMENT=sandbox`.
- La lectura externa exige un opt-in literal, el ID exacto de la cuenta sandbox y una allowlist exacta de tablas.
- El exportador sólo invoca `sts get-caller-identity`, `dynamodb scan` y, opcionalmente, `GET /v1/payment_intents/:id` con una clave Stripe `sk_test_`.
- No existe argumento `--apply`, cliente AppSync, mutación GraphQL, escritura DynamoDB ni petición Stripe distinta de `GET`.
- Los artefactos están ignorados por Git y se crean con permisos locales restrictivos. No deben compartirse por chat ni incluirse en commits.
- `scripts/verify-read-only.mjs` falla si aparece una primitiva de escritura conocida en `scripts/` o `src/`.

La rama de pasajero es sólo contrato de lectura. Este paquete pertenece únicamente a la rama `Conductor`.

## Regla para elegir la orden canónica

Para cada vehículo del alcance se conserva como canónica una orden únicamente si se cumplen simultáneamente:

1. `Car.orderID` contiene el ID de la orden.
2. Esa `Order.id` existe en el snapshot.
3. `Order.carId` coincide exactamente con `Car.id`.
4. La orden está en `ACCEPTED`, `ARRIVED` o `IN_PROGRESS`.
5. Hay exactamente una coincidencia recíproca.

Si falta cualquiera de esas pruebas, el manifiesto queda `BLOCKED_PENDING_REVIEW` y no propone acciones para ese vehículo. La fecha, el monto, el orden de creación o el primer resultado no sustituyen la referencia recíproca.

Las demás órdenes activas enlazadas al mismo vehículo son candidatas huérfanas. Para cada una se propone, nunca se ejecuta:

- cambio condicional de la orden a `CANCELLED`, conservando los valores previos para rollback;
- liberación condicional del candado mediante estado `RELEASED`, sin borrar el registro;
- cancelación del PaymentIntent solamente si Stripe confirma modo test, `amount_received=0`, metadata de la misma orden y un estado cancelable no capturado.

Un PaymentIntent `succeeded`, con `amount_received > 0`, o una orden con `paymentStatus=CAPTURED` se conserva. Metadata ausente/incongruente, un estado desconocido o evidencia Stripe no exportada bloquean esa decisión financiera para revisión humana.

## Preflight para generar evidencia

No ejecutar este paso hasta contar con autorización explícita para realizar lecturas contra el sandbox.

1. Copiar los nombres de `.env.example` a variables de sesión; no guardar claves reales en archivos.
2. Confirmar que las tres tablas son las fuentes canónicas del sandbox, no tablas legacy.
3. Definir `RECONCILIATION_CAR_IDS` sólo con los vehículos afectados.
4. Mantener `RECONCILIATION_INCLUDE_STRIPE=false` en la primera exportación.
5. Si hace falta clasificar pagos, inyectar una clave restringida de prueba en el proceso y cambiar el opt-in a `true`. El script rechaza claves live.
6. Ejecutar la guarda local antes de toda lectura.

```powershell
cd backend/reconciliation
npm run verify
node scripts/export-snapshot.mjs --help
```

Con autorización de lectura y variables ya inyectadas:

```powershell
New-Item -ItemType Directory -Force artifacts | Out-Null
node scripts/export-snapshot.mjs --output artifacts/sandbox.snapshot.json
node scripts/propose-reconciliation.mjs --input artifacts/sandbox.snapshot.json --output artifacts/sandbox.proposal.json
node scripts/verify-manifest.mjs --file artifacts/sandbox.proposal.json --snapshot artifacts/sandbox.snapshot.json
```

`--output` usa creación exclusiva: no sobreescribe evidencia previa. Use un nombre nuevo para cada captura.

## Evidencia y manifiesto

Las lecturas DynamoDB aplican filtro por los IDs de vehículo autorizados y `ProjectionExpression` antes de que la respuesta salga del servicio; además recorren todas las páginas filtradas. Los candados se buscan por vehículo, por cada orden activa exportada y por el `sub` técnico propietario del vehículo, de modo que una referencia parcialmente inconsistente no quede oculta. El snapshot contiene sólo los campos necesarios para decidir: referencias de vehículo/orden/candado, estados, versiones, el `sub` técnico de Cognito y referencias de PaymentIntent. No recupera ni exporta nombres, teléfonos, rutas, coordenadas ni datos de tarjeta. El alcance está limitado a 25 vehículos y 100 órdenes activas por captura; la allowlist debe coincidir exactamente con las tres tablas configuradas.

Cada snapshot incluye `snapshotSha256`. La propuesta verifica ese hash antes de analizarla y agrega:

- `sourceSnapshotSha256` y hash del artefacto completo;
- la regla y el ID de cada orden canónica;
- precondiciones exactas por acción propuesta;
- evidencia de pagos preservados;
- bloqueos que requieren revisión;
- datos mínimos de rollback;
- `manifestSha256` y representación canónica verificable.

El hash detecta cambios accidentales; no es una firma ni reemplaza la verificación de procedencia. El planner también rechaza snapshots sin cuenta, región, tablas sandbox, alcance exacto de vehículos o evidencia Stripe de modo test bien tipada.

Las precondiciones de una orden incluyen `status`, `carId`, `updatedAt`, `paymentIntentId`, `paymentStatus` y la versión sólo cuando realmente existe. Un valor ausente o nulo queda representado explícitamente para que un apply futuro use semántica `attribute_not_exists`/`NULL`. Las precondiciones de un candado fijan su `driverSub`, orden, vehículo, estado exacto y evidencia de su encarnación (`acquiredAt`, timestamps o versión). Sin esa evidencia, la propuesta queda bloqueada.

Cada orden huérfana y sus candados forman un grupo transaccional propuesto. Un apply futuro debe usar `TransactWrite` con `ConditionCheck` sobre `Car.orderID`, la versión/timestamp del vehículo y el estado exacto de la orden canónica; si cualquiera cambió, debe abortar el grupo completo y reexportar.

El viaje canónico sólo es recuperable por el backend nuevo cuando existe exactamente un candado `ACTIVE` recíproco cuyo `driverSub` coincide con `Car.userId`. Si falta, sobra o contradice esa identidad, o aparece cualquier candado activo que no sea canónico ni pertenezca a una huérfana clasificada, el manifiesto queda bloqueado. Crear el candado canónico requeriría una migración transaccional y auditada separada que no forma parte de este paquete de sólo lectura.

La propuesta usa `schemaVersion: 2`; el verificador rechaza manifiestos anteriores aunque tengan un hash internamente consistente si carecen de las condiciones recíprocas, grupos transaccionales o guardas Stripe actuales. Además exige el snapshot original, lo valida, reconstruye la propuesta con el mismo `generatedAt` y compara el documento completo. Un hash recalculado no puede ocultar la eliminación de un bloqueo o alterar un rollback.

Un estado `READY_FOR_EXPLICIT_REVIEW` significa sólo que la evidencia es coherente; **no es autorización para aplicar**. `applySupported` permanece siempre en `false`.

## Revisión obligatoria antes de un futuro apply

El apply no forma parte de este paquete. Si posteriormente se autoriza construirlo y ejecutarlo, deberá ser otro cambio y otra aprobación. Antes de ello:

1. Respaldar las filas completas de Order, Car, lock, auditoría y referencias financieras implicadas.
2. Reexportar y comparar hashes; si cambió cualquier versión/estado/referencia, descartar la propuesta.
3. Verificar de nuevo cuenta, región, tablas, User Pool/AppSync y modo test de Stripe.
4. Revisar uno por uno la canónica y cada huérfana, incluyendo captura y metadata del PaymentIntent.
5. Exigir escrituras condicionadas e idempotentes y un registro de auditoría por decisión.
6. Aplicar primero reconciliación transaccional de DynamoDB; publicar después la proyección AppSync confirmada.
7. Cancelar cada PaymentIntent no capturado como acción separada, con una segunda aprobación, porque esa cancelación no es reversible.
8. No eliminar Order, Car, historial, candado ni auditoría. El runtime futuro debe entender `state=RELEASED` antes de liberar candados de esta manera.

Si el backend desplegado todavía interpreta cualquier fila de candado como activa, la reconciliación queda bloqueada hasta desplegar y validar primero la semántica `RELEASED`. No se debe reemplazar esa incompatibilidad por un borrado silencioso.

## Rollback y reversibilidad

- Generar snapshot/propuesta: no requiere rollback; sólo crea archivos locales ignorados por Git.
- Orden/candado en un apply futuro: restaurar desde `rollback.restore` únicamente con condición sobre la versión posterior y conservando la auditoría.
- Proyección AppSync: republicar el estado restaurado desde la fuente canónica.
- Cancelación Stripe: no tiene rollback. Si fue aprobada y ejecutada, se necesita un PaymentIntent nuevo; por eso jamás se automatiza junto con las demás acciones.
- Si una condición falla en cualquier punto: detener el lote, no forzar y generar un snapshot nuevo.

## Resultado esperado para el incidente conocido

El script no contiene IDs ni datos reales. Si el snapshot confirma cuatro órdenes activas para un vehículo y sólo una tiene referencias recíprocas, el manifiesto propondrá conservar esa canónica y cancelar condicionalmente las otras tres. Si los datos actuales no confirman exactamente esa relación, bloqueará el caso en vez de fabricar el resultado esperado.
