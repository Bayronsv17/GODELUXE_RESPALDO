# Stripe Connect y depósitos del conductor

## Arquitectura canónica

`DriverApp` usa únicamente `DRIVER_API_URL`. El teléfono nunca recibe la clave
secreta de Stripe ni mueve dinero directamente.

```text
DriverApp
  -> POST /driver/wallet/connect-session
  -> Stripe AccountSession efimera
  -> ConnectAccountOnboarding (WebView administrado por el SDK oficial)
  -> GET /driver/wallet?refreshStripe=true al cerrar

Order CAPTURED
  -> DriverFinancialProjectionFunction
  -> saldo interno idempotente
  -> DriverWeeklyPayoutFunction (lunes)
  -> Stripe Transfer idempotente
  -> payout bancario automático administrado por Stripe
```

`backend-lambdas/stripe-wallet` es implementación legacy. No se debe volver a
conectar la app a ese endpoint ni ejecutar transferencias manuales paralelas.

## Parámetros obligatorios del stack

El stack se debe actualizar expresamente con:

- `EnableStripeConnect=true`
- `StripeSecretArn=<ARN del secreto sandbox en us-east-1>`
- `StripeConnectWebhookSecretArn=<ARN del whsec de esta destination Connect>`
- `StripeExpectedLivemode=false` para sandbox
- `StripeOnboardingReturnOrigins=<origen HTTPS exacto de DriverApiUrl>`
- `WeeklyPayoutSchedule=cron(0 9 ? * MON *)`, lunes 02:00 en America/Chihuahua
- `CashDebtLimitCents=50000` para bloquear efectivo exactamente desde -$500.00 MXN
- `LegacyWalletCutoverConfirmed=true` solo después de apagar el worker legacy y conciliar sus saldos
- `FinancialLedgerCutoverAt=<fecha UTC exacta del despliegue>` para que las Orders anteriores queden archivadas

El alta financiera tiene dos requisitos independientes. El conductor completa
Stripe Connect para recibir transferencias y registra una tarjeta de respaldo
mediante el `PaymentSheet` nativo de Stripe en modo `setup` (SetupIntent),
mostrado dentro de DriverApp. El formulario de tarjeta lo renderiza el SDK de
Stripe; el número completo y el CVC nunca pasan por la app ni por nuestro
backend. El segundo flujo no crea un PaymentIntent ni realiza un cobro. El
backend conserva solo los IDs de Stripe y un resumen no sensible de la tarjeta.
Sin ambos requisitos activos, el conductor no puede ponerse disponible ni
aceptar viajes.

Para el API sandbox configurado el 4 de septiembre de 2026, el origen observado
es:

```text
https://jx27evwp34.execute-api.us-east-1.amazonaws.com
```

Confirma el output actual de CloudFormation antes de usarlo; no copies una URL
de otra región ni la antigua `STRIPE_PAYMENTS_API_URL`.

El secreto de Secrets Manager puede ser el valor `sk_test_...` directamente o
un JSON con esta forma:

```json
{
  "STRIPE_SECRET_KEY": "valor administrado fuera del repositorio"
}
```

No pegues ese valor en `.env`, CloudFormation, el APK, logs, documentación ni
mensajes. `StripeSecretArn` contiene el ARN, no la clave.

Configura `StripeConnectWebhookUrl` en Stripe como destination de **eventos de
cuentas conectadas** y suscribe únicamente `account.updated`. Su `whsec_...` es
propio de ese endpoint y se guarda en el secreto indicado por
`StripeConnectWebhookSecretArn`. El webhook valida raw body, múltiples firmas,
ventana de cinco minutos, modo test/live e identidad `driver_sub`; después
reconsulta la cuenta para que un evento fuera de orden no revierta su estado.
Los payloads con KYC no se guardan: solo IDs, modo, fecha y hash SHA-256.

Las cuentas y los Account Links se crean con Accounts v2, JSON y una versión
Stripe fijada explícitamente. La cuenta usa configuración `recipient`, Dashboard
Express y solicita `stripe_balance.stripe_transfers`; Stripe solicita también
la capacidad bancaria `payouts`. Balance, cuentas bancarias, Transfers y
Payouts continúan en sus endpoints v1 compatibles con IDs `acct_...` creados
por v2. Stripe emite además el snapshot v1 `account.updated` para estas cuentas,
por lo que la destination actual sigue siendo válida durante esta migración
híbrida. Una futura destination de eventos thin v2 debe usar alcance **Tu
cuenta** y no reemplazarse sin rotar y desplegar su propio secreto de firma.

La clave debe pertenecer a la misma cuenta Stripe y al mismo modo sandbox que
crea y captura los PaymentIntents del pasajero. Una cuenta `acct_...` creada con
otra plataforma o en live no se reutiliza en sandbox; esa discrepancia se
reconcilia de forma controlada y nunca borrando IDs automáticamente.

El flujo movil principal no monta un Account Link dentro de un WebView
generico. El backend crea una `/v1/account_sessions` limitada exclusivamente a
`account_onboarding`; el SDK oficial administra su WebView, autenticacion,
documentos y renovacion de `client_secret`. Cada secreto de sesion se entrega
solo al conductor autenticado y nunca se escribe en DynamoDB, logs o cache.

## Registro nativo de tarjeta de respaldo

Wallet muestra el consentimiento y entrega callbacks a `BackupCardSetup`.
Este componente concentra la inicialización de Stripe, PaymentSheet y el
regreso de autenticación bancaria mediante `handleURLCallback`, siguiendo la
[integración móvil de Stripe](https://docs.stripe.com/payments/accept-a-payment?payment-ui=mobile&platform=react-native).
El enlace de regreso no se guarda ni se envía al backend. En iOS,
`AppDelegate` lo reenvía a `RCTLinkingManager`.

`POST /driver/wallet/backup-method/setup-intent` requiere consentimiento y
sesión de dispositivo. El secreto permanece en memoria dentro del componente;
la confirmación en `/driver/wallet/backup-method/setup-confirm` acepta solo el
ID `seti_...` original y la clave idempotente. Rechaza un `client_secret`
disfrazado de ID. La tarjeta se muestra activa solo tras verificar el estado
en el servidor. Cancelar o recibir una respuesta tardía no confirma el registro.

Para validar este registro en sandbox con un APK y backend actualizados:

1. Abre Wallet, toca **Agregar tarjeta de respaldo** y acepta el consentimiento.
2. Cancela el formulario y comprueba que la tarjeta sigue sin configurar.
3. Repite con una tarjeta de prueba de Stripe que requiera autenticación; al
   regresar debe completarse la verificación sin abrir otro formulario.
4. Confirma que Wallet muestra únicamente marca y últimos cuatro dígitos y
   que Stripe muestra el SetupIntent en `succeeded`, sin crear un cargo.

Las pruebas unitarias simulan el SDK. Una compilación correcta no demuestra
este recorrido en Stripe ni la autenticación en iOS.

## Comportamiento financiero

- Al completar un viaje CASH, la Order, el movimiento `CASH_COMMISSION`, el
  aumento de deuda y su auditoría se guardan en la misma transacción.
- Con saldo neto mayor a -$500.00 MXN se permiten viajes CASH y CARD. Al llegar
  exactamente al límite se excluyen ofertas CASH en listado y push, y el
  servidor vuelve a bloquearlas al reclamar. Los viajes CARD siguen activos.
- En el corte semanal, las ganancias CARD compensan primero la deuda CASH. Si
  no alcanzan, el remanente pasa al siguiente ciclo. La tarjeta de respaldo se
  registra, pero esta entrega no hace cargos automáticos contra ella.
- Solo una Order `COMPLETED` con evidencia canónica `paymentStatus=CAPTURED`,
  PaymentIntent y montos enteros coherentes acredita el saldo del conductor.
- V1 liquida únicamente MXN. Una Order de otra moneda se bloquea para revisión
  y nunca se convierte ni se etiqueta como MXN por inferencia.
- El worker del lunes vuelve a consultar Stripe Accounts v2 y solo reserva
  saldo cuando las capacidades recipient `stripe_transfers` y `payouts` están
  activas.
- Cada ejecución procesa páginas acotadas y guarda dos cursores internos. La
  ventana horaria del lunes continúa desde esos cursores para que una tabla
  grande no repita siempre el mismo prefijo ni prive a conductores posteriores;
  el ID semanal impide más de una transferencia por conductor y fecha.
- Un reconciliador horario recorre de forma acotada las Orders históricas y
  actuales con estado financiero relevante: captura, reembolso, disputa y
  comisión CASH. El mismo ID de posición que usa el stream vuelve el backfill
  idempotente; así una captura anterior al despliegue o un registro descartado
  no pierde el crédito ni conserva dinero que ya fue revertido.
- Cada PaymentIntent mantiene una posición reconocida del conductor. Un
  reembolso reduce esa posición; una disputa retiene proporcionalmente la parte
  cuestionada y solo la libera si termina `DISPUTE_WON`. Los cambios de estado,
  el ajuste de saldo y la auditoría se confirman en una sola transacción. Si el
  saldo ya salió hacia Stripe, el débito puede dejar un saldo interno negativo
  que se compensa con ganancias futuras y no vuelve a ser pagable por error.
- Antes de reservar, compensa de forma idempotente las comisiones pendientes de
  viajes en efectivo contra las ganancias por tarjeta. Por eso el monto enviado
  coincide con el saldo general visible; una deuda nunca se ignora al transferir.
- Reserva Payout, movimiento, débito de saldo y auditoría en una sola
  transacción de DynamoDB.
- La transferencia usa una clave Stripe estable derivada del Payout. Un retry
  inmediato recupera la misma transferencia. Además, cada transferencia lleva
  un `transfer_group` único: antes de cualquier retry el worker consulta Stripe
  por ese grupo, incluso si la clave idempotente ya superó su ventana de 24
  horas. Un resultado ambiguo nunca crea una segunda transferencia a ciegas.
- El stack no reserva concurrencia de Lambda porque la cuota sandbox debe
  conservar al menos diez ejecuciones sin reservar. La exclusión mutua se
  sostiene con condiciones DynamoDB, IDs semanales y claves idempotentes de
  Stripe; ejecuciones superpuestas no pueden crear un segundo pago lógico.
- Solicitar la capacidad `stripe_transfers` en Accounts v2 solicita también la
  capacidad de payouts bancarios. El lote interno se libera los lunes; la
  disponibilidad y llegada final dependen de los tiempos de Stripe y del banco.
- Si no se puede confirmar la transferencia, el Payout queda `PENDING` y
  Lambda reintenta la invocación asíncrona y, al agotar los intentos, guarda el
  fallo en la cola SQS expuesta por `WeeklyPayoutFailureQueueUrl`. EventBridge
  conserva por separado sus reintentos de entrega al target. Nunca se marca
  pagado por inferencia.
- La pestaña Depósitos consulta payouts reales de la cuenta conectada. Un
  Transfer `IN_TRANSIT` no se presenta como depósito bancario `PAID`.

## Validación sandbox obligatoria

Para el corte sandbox autorizado el 4 de septiembre de 2026, las 8 filas de
saldo y 33 movimientos legacy son datos de prueba y no se migran. Se conservan
en sus tablas originales como evidencia; el wallet canónico inicia en cero. El
valor de `FinancialLedgerCutoverAt` debe ser el instante UTC confirmado del
corte. Todas las Orders con `createdAt` anterior quedan fuera de ofertas, push,
claim, proyección por stream y reconciliación, aunque se modifiquen después.

1. Antes de habilitar el worker nuevo, confirma que la regla EventBridge de
   `goDeluxe-stripe-wallet-manager` legacy no puede procesar el mismo ledger.
   Mantener dos workers sobre el mismo saldo crea riesgo de pago doble.
2. Compara los saldos de `DriverBalance` legacy con `DriverBalanceTable` del
   stack canónico. Si hay importes históricos, prepara una conciliación con IDs
   de movimientos; no copies solo el total ni lo marques pagado.
3. Confirma que CloudFormation terminó correctamente y que el output
   `StripeConnectConfigured` vale `true`.
4. En Lambda, confirma solo los nombres de variables y permisos; no imprimas el
   secreto. Deben existir `STRIPE_SECRET_ARN` y
   `STRIPE_ONBOARDING_RETURN_ORIGINS`.
5. Abre Wallet con un conductor aprobado y toca Vincular cuenta.
6. Confirma que el onboarding se muestra dentro de la superficie administrada
   por el SDK de Stripe y que volver a la app actualiza el estado desde Stripe.
7. Toca Agregar tarjeta de respaldo, acepta el consentimiento y confirma que
   PaymentSheet muestra el formulario dentro de la app. Una autenticación
   adicional 3DS puede usar una pantalla temporal del sistema controlada por
   Stripe; no se debe sustituir por un WebView genérico.
8. Completa una cuenta Express de prueba y confirma que las capacidades
   recipient `stripe_transfers` y `payouts` estén activas.
9. Ejecuta un viaje sandbox real con tarjeta: PaymentIntent, captura, Order
   `CAPTURED`, movimiento único y saldo correcto.
9. Invoca el worker de payout en sandbox o espera su programación. Conserva el
   ID de Payout y confirma una sola transferencia `tr_...` por ese ID.
10. Confirma en Stripe el payout bancario de prueba y que la app muestra su
   estado real.
11. Repite el mismo evento y la misma ejecución para comprobar idempotencia.

Un webhook `2xx`, un modal cerrado o una compilación local no prueban este
recorrido de extremo a extremo.

## Límites de esta entrega

El código local no modifica AWS ni Stripe hasta actualizar el stack. Antes de
un despliegue se debe identificar el stack que posee el API `jx27evwp34`,
revisar sus parámetros actuales, confirmar el secreto sandbox correcto y
guardar un rollback de CloudFormation.
