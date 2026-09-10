# Pruebas manuales Pasajero-Conductor

Este guion se ejecuta unicamente en sandbox. El codigo local no cambia el sandbox hasta desplegar, configurar AppSync y preparar las variables del backend con autorizacion expresa.

## Precondiciones

- AppSync usa el User Pool vigente y admite solamente los clientes moviles aprobados de Pasajero y Conductor.
- `DRIVER_API_URL` apunta al backend autoritativo desplegado; FCM, tablas y secretos sandbox estan configurados.
- Hay un pasajero, dos conductores `APPROVED` y un vehiculo propio compatible para cada conductor.
- Los dos telefonos tienen hora automatica, GPS real habilitado y conexion estable.
- Se registra para cada prueba: hora UTC, IDs de Order/Car, conductor, respuesta HTTP y capturas de ambas apps.

## Secuencia minima

1. Iniciar sesion como Conductor A, ponerse disponible y confirmar que aparece una sola vez en cercanos de Pasajero.
2. Crear desde Pasajero una solicitud del mismo servicio. Medir desde `Order.createdAt` hasta que aparece en Conductor; debe ser menor o igual a cinco segundos.
3. Mostrar la misma oferta a Conductor A y B. Aceptar simultaneamente; exactamente una respuesta debe ser exitosa y la otra debe recibir conflicto.
4. Confirmar en Pasajero, sin reiniciar, `ACCEPTED`, `ARRIVED`, `IN_PROGRESS` y `COMPLETED`.
5. Durante el viaje, cerrar y abrir Conductor. Debe restaurar exactamente la misma Order y el mismo Car, sin mostrar otra oferta.
6. Repetir un viaje y cancelar desde Pasajero; verificar Order terminal, `Car.orderID=null`, lock liberado y ausencia en ofertas. Repetir cancelando desde Conductor.
7. Con el vehiculo libre, moverlo y confirmar cercanos desde `Car`. Durante un viaje, confirmar seguimiento por la suscripción de AppSync.
8. Enviar chat en ambos sentidos. Un tercer usuario autenticado no debe poder leer ni publicar mensajes del viaje.
9. Cerrar sesion estando disponible. El vehiculo debe desaparecer de cercanos y no recibir nuevas ofertas. Volver a entrar y verificar que inicia offline.
10. Disparar SOS con y sin viaje; comprobar una sola notificacion administrativa con identidad derivada del JWT y, si existe viaje, pertenencia validada.
11. Iniciar la misma cuenta en un segundo dispositivo. Confirmar que reemplaza la sesion anterior y que el dispositivo viejo ya no puede aceptar, cambiar estado, publicar ubicacion ni enviar mensajes.

## Dinero

- Tarjeta: crear un viaje real sandbox, autorizar, completar, capturar en backend, recibir webhook, comprobar movimiento `CAPTURED`, saldo Connect y payout/transferencia sandbox.
- Efectivo: completar un viaje marcado explicitamente `CASH` y comprobar una sola comision idempotente.
- Antes de `CAPTURED`, la app debe mostrar comision y neto pendientes; nunca importes estimaciones del telefono como saldo.
- Un webhook `2xx` aislado no aprueba esta seccion.

## Reconciliacion existente

La correccion de las cuatro ordenes `ACCEPTED` se prueba por separado. Primero se exporta el snapshot y se verifica el manifiesto offline. Aplicar tres cancelaciones, liberar locks o cancelar PaymentIntents requiere otra autorizacion explicita; no se eliminan registros.

## Resultado

Marca cada caso `PASS`, `FAIL` o `BLOCKED`, anota el ID canonico y adjunta evidencia. Un fallo de una sola capa no se compensa con que la UI aparente el estado correcto.
