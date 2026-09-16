# Vinculación bancaria: recuperación de la ruta

Verificado el 15 de septiembre de 2026 en `us-east-1`.

La API `jx27evwp34` devolvía `404 {"message":"Not Found"}` al recibir
`POST /driver/wallet/bank-account`. La Lambda desplegada ya contenía el router,
contrato, servicio y adaptador bancario del código local. Faltaba publicar la ruta.

Se aplicó el Change Set `driver-wallet-bank-account-20260915` al stack
`godeluxe-driver-sandbox`, usando su plantilla original obtenida desde AWS.
El único cambio de plantilla añadió el evento `WalletBankAccount` existente en
`backend/template.yaml`. CloudFormation mostró exactamente dos cambios:

- Modificar `DriverApi`, sin reemplazo.
- Añadir `DriverApiFunctionWalletBankAccountPermission`.

Se conservaron los 40 parámetros y todas las referencias de código desplegadas.
El stack terminó en `UPDATE_COMPLETE`.

## Verificación

- Ruta creada: `p5uq1u7`; integración: `hzef768`.
- Autorización JWT con el mismo autorizador Cognito de la billetera: `wzfidp`.
- Integración a `godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W`.
- Permiso Lambda limitado a la ruta POST bancaria de esta API.
- SHA-256 del código Lambda antes y después, en base64:
  `vI/ZcoiM6XmZZVrPp+gOI5afv71e7Qzc1surArOtIN8=`.
- La consulta sin credenciales pasó de 404 a 401 con `WWW-Authenticate: Bearer`.
- Las 21 pruebas de `test/stripe-connect.test.js` pasaron; también pasó la prueba
  de servicio `attachBankAccount creates account with provider.id and attaches CLABE`.

Esto verifica la corrección del enrutamiento. Falta repetir la vinculación desde
la sesión autenticada del conductor para confirmar la respuesta de Stripe.
No se envió una CLABE ni se aceptaron términos mediante estas comprobaciones.
El cambio no necesita reinstalar el APK.

## Evidencia local

- `.verification/bank-account-route/evidence.json`: inspección final.
- `.verification/bank-account-route/change-set-review.xml`: cambios revisados.
- `.verification/bank-account-route/deployed-template.yaml`: plantilla anterior.
- `dist/bank-account-route/template.yaml`: plantilla aplicada.

`scripts/inspect-bank-account-route.mjs` realiza la inspección de solo lectura.
`scripts/deploy-bank-account-route.mjs` conserva las operaciones usadas para este
Change Set específico. No reutilizar sus modos de escritura para otro despliegue
sin renovar la plantilla de referencia y revisar el nuevo alcance.
