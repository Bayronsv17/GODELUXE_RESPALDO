# Actualizar el webhook de Wallet conservando su URL

Destino: Lambda `goDeluxe-stripe-wallet-manager`, cuenta `699167785952`,
región `us-east-1`. Handler `index.handler`, runtime Node.js 20 o 22.
URL sin cambios: `/wallet/stripe-webhook` en API `3mj8ut1rve`.

## Qué corrige

La URL antigua consultaba `Order-ighbnatywjdc3jucff2n4suz7u-dev` y podía
crear una fila incompleta antes de buscar el conductor. Ahora valida la firma,
modo de prueba y PaymentIntent consultado en Stripe, y usa la tabla actual.
Reutiliza las reglas de `capturedTripSettlement.ts` mediante un adaptador
DynamoDB. Las escrituras exigen que la orden exista y que su estado financiero
no haya cambiado. La captura ya registrada responde `200` sin otra escritura.
El stream y el proyector actuales siguen siendo responsables del saldo.

Este paquete sustituye el procesamiento del webhook. Las otras rutas de la
Lambda y el programador anterior conservan su código; este despliegue NO los
migra ni los desactiva. No se debe conectar ese programador a los saldos actuales.

## 1. Preparar AWS antes de subir el ZIP

1. En Lambda, descargar el paquete actualmente desplegado como respaldo.
2. En IAM > Roles > `goDeluxe-stripe-wallet-manager-role-ew8fdeot` > Permisos >
   Agregar permisos > Crear política insertada > JSON, pegar
   `canonical-webhook-iam-policy.json` y guardar como `GoDeluxeCanonicalOrderCapture`.
   No reemplazar las políticas de las demás rutas.
3. En Lambda > Configuración > Variables de entorno, agregar:

| Clave | Valor |
| --- | --- |
| `CANONICAL_ORDER_TABLE_NAME` | `Order-bwznmbq45bblhaljf6leiginbi-NONE` |
| `STRIPE_EXPECTED_LIVEMODE` | `false` |
| `TRIP_SETTLEMENT_CUTOVER_AT` | Copiar el instante UTC real del corte financiero vigente, según el paso siguiente. |

Para obtener el corte: CloudFormation > stack `godeluxe-driver-sandbox` >
Parámetros > `FinancialLedgerCutoverAt`. También se puede leer en Recursos >
`DriverFinancialProjectionFunction` > Lambda > Variables de entorno >
`FINANCIAL_LEDGER_CUTOVER_AT`. Copiar ese valor exacto, no la fecha de hoy ni una
fecha inventada. Debe ser anterior a la creación de la orden que se verificará.
Si el parámetro falta, no desplegar todavía: falta confirmar el corte vigente.

Conservar las seis variables `API_GODELUXE_*` de las otras rutas. El webhook
usa exclusivamente `CANONICAL_ORDER_TABLE_NAME`; no usa API key de AppSync.
Conservar una clave Stripe de la cuenta de prueba y el secreto correspondiente
a ESTE destino, ya rotados si se expusieron. No incluirlos en capturas.

## 2. Subir

En Lambda > Código > Cargar desde > Archivo .zip, subir
`stripe-wallet-canonical-webhook.zip` de esta carpeta y guardar.
Confirmar `index.handler` y esperar actualización exitosa.
No subir `stripe-wallet-sandbox.zip`, que es el artefacto anterior.
El ZIP nuevo contiene en la raíz:

```text
index.js
canonical-webhook.js
captured-trip-settlement.cjs
security.js
performance-helpers.js
```

No contiene credenciales ni depende de Metro/APK. Los módulos AWS DynamoDB/SSM
son los incluidos en el runtime de Lambda, como en el paquete anterior.

## 3. Verificar el evento de esta investigación

En Stripe conservar/activar el destino `godeluxe-driver-wallet`, misma URL y
secreto correspondiente. Reenviar `evt_3UDgLJ0VObZo6PE01kIa5l6E`.
Para la orden ya capturada, el resultado esperado es HTTP `200` con
`received: true`, `managed: true`, `settled: true`, `replayed: true`.
Comprobar que la orden actual conserva `CAPTURED`, 8100/972/7128 centavos,
que no aparece un segundo crédito y que no cambia el saldo por este reenvío.
El saldo observado fue 33264 centavos; puede variar por otros viajes/retiros.
Los errores históricos de Stripe no desaparecen: evaluar el intento nuevo.

Si responde `503`, revisar el código de error y CloudWatch. No editar saldos
ni añadir carId al registro incompleto antiguo. Un fallo de IAM/configuración
o una orden inexistente no se confirma como procesado.

## Alcance de eventos

El destino admite los cinco eventos anteriores: `payment_intent.succeeded`,
`payment_intent.amount_capturable_updated`, `payment_intent.canceled`,
`payment_intent.payment_failed`, `charge.succeeded`. Todos consultan el estado
actual del PaymentIntent; solo una captura confirmada puede conciliar importes.
Una autorización sin captura devuelve `settled: false` y no genera créditos.
Los demás eventos devuelven `ignored`; mantener los destinos actuales de
reembolsos, disputas y Connect. Este ZIP no implementa esos flujos ni demuestra
transferencia/payout bancario. Reembolsos/disputas ya reflejados en la orden
no se revierten con un evento de captura tardío.

## Reproducir localmente

Desde esta carpeta:

```powershell
node build-canonical-webhook.cjs
node --test *.test.js
node --test ../../backend/payment-settlement/test/settlement.test.mjs
Compress-Archive -Path dist/canonical-webhook/* -DestinationPath stripe-wallet-canonical-webhook.zip -Force
```

El compilador se lee de `.main-security/node_modules/esbuild`, sin modificar
esa copia. La fuente TypeScript compartida se transforma a CommonJS dentro
del paquete; no hay una segunda receta de cálculo en el webhook.

Rollback: conservar la política y nuevas variables es inocuo para el paquete
anterior, pero restaurar ese ZIP reactiva el fallo original del webhook.
Si hace falta detener entregas durante la reversión, desactivar temporalmente
solo este destino en Stripe; no borrar tablas ni restaurar saldos a mano.
