# Migración de OTP a AWS End User Messaging Notify

Este documento prepara el reemplazo de Infobip sin cambiar la identidad de los
conductores ni el protocolo de autenticación de la app.

## Arquitectura

```text
DriverApp
  -> Amazon Cognito (genera y valida el OTP)
  -> CustomSMSSender Lambda (descifra el código con KMS)
  -> AWS End User Messaging Notify (entrega la plantilla por SMS)
  -> teléfono +52
```

La app conserva `SignUp`, `ConfirmSignUp`, `USER_AUTH` y `SMS_OTP`. No se migra
ningún usuario y no se reemplazan los JWT de Cognito, AppSync ni S3.

## 0. Requisitos antes de producción

AWS exige estos elementos incluso para el nivel Basic:

1. Página pública de Términos y condiciones con las cláusulas de mensajería.
2. Página pública de Privacidad, enlazada con Términos en ambas direcciones.
3. Correo o teléfono público de soporte.
4. Consentimiento explícito en el flujo antes de enviar el primer OTP. Debe
   mencionar códigos automáticos, posibles tarifas, frecuencia variable y las
   palabras HELP/STOP. Todo punto que pueda iniciar envíos debe quedar cubierto
   por un consentimiento vigente.
5. Registro auditable del consentimiento: fecha, versiones legales, acción
   (alta/login), versión de app e identidad o hash del teléfono. Nunca guardar
   el OTP.

La pantalla actual todavía no contiene todos los enlaces ni conserva ese
registro. Hasta completar este bloque sólo deben hacerse pruebas unitarias y
`DryRun`; una prueba que entregue un SMS real ya cuenta como envío mediante
Notify.

Referencia oficial:
https://docs.aws.amazon.com/sms-voice/latest/userguide/notify-compliance.html

## 1. Crear la configuración Notify Basic

Usar la misma región que el User Pool y la Lambda (`us-east-1` en el entorno
actual).

En la consola de AWS:

1. Abrir **AWS End User Messaging SMS**.
2. Entrar en **Notify configurations** y elegir **Create Notify configuration**.
3. Display name: `GoDeluxe`.
4. Use case: `CODE_VERIFICATION`.
5. Channel: `SMS`.
6. Confirmar que `MX` esté habilitado y no asociar un pool propio.
7. Esperar el estado `ACTIVE`.

Basic normalmente se activa de forma automática. Un nombre comercial puede
quedar en `REQUIRES_VERIFICATION`; en ese caso debe resolverse antes de enviar.

Con AWS CLI, la creación básica equivalente es:

```powershell
aws pinpoint-sms-voice-v2 create-notify-configuration --region us-east-1 --display-name "GoDeluxe" --use-case CODE_VERIFICATION --enabled-channels SMS
```

Guardar el `NotifyConfigurationId` con formato `notify-...`.

Si la configuración muestra `ACCESS_DENIED_CONTACT_SUPPORT`, conservar el
recurso y abrir un caso en AWS Support con ese identificador. No eliminarlo ni
recrearlo, porque hacerlo no resuelve la restricción de acceso de la cuenta.

## 2. Seleccionar una plantilla compatible

Las plantillas de Notify son administradas por AWS y no se pueden editar.
Filtrar una plantilla con estas propiedades:

- canal `SMS`;
- país `MX`;
- idioma `es`;
- acceso `BASIC`;
- estado `ACTIVE`;
- que todas las variables obligatorias proporcionadas por el cliente se
  reduzcan a `code` (o tengan valor predeterminado);
- variable `code` compatible tanto con 6 como con 8 dígitos, incluidos ceros
  iniciales.

```powershell
aws pinpoint-sms-voice-v2 describe-notify-templates --region us-east-1 --filters '[{"Name":"channels","Values":["SMS"]},{"Name":"supported-countries","Values":["MX"]},{"Name":"language-code","Values":["es"]},{"Name":"tier-access","Values":["BASIC"]}]'
```

La plantilla seleccionada para este flujo es
`notify-code-verification-spanish-005`. No usar el ID inglés de los ejemplos
de AWS.

## 3. Pruebas sin costo

### Pruebas unitarias locales

No contactan AWS, no envían mensajes y no tienen costo:

```powershell
Set-Location "C:\Users\Bayz5\Desktop\GO DELUXE\DriverApp\backend-lambdas\cognito-aws-notify-sms"
npm ci
npm test
```

### DryRun de AWS

`DryRun` valida configuración, plantilla, variables, país y límite de gasto,
pero no entrega el SMS ni descuenta del límite de gasto. Revisar primero la
metadata `Variables` devuelta por `describe-notify-templates`: la Lambda entrega
únicamente `{ code }`. Probar ambos tamaños usados por Cognito y los ceros
iniciales:

```powershell
aws pinpoint-sms-voice-v2 send-notify-text-message --region us-east-1 --notify-configuration-id "notify-REEMPLAZAR" --destination-phone-number "+52XXXXXXXXXX" --template-id "notify-code-verification-spanish-005" --template-variables '{"code":"123456"}' --dry-run

aws pinpoint-sms-voice-v2 send-notify-text-message --region us-east-1 --notify-configuration-id "notify-REEMPLAZAR" --destination-phone-number "+52XXXXXXXXXX" --template-id "notify-code-verification-spanish-005" --template-variables '{"code":"12345678"}' --dry-run

aws pinpoint-sms-voice-v2 send-notify-text-message --region us-east-1 --notify-configuration-id "notify-REEMPLAZAR" --destination-phone-number "+52XXXXXXXXXX" --template-id "notify-code-verification-spanish-005" --template-variables '{"code":"012345"}' --dry-run

aws pinpoint-sms-voice-v2 send-notify-text-message --region us-east-1 --notify-configuration-id "notify-REEMPLAZAR" --destination-phone-number "+52XXXXXXXXXX" --template-id "notify-code-verification-spanish-005" --template-variables '{"code":"01234567"}' --dry-run
```

Si uno falla o la plantilla exige otra variable sin valor predeterminado, no se
debe truncar ni transformar el código. Se debe elegir otra plantilla o adaptar la
Lambda de manera explícita.

## 4. Prueba real controlada

Esta etapa empieza únicamente después de completar los requisitos del bloque 0
y probar que la app registra el consentimiento.

La pestaña **Test** de la configuración permite enviar a un teléfono en formato
E.164 (`+52` y diez dígitos). Un SMS real sí genera costo.

También se puede enviar por CLI quitando `--dry-run`:

```powershell
aws pinpoint-sms-voice-v2 send-notify-text-message --region us-east-1 --notify-configuration-id "notify-REEMPLAZAR" --destination-phone-number "+52XXXXXXXXXX" --template-id "notify-code-verification-spanish-005" --template-variables '{"code":"12345678"}'
```

Para 5 personas nuevas, el flujo normal consume al menos 10 mensajes: uno para
confirmar el alta y otro para iniciar sesión. Para 10 personas consume al menos
20 mensajes, sin contar reenvíos.

Con la tarifa Notify inicial vigente de USD 0.045 por mensaje, la parte Notify
sería aproximadamente USD 0.45 para 5 altas o USD 0.90 para 10 altas, más el
costo variable del canal SMS hacia México. Si sólo se prueba un login por
persona, la parte Notify sería USD 0.225 o USD 0.45, respectivamente.

Notify no tiene una bolsa gratuita de SMS reales. AWS cobra por consumo en la
factura mensual; no se recarga saldo. La tarifa se compone del cargo Notify más
el transporte a México. Configurar un **enforced spend limit** bajo antes de la
prueba; AWS permite un mínimo de USD 1. Al llegar al límite, deja de enviar.

Referencias:

- https://docs.aws.amazon.com/sms-voice/latest/userguide/notify-send-messages.html
- https://docs.aws.amazon.com/sms-voice/latest/userguide/notify-spend-limits.html
- https://aws.amazon.com/end-user-messaging/pricing/

## 5. Rol IAM de la Lambda

Conservar los permisos actuales para CloudWatch Logs y `kms:Decrypt`. Sustituir
el acceso a SSM/Infobip por este permiso, restringido a la configuración real:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SendOtpWithNotify",
      "Effect": "Allow",
      "Action": "sms-voice:SendNotifyTextMessage",
      "Resource": "arn:aws:sms-voice:us-east-1:ID-DE-CUENTA:notify-configuration/notify-REEMPLAZAR"
    },
    {
      "Sid": "DecryptCognitoOtp",
      "Effect": "Allow",
      "Action": "kms:Decrypt",
      "Resource": "ARN-DE-LA-CLAVE-KMS-DE-COGNITO"
    }
  ]
}
```

El SDK usa el rol temporal de Lambda; no hay API key ni secreto de Notify.

## 6. Empaquetar y desplegar la Lambda

```powershell
Set-Location "C:\Users\Bayz5\Desktop\GO DELUXE\DriverApp\backend-lambdas\cognito-aws-notify-sms"
npm ci
npm test
npm prune --omit=dev
```

Crear un ZIP que deje `index.mjs`, los módulos fuente, `package.json` y
`node_modules` en la raíz. Configurar:

- Runtime: Node.js 24.x.
- Handler: `index.handler`.
- Timeout sugerido: 15 segundos.
- `AWS_NOTIFY_CONFIGURATION_ID=notify-...`.
- `AWS_NOTIFY_TEMPLATE_ID=notify-code-verification-spanish-005`.
- `COGNITO_KMS_KEY_ARN=<ARN actual>`.
- `AWS_NOTIFY_ALLOWED_DESTINATIONS=+52XXXXXXXXXX,+52YYYYYYYYYY` durante QA.
- `AWS_NOTIFY_TTL_SECONDS=120` (opcional).

El valor predeterminado de Cognito para una sesión de desafío es tres minutos.
Antes de aumentar el TTL, consultar `AuthSessionValidity` en el App Client real;
el TTL de entrega nunca debe ser mayor que la vigencia efectiva del desafío.

La allowlist es obligatoria en el código para evitar que un App Client público
genere cargos durante QA. Incluir sólo los 5–10 números que dieron
consentimiento. El valor `*` abre el envío a cualquier móvil mexicano y debe
usarse únicamente después de completar compliance, monitoreo y controles de
abuso. Un User Pool separado para QA ofrece un aislamiento todavía mejor.

Crear una Lambda nueva facilita el rollback. Dar permiso de invocación a
`cognito-idp.amazonaws.com` limitado al ARN del User Pool.

## 7. Conectar Cognito

En el User Pool actual:

1. Abrir **Extensions / Lambda triggers**.
2. En **Custom SMS sender**, seleccionar la Lambda nueva.
3. Conservar la clave KMS actual.
4. Guardar sin modificar los factores `USER_AUTH` y `SMS_OTP`.

Evitar un `update-user-pool` parcial por CLI: Cognito puede restablecer campos
omitidos. La consola es la opción más segura para este cambio puntual.

La Lambda rechaza intencionalmente `CustomSMSSender_AdminCreateUser`, porque ese
evento contiene una contraseña temporal y no un OTP compatible con la plantilla
de verificación. No usar `AdminCreateUser` con entrega SMS mientras esta Lambda
sea el Custom SMS Sender del pool.

## 8. Prueba integral desde DriverApp

Probar en este orden, observando CloudWatch y sin registrar teléfono ni código:

1. Alta nueva: recibe el código de confirmación de 6 a 8 dígitos.
2. Segundo OTP: inicia sesión con 8 dígitos.
3. Reenvío: respeta la espera de 60 segundos.
4. Login de un `Provider` existente.
5. Confirmar que una sesión anterior se reemplaza como antes.

## Límites de Basic relevantes para QA

- 200 mensajes diarios por configuración.
- 1 mensaje por segundo.
- 10 mensajes diarios como máximo al mismo destino, también a nivel cuenta.
- SMS Protect obligatorio.

El alta usa dos mensajes por persona. Evitar reenvíos innecesarios para no
agotar el límite de diez mensajes por teléfono.

## Rollback

No eliminar la Lambda Infobip hasta completar las pruebas. Si Notify falla,
volver a seleccionar temporalmente el Custom SMS Sender anterior en Cognito.
No hay que revertir cuentas, usuarios ni datos.

## Documentación oficial

- Notify: https://docs.aws.amazon.com/sms-voice/latest/userguide/notify.html
- Inicio rápido: https://docs.aws.amazon.com/sms-voice/latest/userguide/notify-getting-started.html
- Países: https://docs.aws.amazon.com/sms-voice/latest/userguide/notify-countries.html
- Plantillas: https://docs.aws.amazon.com/sms-voice/latest/userguide/notify-templates.html
- Cuotas: https://docs.aws.amazon.com/sms-voice/latest/userguide/notify-quotas.html
- Custom SMS Sender: https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-custom-sms-sender.html
