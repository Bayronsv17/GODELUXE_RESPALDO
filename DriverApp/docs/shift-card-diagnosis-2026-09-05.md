# Diagnóstico y corrección del turno y la aceptación con tarjeta

Investigación y corrección del 5 de septiembre de 2026. Todas las horas siguientes son UTC. Se consultaron Android, la configuración y el código vigente de la API del conductor, y campos operativos de DynamoDB. No se activaron turnos, aceptaron viajes ni cobraron pagos.

## Turno que se apaga: causa confirmada

La auditoría registra `RECONCILE_PASSENGER_CANCELLATION`, origen `SCHEDULED_SWEEP`, inmediatamente antes de los tres errores `DRIVER_NOT_AVAILABLE` del teléfono:

| Cancelación revisitada | Escritura automática | Error en Android |
| --- | --- | --- |
| `4ac57c0d…` | 06:40:03.678 | 06:40:04.893 |
| `8522e146…` | 06:45:04.156 | 06:45:04.603 |
| `43391131…` | 06:55:01.940 | 06:55:02.203 |

Las dos últimas cancelaciones tenían versiones de las 00:54:24.761 y 00:51:47.024, respectivamente. El proceso volvió a procesarlas varias horas después.

En `backend/src/reconciliation/passenger-cancellation.js`, un vehículo libre, sin bloqueo de viaje y con `isActive=true` no satisface la condición `alreadyReleased`, porque esta exige `isActive=false`. El plan vuelve a escribir `isActive=false` aunque el conductor ya haya iniciado otro turno. La condición de escritura comprueba que el vehículo esté libre, pero no que esa cancelación siga siendo responsable de su disponibilidad actual.

La programación local del proceso es `rate(5 minutes)`. La API detecta el vehículo inactivo; `useOrderDiscovery` consulta su estado mediante `useTripRecovery`, que refleja `OFFLINE` en pantalla. Este flujo explica el apagado sin pulsar finalizar turno.

Corrección aplicada: una cancelación cuya asignación ya fue liberada preserva la disponibilidad posterior del conductor. La liberación parcial sólo comprueba y modifica referencias recíprocas que todavía pertenecen a esa cancelación, con protección ante cambios concurrentes.

## Tarjeta: solicitud ofrecida antes de resolver el pago

La única solicitud del pasajero observado entre 06:50 y 07:03, por $46, es `230625bc…`. Se creó a las 06:55:59.176. En la consulta posterior estaba `PENDING`, sin conductor asignado, con `paymentProvider=STRIPE`, `paymentStatus=AUTHORIZED` y un identificador de PaymentIntent. Su actualización era de las 06:56:03.756.

El texto de la captura corresponde exactamente a `ORDER_PAYMENT_UNRESOLVED`. En el código vigente, este error ocurre cuando `paymentProvider` todavía no es `CASH`, `STRIPE` o `CARD`; no representa por sí solo un rechazo bancario.

El flujo de pasajero crea primero el Order como `PENDING` y después prepara y sincroniza el pago. La API del conductor permite listar ese Order sin un proveedor de pago reconocido, pero lo rechaza al aceptarlo. Existe así una ventana en la que se ofrece un viaje que aún no se puede asignar.

Además, `useTripActions` registra cualquier fallo de aceptación como un rechazo local. El plazo exacto de exclusión es **120 segundos**, según `ORDER_DECLINE_COOLDOWN_MS`; puede impedir que la oferta reaparezca cuando el pago ya está preparado. La vigencia normal de la oferta es de 60 segundos.

Se reprodujo esta secuencia con repositorios simulados y el código real: oferta sin proveedor visible; aceptación rechazada con `ORDER_PAYMENT_UNRESOLVED`; la misma solicitud con `STRIPE` y `AUTHORIZED` ya permite construir la transacción de aceptación. No se ejecutaron operaciones reales para reproducirlo.

La carrera está demostrada en código y concuerda con el error observado y la sincronización posterior. No quedó registrado el instante exacto de ese intento de aceptación: la etapa de API Gateway consultada no tenía configuración de registros de acceso. No se consultó Stripe; `AUTHORIZED` es el estado observado en DynamoDB.

Corrección aplicada: listado, push y aceptación comparten la condición de pago preparado; una tarjeta exige proveedor, `AUTHORIZED` o `CAPTURED`, y `paymentIntentId`. Un fallo de aceptación elimina la instantánea local sin registrar un rechazo voluntario, para que la solicitud pueda volver cuando la sincronización termine.

## Verificación y límites

- Ambas reproducciones aisladas confirmaron los fallos antes de corregirlos, sin escrituras operativas en AWS.
- `src/service.js`, `src/adapters/dynamo-repository.js` y `src/reconciliation/passenger-cancellation.js` coinciden con el paquete descargado de la API del conductor, normalizando finales de línea.
- Lambda observada: `godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W`; modificación: `2026-09-05T06:24:59.000+0000`; SHA-256 del paquete en base64: `+Qp2BqSuB1vWnaBjWysaA71H17BRhQ7jQMZen2bNLv8=`.
- `main` y `.main-security` se usaron únicamente como referencia de lectura.
- Correcciones aplicadas en `src/push/order-offer.js`, `src/service.js`, `src/adapters/dynamo-repository.js`, `src/transaction-plans.js`, `src/reconciliation/passenger-cancellation.js`, `src/hooks/useTripActions.ts` y sus pruebas.
- Validación: 247 pruebas backend, TypeScript, ESLint focalizado, 17 pruebas de hooks, APK release compilado e instalado.
- Paquete listo para el sandbox: `backend/dist/godeluxe-driver-shift-payment-fix.zip` (SHA-256 `10ED67216243762BB37A2F21F0718820F8BD904E8685C6213F4D1465553905B4`). Todavía no se cargó en AWS.
