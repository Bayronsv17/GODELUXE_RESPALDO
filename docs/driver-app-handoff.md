Driver App Handoff — goDeluxe
================================

Resumen rápido
-------------
Este documento indica exactamente lo que debe implementar el desarrollador de la app Driver para conectarse correctamente con la app Cliente existente.

Objetivo
--------
La app Driver y la app Cliente deben compartir el mismo backend de Amplify para que el ciclo del viaje funcione en tiempo real:

- Auth compartido con Cognito.
- Data compartido con AppSync.
- Modelo `Order` como fuente única del estado del viaje.
- Modelo `Car` como fuente de ubicación/disponibilidad del conductor.

Backend que debe usar la app Driver
-----------------------------------
La app Driver NO debe crear otro backend. Debe usar exactamente el backend ya generado en este repo:

- Archivo de configuración: `amplify_outputs.json`
- Auth: Cognito User Pool compartido
- Data: AppSync compartido

Acción obligatoria:
1. Copiar o consumir el mismo `amplify_outputs.json` en la app Driver.
2. Inicializar Amplify al arranque.
3. Confirmar que el login del conductor entra al mismo User Pool que la app Cliente.

Configuración mínima en la app Driver
-------------------------------------
1. Instalar y configurar `aws-amplify`.
2. Inicializar Amplify al arrancar la app.
3. Autenticar al conductor antes de permitir ver o aceptar viajes.
4. Generar outputs actualizados con:

```sh
npm run ampx:generate
```

Contrato de datos que debe respetar
-----------------------------------
La app Driver debe trabajar sobre el modelo `Order` actualizado.

Estados válidos de `Order`
--------------------------
- `PENDING`: viaje creado por Cliente, esperando conductor.
- `ACCEPTED`: conductor aceptó el viaje.
- `ARRIVED`: conductor llegó al punto de recogida.
- `IN_PROGRESS`: viaje iniciado.
- `COMPLETED`: viaje finalizado.
- `CANCELLED`: viaje cancelado.

Campos clave que Driver debe escribir en `Order`
------------------------------------------------
- `driverUsername`
- `carId`
- `status`
- `acceptedAt`
- `arrivedAt`
- `startedAt`
- `completedAt`
- `cancelledAt`

Si Driver no escribe esos campos, la app Cliente no podrá reflejar bien el estado del viaje.

Servicios que ya existen y debe usar
------------------------------------
El repo ya expone funciones listas en `src/services/amplifyDataService.ts`.

La app Driver debe reutilizar o replicar exactamente estas operaciones:

- `listPendingOrders(limit)`
- `acceptOrderAsDriver({ orderId, driverUsername, carId })`
- `markOrderArrived(orderId)`
- `startOrderTrip(orderId)`
- `completeOrderTrip(orderId)`
- `cancelOrderTrip(orderId)`

Comportamiento esperado por pantalla
------------------------------------

1. Pantalla de solicitudes
--------------------------
Debe mostrar viajes con estado `PENDING`.

Requisitos:
- Consultar viajes pendientes.
- Permitir refresco manual o automático.
- Mostrar origen, destino y referencia del viaje.
- Mostrar botón `Aceptar viaje`.

Al aceptar un viaje:
- Ejecutar `acceptOrderAsDriver`.
- Guardar el `driverUsername` del conductor autenticado.
- Guardar el `carId` del vehículo del conductor.
- Cambiar `status` a `ACCEPTED`.

2. Pantalla de viaje activo
---------------------------
Debe operar el ciclo completo del viaje.

Botones obligatorios:
- `Llegué` -> `markOrderArrived(orderId)`
- `Iniciar viaje` -> `startOrderTrip(orderId)`
- `Completar viaje` -> `completeOrderTrip(orderId)`
- `Cancelar viaje` -> `cancelOrderTrip(orderId)`

Cada botón debe actualizar AppSync de inmediato.

3. Estado del conductor / vehículo
----------------------------------
La app Driver también debe mantener actualizado el `Car` del conductor.

Mínimo esperado:
- Crear o actualizar el `Car` del conductor autenticado.
- Enviar:
  - `driverUsername`
  - `latitude`
  - `longitude`
  - `heading`
  - `isAvailable`
  - `type`

Objetivo funcional:
- Cliente puede ver conductores disponibles.
- Cliente puede seguir el estado del conductor asignado.

Flujo completo esperado entre apps
----------------------------------

1. Cliente crea un viaje.
- Cliente crea `Order` en `PENDING`.

2. Driver ve la solicitud.
- Driver consulta pendientes.

3. Driver acepta.
- Driver ejecuta `acceptOrderAsDriver`.
- `Order.status` cambia a `ACCEPTED`.
- Se guardan `driverUsername`, `carId`, `acceptedAt`.

4. Cliente se actualiza solo.
- La app Cliente ya escucha `Order` por suscripción.
- Debe cambiar a conductor asignado sin refresh manual.

5. Driver llega al origen.
- Driver ejecuta `markOrderArrived`.
- `Order.status` cambia a `ARRIVED`.

6. Driver inicia el viaje.
- Driver ejecuta `startOrderTrip`.
- `Order.status` cambia a `IN_PROGRESS`.

7. Driver completa.
- Driver ejecuta `completeOrderTrip`.
- `Order.status` cambia a `COMPLETED`.
- Cliente debe habilitar rating/feedback.

8. Si algo se cancela.
- Driver o Cliente ejecutan cancelación.
- `Order.status` cambia a `CANCELLED`.

Qué ya está esperando la app Cliente
------------------------------------
La app Cliente ya quedó preparada para reaccionar a cambios reales en AppSync.

Dependencias funcionales existentes:
- Búsqueda de conductor: `src/hooks/useDriverSearch.ts`
- Viaje activo: `src/hooks/useActiveTrip.ts`
- Servicios compartidos: `src/services/amplifyDataService.ts`
- Schema backend: `amplify/data/resource.ts`

Eso significa:
- Si Driver actualiza `Order`, Cliente se actualiza solo.
- Si Driver no actualiza `Order`, Cliente se queda en espera.

Instrucciones concretas para el desarrollador Driver
----------------------------------------------------

Fase 1 — conexión base
1. Integrar `amplify_outputs.json` en la app Driver.
2. Configurar `Amplify.configure(...)` al inicio.
3. Probar login con Cognito.
4. Confirmar que el usuario Driver entra al mismo backend que Cliente.

Fase 2 — viajes pendientes
1. Crear pantalla `Pending Orders`.
2. Listar viajes `PENDING`.
3. Permitir aceptar uno.
4. Al aceptar, escribir `driverUsername`, `carId`, `status = ACCEPTED`.

Fase 3 — viaje activo
1. Crear pantalla `Active Order`.
2. Implementar botones `Llegué`, `Iniciar`, `Completar`, `Cancelar`.
3. Cada acción debe persistir en AppSync.

Fase 4 — ubicación del conductor
1. Crear/actualizar el `Car` del conductor.
2. Reportar ubicación periódicamente.
3. Cambiar `isAvailable` según si tiene viaje activo o no.

Checklist de Done
-----------------
- [ ] Driver usa el mismo `amplify_outputs.json` que Cliente.
- [ ] Driver autentica contra el mismo Cognito.
- [ ] Driver puede listar órdenes `PENDING`.
- [ ] Driver puede aceptar una orden y escribir `driverUsername` + `carId`.
- [ ] Cliente reacciona a `ACCEPTED` sin refresh manual.
- [ ] Driver puede marcar `ARRIVED`.
- [ ] Cliente reacciona a `ARRIVED` sin refresh manual.
- [ ] Driver puede marcar `IN_PROGRESS`.
- [ ] Cliente reacciona a `IN_PROGRESS` sin refresh manual.
- [ ] Driver puede marcar `COMPLETED`.
- [ ] Cliente reacciona a `COMPLETED` y habilita feedback.
- [ ] Driver puede cancelar.
- [ ] Cliente refleja `CANCELLED`.

Qué NO debe hacer el desarrollador Driver
-----------------------------------------
- No crear otro Cognito.
- No crear otro AppSync.
- No usar un backend distinto al de este repo.
- No manejar el estado del viaje solo en memoria local.
- No dejar el flujo principal en mocks.
- No saltarse la escritura de `status` en `Order`.

Riesgos conocidos del MVP actual
--------------------------------
- La autorización del modelo `Order` quedó abierta a `allow.authenticated()` para permitir integrar Driver rápido.
- Esto sirve para el MVP, pero después debe endurecerse con reglas por rol/grupo o ownership más preciso.

Archivos de referencia dentro del repo
--------------------------------------
- `amplify/data/resource.ts`
- `amplify_outputs.json`
- `src/services/amplifyDataService.ts`
- `src/hooks/useDriverSearch.ts`
- `src/hooks/useActiveTrip.ts`

Entrega esperada del desarrollador Driver
-----------------------------------------
Debe entregar:

1. Pantalla de solicitudes pendientes.
2. Pantalla de viaje activo.
3. Integración Amplify completa.
4. Operación real del ciclo `PENDING -> ACCEPTED -> ARRIVED -> IN_PROGRESS -> COMPLETED/CANCELLED`.
5. Actualización de `Car` en tiempo real o por intervalos.

Si quiere validar rápido que quedó bien, debe probar este escenario:
1. Crear viaje desde Cliente.
2. Verlo en Driver.
3. Aceptarlo en Driver.
4. Ver actualización automática en Cliente.
5. Completar el viaje desde Driver.
6. Ver cierre automático y feedback en Cliente.
