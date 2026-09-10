# Resumen pendiente del viaje del 5 de septiembre

## Evidencia verificada en modo lectura

Consultas a AWS a las 18:56 y 18:57 UTC del 2026-09-05, sobre la tabla Order
configurada en DriverApiFunction del sandbox.

- Viaje: `781c9ba3-76e6-47ff-ba9f-9b53e395c001`.
- Estado: `COMPLETED`; tarifa: 46 MXN; base: 25 MXN; distancia: 1.18 km.
- Inicio: `2026-09-05T18:53:57.279Z`.
- Fin: `2026-09-05T18:54:04.819Z`: duración de 7.540 segundos.
- `paymentProvider=STRIPE`, `paymentStatus=CAPTURED`, `amountAuthorizedCents=4600`.
- Ausentes: `amountCapturedCents`, `platformFeeAmountCents`,
  `providerEarningsAmountCents`, `providerRating`.

El estado CAPTURED de Order no demuestra por sí solo que Stripe capturó el
importe. La consulta del PaymentIntent usando el secreto configurado para
el backend de conductor respondió HTTP 404. No se concluye que el pago no
exista: falta verificarlo con la configuración del backend que lo creó.

## Corrección local de Conductor

El resumen inmediato no recibía la propiedad `financial`. Ahora usa los
importes canónicos de Order mediante la misma validación que Rendimiento:
centavos enteros no negativos, suma coherente, proveedor y captura válidos.
No calcula comisiones ni completa datos ausentes en el teléfono.

Al abrir el resumen se consulta el historial autenticado para actualizar la
liquidación y la calificación. Se consulta cada 5 segundos, hasta 12 intentos;
se detiene antes si ambos datos están completos. Se cancelan las consultas
al salir o cambiar de viaje y se conserva la última respuesta si falla la red.
Reabrir el resumen inicia una nueva consulta. Las consultas están paginadas
y acotadas a 10 páginas de 50 filas por intento.

Las duraciones positivas menores a un minuto muestran `< 1 min`.

## Pendiente en el servidor

La proyección financiera de Conductor requiere los tres importes canónicos.
Un Order CAPTURED sin esos importes produce `FINANCIAL_AMOUNTS_MISSING`;
refrescar la app no repara el registro.

Los viajes `CASH` quedan fuera de Stripe: no se crea, captura ni reintenta un
PaymentIntent. Su comisión y ganancia se registran mediante `cash-completion`
en la transacción de finalización. Solo `STRIPE`/`CARD` con PaymentIntent
perteneciente al mismo Order pasan por la liquidación de tarjeta.

Como referencia de código, en `.main-security/src/hooks/useActiveTrip.ts`
el flujo del pasajero omite el registro financiero si Order ya está CAPTURED.
También captura por separado los errores de `recordOrderPaymentCapture`.
Ese diseño permite que la captura y el registro financiero queden separados.
Es una hipótesis de origen para este caso; no se verificó el código desplegado
de pagos ni sus logs. El worktree main permanece sin modificaciones.

Siguiente comprobación concreta: consultar este PaymentIntent usando, solo
en memoria, la configuración de la Lambda `createPaymentIntent`; comprobar
su pertenencia al viaje, modo sandbox, moneda, estado e importe recibido;
comparar el código desplegado de captura/webhook con el registro observado.
La revisión automática rechazó este acceso adicional por el uso de la
credencial de otra Lambda y la descarga de código. Requiere autorización
explícita antes de continuar. No se ejecutó esa consulta adicional.

Cualquier reparación posterior debe registrar la liquidación en el servidor,
con evidencia del cobro, comisión de la política aplicable e idempotencia,
sin volver a cobrar ni duplicar movimientos. Aún no hay importes verificados
con los que autorizar una corrección del viaje.

## Validación

- 26 pruebas: resumen, refresco y servicio de Rendimiento.
- 22 pruebas del paquete de liquidación, incluidas captura, webhook,
  reintento, idempotencia y exclusión de efectivo.
- `npx tsc --noEmit`: correcto.
- La captura enviada por el usuario muestra `< 1 min` y mantiene pendientes
  los importes que siguen ausentes en AWS.
- Sin publicación, despliegue, captura de pago ni modificación remota.
