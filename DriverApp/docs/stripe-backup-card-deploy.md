# Actualización sandbox: tarjeta de respaldo nativa

## Diagnóstico observado el 4 de septiembre de 2026

El API configurado por DriverApp es
`https://jx27evwp34.execute-api.us-east-1.amazonaws.com`.
Las solicitudes vacías, sin JWT ni sesión del conductor, devolvieron:

| Ruta POST | HTTP | Respuesta |
| --- | --- | --- |
| `/driver/wallet/backup-method/setup-intent` | 404 | Not Found |
| `/driver/wallet/backup-method/setup-confirm` | 404 | Not Found |
| `/driver/wallet/backup-method-link` | 401 | Unauthorized |
| `/driver/wallet/connect-session` | 401 | Unauthorized |

Las dos rutas nativas faltan en el API publicado. La solicitud de SetupIntent
falla antes de presentar el formulario de tarjeta. El estado Restricted de la
cuenta Connect es independiente de este 404.

## Artefactos preparados

- [ZIP del backend](../backend/dist/godeluxe-driver-backend-9d508ced1ca9ddd3.zip)
- [Plantilla de CloudFormation](../backend/dist/godeluxe-driver-backend-console-9d508ced1ca9ddd3.yaml)
- [Manifiesto y hashes](../backend/dist/godeluxe-driver-backend-manifest-9d508ced1ca9ddd3.json)
- [APK Android compilado](../android/app/build/outputs/apk/release/app-release.apk)

El ZIP parte del paquete local anterior `a34ad2aaddb29828` y sustituye
únicamente `src/contracts.js`, `src/router.js`, `src/service.js` y
`src/adapters/stripe-connect.js`. Se comprobó la importación de todos sus
handlers. La plantilla agrega las dos rutas POST bajo el autorizador JWT
existente y cambia la referencia al ZIP. La referencia global al ZIP actualiza
el código de las funciones existentes del stack.

La comparación se hizo contra el artefacto local anterior. No se pudo leer
el código ni la plantilla actuales desde AWS: este entorno no tiene
credenciales AWS configuradas y la conexión del navegador falló.
Por ello, el Change Set debe revisarse antes de ejecutarlo.

## Aplicación desde AWS Console

1. En **S3**, región **us-east-1**, abre el bucket
   `cf-templates-140eheh9ed40w-us-east-1`. Sube el ZIP a la carpeta
   `godeluxe-driver-backend/releases/`. La clave completa debe ser
   `godeluxe-driver-backend/releases/godeluxe-driver-backend-9d508ced1ca9ddd3.zip`.
2. En **CloudFormation**, selecciona el stack cuyo output `DriverApiUrl`
   corresponde al API `jx27evwp34`. Crea un Change Set para el stack actual,
   reemplaza la plantilla y elige el YAML preparado arriba.
3. Conserva los valores actuales de todos los parámetros, incluyendo los
   ocultos con **Use existing value** y `FinancialLedgerCutoverAt`.
   No cambies claves, tablas, región ni fecha de corte para esta actualización.
4. Revisa el Change Set: se esperan las dos rutas nuevas, sus permisos de
   invocación y actualizaciones del código Lambda/API. Si aparecen cambios
   adicionales o reemplazos de tablas, revisa la diferencia con la plantilla
   desplegada antes de continuar. Ejecuta el conjunto revisado y espera
   `UPDATE_COMPLETE`.

Este procedimiento usa la [creación de Change Sets de AWS](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-changesets-create.html).
La opción para conservar parámetros ocultos se describe en la
[actualización de stacks](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-direct.html).

## Comprobación posterior

Las dos rutas nuevas deben devolver **401**, en lugar de 404, al consultarlas
sin autenticación. Esto confirma que están publicadas y protegidas; todavía
no demuestra el registro de una tarjeta.

En el APK actualizado, abre Wallet → Agregar tarjeta de respaldo → aceptar
consentimiento. Debe aparecer PaymentSheet. Cancélalo para verificar que no
marca la tarjeta como activa. Después prueba el registro en sandbox y la
autenticación bancaria; comprueba SetupIntent `succeeded`, marca/últimos cuatro
dígitos en Wallet y ausencia de un cargo.

Validación local realizada: 66 pruebas móviles, 32 pruebas de backend
relevantes, TypeScript y compilación Android correctos. La prueba de registro
contra Stripe y la compilación iOS siguen pendientes. Los artefactos anteriores
se conservaron. Este paquete no se ha subido ni desplegado.
