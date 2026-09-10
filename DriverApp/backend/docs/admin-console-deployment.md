# Desplegar las rutas administrativas desde AWS Console

**Corrección vigente:** si la pila quedó en `UPDATE_ROLLBACK_FAILED` por tamaño de políticas IAM,
seguir primero [admin-iam-recovery.md](admin-iam-recovery.md). Usar el YAML terminado en `-iam-fix.yaml`,
que reutiliza el ZIP original y agrega tres políticas administradas. La plantilla anterior sin ese sufijo queda sustituida.

Stack existente: `godeluxe-driver-sandbox`. Región: `us-east-1`.
Bucket de artefactos creado por el propietario: `godeluxe-cfn-artifacts-699167785952`.

El paquete está en:

```text
C:\Users\Bayz5\Desktop\GO DELUXE\DriverApp\backend\dist\admin-driver-approval
```

## 1. Subir el ZIP a S3

1. Abrir el bucket de artefactos.
2. Crear la carpeta `godeluxe-driver-backend` y entrar.
3. Dentro crear la carpeta `releases` y entrar.
4. Pulsar **Cargar → Agregar archivos** y seleccionar el ZIP de esta entrega.
5. Pulsar **Cargar** y esperar éxito. No extraer el ZIP.

El destino requerido es:

```text
s3://godeluxe-cfn-artifacts-699167785952/godeluxe-driver-backend/releases/<nombre-del-zip>
```

Los nombres exactos y las huellas SHA-256 aparecen en el archivo de manifiesto junto al ZIP.
No hace falta subir el manifiesto ni los informes a S3.

## 2. Actualizar CloudFormation

1. CloudFormation → Pilas → `godeluxe-driver-sandbox` → **Actualizar**.
2. **Reemplazar plantilla actual → Cargar un archivo de plantilla**.
3. Seleccionar `godeluxe-driver-backend-console-<hash>.yaml` de la misma carpeta de entrega.
4. Mantener todos los parámetros previos, incluido el bucket de documentos y las opciones de Stripe.
5. Configurar los tres parámetros nuevos de autorización según la sección siguiente.
6. Conservar las opciones de pila existentes y reconocer los permisos IAM cuando AWS lo solicite.
7. Revisar el conjunto de cambios antes de ejecutarlo.

Esta plantilla ya tiene CodeUri de S3. No se carga la plantilla fuente `backend/template.yaml` ni `.aws-sam/build/template.yaml`.
CloudFormation puede gestionar la carga de este pequeño YAML desde el formulario; el ZIP sí debe estar previamente en S3.

## 3. Parámetros Cognito del panel

| Parámetro nuevo | Valor |
|---|---|
| AdminCognitoIssuer | Issuer del User Pool que emite el JWT del panel. Vacío usa el CognitoIssuer existente |
| AdminAppClientId | App client ID del panel. Vacío usa DriverAppClientId |
| AdminGroupName | `DRIVER_REVIEWERS` |

El issuer tiene formato `https://cognito-idp.us-east-1.amazonaws.com/<UserPoolId>`.
Son identificadores públicos de configuración, no contraseñas ni claves de API.
Si el panel usa otro User Pool/app client, completar ambos valores reales antes de ejecutar la actualización.
Mantener los campos vacíos solo cuando el administrador se autentique con el mismo issuer y client ya configurados.

En Cognito → User Pool del panel → Grupos:

1. Crear `DRIVER_REVIEWERS` si no existe.
2. Agregar únicamente las cuentas autorizadas para revisar conductores. No se necesita asignar un rol IAM al grupo.
3. Cerrar y volver a iniciar sesión para obtener un JWT nuevo con `cognito:groups`.

El paquete no crea usuarios, no agrega conductores a grupos y no acepta `custom:role` para conceder acceso.

## 4. Qué debe cambiar

La comparación con el artefacto anterior muestra cambios declarados solamente en `DriverApi` y `DriverApiFunction`.
CloudFormation/SAM también puede mostrar los permisos de invocación generados para las ocho rutas y el rol IAM de la Lambda.
Las tablas, claves, buckets y parámetros existentes quedan iguales en la comparación local.
El CodeUri global conserva exactamente el valor proporcionado por el propietario:

```text
s3://godeluxe048f98d0a48e49a39fdb719ef4f9173f0bce8-dev/godeluxe-driver-backend/releases/godeluxe-driver-backend-2b32cfadaedddea7.zip
```

Únicamente DriverApiFunction tiene un CodeUri explícito apuntando al nuevo ZIP.
El nuevo ZIP contiene el backend actual del workspace, incluidas sus modificaciones previas; no se sustituyeron por versiones antiguas los archivos locales.
El informe `RECURSOS-REVISADOS.json` compara la plantilla previa guardada en el proyecto, no una lectura en vivo de AWS.
Si el Change Set muestra eliminación/reemplazo de tablas, buckets o cambios fuera de este alcance, revisar esa diferencia antes de ejecutarlo.

## 5. Verificación tras actualizar

1. Esperar `UPDATE_COMPLETE`.
2. Salidas de CloudFormation → copiar `DriverApiUrl`.
3. API Gateway → `godeluxe-driver-sandbox` → Rutas: comprobar las ocho rutas `/admin/drivers`.
4. Desde el servidor PHP del panel, probar `GET <DriverApiUrl>/admin/drivers?status=PENDING_APPROVAL&limit=25` con JWT del revisor.
5. Confirmar que un JWT sin el grupo recibe 403 y una solicitud sin JWT recibe 401.
6. Abrir un expediente y los cuatro documentos. Aprobar solo cuando un revisor haya comprobado los documentos reales.

El contrato para el desarrollador está en `docs/admin-driver-approval-api.md` en la raíz del repositorio.
PHP debe reemplazar sus llamadas antiguas a updateProvider/AppSync por estas rutas protegidas.
Esta entrega no modifica permisos heredados del AppSync compartido; retirar el uso anterior desde el panel forma parte de su integración.
No se ha desplegado ni aprobado ningún conductor durante la preparación del paquete.

Referencias: [Empaquetado SAM](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-package.html),
[Revisar un Change Set](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-changesets-view.html).
