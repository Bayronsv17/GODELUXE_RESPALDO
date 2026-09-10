# Recuperar godeluxe-driver-sandbox del límite IAM

La captura de AWS muestra `UPDATE_ROLLBACK_FAILED`. El recurso que falló tanto en actualización como en reversión es `DriverApiFunctionRole`.
Motivo: `Maximum policy size of 10240 bytes exceeded`.

## Corrección preparada

La plantilla original de esta entrega usaba una política integrada por tabla. Su expansión SAM supera el límite acumulado con nombres representativos (10 310 caracteres).
La validación inicial no comprobó ese límite; que el Change Set no reemplazara recursos no garantizaba que IAM aceptaría sus políticas.
La corrección sustituye esas políticas integradas por tres políticas administradas, agrupando únicamente declaraciones con los mismos permisos:

- `DriverApiCoreDataPolicy`.
- `DriverApiOperationalDataPolicy`.
- `DriverApiSupportPolicy`.

La equivalencia de acciones y recursos se comprobó tanto en pruebas como después de la transformación SAM oficial.
Cada documento queda por debajo de 6144 caracteres incluso con nombres largos modelados (3637, 4619 y 4563).
El rol conserva su ID lógico, relación con la Lambda y política de confianza. No se crea otra Lambda, API, tabla ni bucket.

El ZIP `godeluxe-driver-backend-0fc3e885c0ac0697.zip` ya subido sigue sirviendo: esta corrección cambia únicamente la plantilla.

## Paso 1: desbloquear la pila en AWS Console

1. CloudFormation en `us-east-1` → pila `godeluxe-driver-sandbox`.
2. **Acciones de pila → Continuar reversión de actualización** (Continue update rollback).
3. En opciones avanzadas, **Recursos que se omitirán**, seleccionar/escribir únicamente `DriverApiFunctionRole`.
4. Mantener el rol de servicio de CloudFormation que estuviera usando la pila. No elegir el rol de ejecución de Lambda como rol de servicio.
5. Continuar y esperar `UPDATE_ROLLBACK_COMPLETE`.

Se omite únicamente el recurso que ya falló durante la reversión, según los eventos compartidos.
Omitirlo no elimina el rol ni repara sus políticas: permite terminar la reversión y deja una diferencia temporal que debe reconciliarse con el paso 2.
No omitir tablas, API, funciones ni otros recursos. Si falla otro recurso, revisar su nuevo motivo antes de continuar.
No borrar políticas IAM manualmente basándose solo en su nombre o número.

## Paso 2: actualizar con la plantilla corregida

Después de `UPDATE_ROLLBACK_COMPLETE`, usar **Actualizar → Reemplazar plantilla → Cargar un archivo**:

```text
C:\Users\Bayz5\Desktop\GO DELUXE\DriverApp\backend\dist\admin-driver-approval\godeluxe-driver-backend-console-0fc3e885c0ac0697-iam-fix.yaml
```

No usar de nuevo el YAML sin `-iam-fix`.

Conservar los parámetros existentes y configurar/revisar estos tres, que pueden haber vuelto atrás durante el rollback:

| Parámetro | Valor confirmado desde la sesión del panel |
|---|---|
| AdminAppClientId | `qknlt6cqno8jchj06o88iluku` |
| AdminCognitoIssuer | `https://cognito-idp.us-east-2.amazonaws.com/us-east-2_wKLhzyFmn` |
| AdminGroupName | `DRIVER_REVIEWERS` |

El resto mantiene los valores previos, incluidos Cognito del conductor, tablas y secretos con **Utilizar el valor anterior**.
Reconocer la creación/actualización de recursos IAM cuando AWS lo solicite.

En el Change Set se esperan tres nuevas `AWS::IAM::ManagedPolicy`, la actualización del rol existente y los cambios de las rutas administrativas que todavía falten tras la reversión.
No debe aparecer sustitución/eliminación de API, Lambda, tablas ni bucket. Revisar todas las páginas antes de ejecutar.

## Paso 3: comprobar la reconciliación

1. Esperar `UPDATE_COMPLETE`.
2. Recursos → `DriverApiFunctionRole` → IAM: comprobar las tres políticas nuevas, además de las políticas de logs/tracing administradas por SAM.
3. El rol generado por la plantilla corregida no tiene políticas integradas. Si quedan políticas integradas residuales tras omitirlo en la reversión, registrar sus nombres y contenido para compararlas antes de eliminarlas; no dar por conciliado el rol sin revisar.
4. Revisar las ocho rutas `/admin/drivers` en API Gateway.
5. Probar listado con JWT del administrador cuyo `cognito:groups` ya incluye DRIVER_REVIEWERS.
6. Confirmar 401 sin JWT y 403 con JWT válido sin el grupo. Verificar expediente y lectura real de documentos antes de una aprobación autorizada.

## Validación local

- 336 pruebas de backend aprobadas, incluidas cinco pruebas nuevas de IAM.
- Comprobación de sintaxis aprobada (78 archivos JavaScript).
- cfn-lint no informa errores. Mantiene un aviso W1030 sobre el valor por defecto vacío del ARN parametrizado de Stripe dentro de una condición; la transformación se comprobó con un ARN de prueba bien formado y debe conservarse el ARN real anterior al desplegar.
- SAM oficial: único recurso existente modificado respecto a la entrega administrativa fallida es `DriverApiFunctionRole`; tres políticas nuevas; ningún recurso eliminado.
- Acciones/recursos efectivos iguales en la transformación SAM; cero políticas integradas generadas para el rol API.
- Comparación contra la pila anterior local: preservadas tablas, CodeUri global y todos los recursos anteriores; se agregan rutas y permisos administrativos.
- El informe `IAM-FIX-MANIFEST.json` identifica el YAML y sus hashes; `SAM-IAM-FIX-VALIDATION.json` contiene la transformación comparada.

No se ejecutó ninguna acción AWS durante la preparación de esta corrección. La recuperación y el nuevo Change Set son operaciones que realizará el propietario en consola.

Referencias oficiales:

- [Recuperar una reversión fallida y omitir recursos](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-updating-stacks-continueupdaterollback.html).
- [Límites IAM: políticas integradas y administradas](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_iam-quotas.html).
