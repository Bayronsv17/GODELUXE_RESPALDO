# API administrativa de conductores

Implementación lista en DriverApp/backend, pendiente de despliegue por el propietario.
Stack: godeluxe-driver-sandbox, región us-east-1.
Base indicada en los parámetros de la pila: https://jx27evwp34.execute-api.us-east-1.amazonaws.com.
Confirmar la URL en CloudFormation → Salidas → DriverApiUrl.

## Integración con el panel PHP

Panel → servidor PHP → API Gateway /admin/drivers → DriverApiFunction → DynamoDB/S3.

PHP debe reenviar Authorization: Bearer <JWT Cognito del administrador>, sin x-api-key.
El frontend puede conservar /api/v1/drivers; el repositorio PHP consume estas nuevas rutas.
No se modifica el panel ni se habilita CORS para llamadas directas desde su navegador.

El JWT debe corresponder a AdminCognitoIssuer y AdminAppClientId, y contener el grupo DRIVER_REVIEWERS en cognito:groups.
El grupo es configurable mediante AdminGroupName. Si issuer/client quedan vacíos se usan los del conductor; el grupo sigue siendo obligatorio.
custom:role, un email o campos enviados por el cliente no conceden permisos.

## Fuentes reales

| Fuente | Clave | Contenido |
|---|---|---|
| PROVIDER_TABLE_NAME | id | Estado, statusIndex, usuario, revisión |
| DRIVER_PROFILE_TABLE_NAME | driverSub = Provider.userId | Identidad, CURP, vehículo declarado, referencias de documentos |
| USER_TABLE_NAME | id = Provider.userId | Usuario compartido |
| CAR_TABLE_NAME | buscar por userId = Provider.userId | Vehículo operativo, si existe |
| DRIVER_AUDIT_TABLE_NAME | id | Eventos y decisiones |
| DriverDocumentsBucketName | referencia del perfil | JPEG: foto protegida, documentos privados |

En los parámetros compartidos de la pila:

- Provider: Provider-bwznmbq45bblhaljf6leiginbi-NONE.
- User: User-bwznmbq45bblhaljf6leiginbi-NONE.
- Car: Car-bwznmbq45bblhaljf6leiginbi-NONE.
- Documentos: godeluxe048f98d0a48e49a39fdb719ef4f9173f0bce8-dev.
- AppSync compartido: https://uyqyvbrpeff5zcgixmkzakvqqy.appsync-api.us-east-1.amazonaws.com/graphql.

Estos valores proceden de la pila mostrada por el propietario; no se verificaron con una sesión AWS durante esta implementación.
La Lambda toma los nombres de tablas de sus variables. **{driverId} es Provider.id**; puede ser distinto del Cognito sub.
El backend resuelve Provider.userId para el perfil privado. DriverProfile no tiene un segundo estado de aprobación.

## Rutas implementadas

| Método | Ruta | Uso |
|---|---|---|
| GET | /admin/drivers?status=PENDING_APPROVAL&limit=25&nextToken=... | Listado |
| GET | /admin/drivers/{driverId} | Expediente y version |
| GET | /admin/drivers/{driverId}/documents | Tipos presentes |
| GET | /admin/drivers/{driverId}/documents/{documentType}/url | URL temporal y comprobante de revisión |
| POST | /admin/drivers/{driverId}/approve | Aprobar |
| POST | /admin/drivers/{driverId}/reject | Rechazar |
| POST | /admin/drivers/{driverId}/request-correction | Solicitar corrección |
| GET | /admin/drivers/{driverId}/audit?limit=25&nextToken=... | Auditoría |

Estados: PENDING_APPROVAL, APPROVED, REJECTED.
No se implementa /suspend: requiere otro flujo para vehículos y viajes activos.

Listado/auditoría responden { items: [], nextToken: null }.
Cada fila del listado incluye driverId, id, userId, nombre/correo disponibles en Provider, estado y resumen de vehículo.
El detalle contiene { driverId, userId, version, provider, profile, user, cars, documents }.
profile contiene identidad y vehículo declarado, sin claves S3. documents indica cuatro tipos en expedientes antiguos y cinco en registros nuevos con reverso de INE.
cars: [] es válido antes de aprobar: DriverApp provisiona su vehículo después y lo deja inactivo.

Se usa una sola página de Scan acotada a 1–50 registros evaluados, porque no hay un índice de estado/auditoría configurado en estas tablas.
Una página vacía con nextToken NO es el final: continuar mientras exista cursor.
No hay total ni orden cronológico global garantizado. Reiniciar cursor al cambiar estado/conductor.
Para gran volumen, un índice específico requiere una mejora de infraestructura separada.

## Abrir documentos

Tipos: profilePhoto, license, ine, circulationCard; ineBack aparece cuando el expediente incluye el reverso.
Corresponden a profilePhotoUri, licensePhotoUri, inePhotoUri, circulationCardPhotoUri e ineBackPhotoUri del perfil privado.

GET /admin/drivers/{driverId}/documents/license/url devuelve:

~~~json
{
  "driverId": "provider-id", "documentType": "license", "version": "<hash del expediente>",
  "url": "https://...firma temporal...", "expiresAt": "<UTC>",
  "reviewToken": "<UUID>", "reviewTokenExpiresAt": "<UTC>",
  "etag": "<ETag S3>", "versionId": null, "mimeType": "image/jpeg", "bytes": 123456
}
~~~

Mostrar url en un visor de imagen. Expira a los 300 segundos; solicitar otra si vence.
El backend valida pertenencia, tamaño, MIME y encabezado JPEG. Usa solo el bucket configurado y la clave del perfil.
El panel debe construir la lista desde `documents` del detalle, no fijarla en cuatro tarjetas. Mostrar `ine` como "INE (frente)" y `ineBack` como "INE (reverso)"; cada tipo tiene su propia vista y su propio `reviewToken`.
Se registra DOCUMENT_URL_ISSUED: acredita la emisión del acceso, no que una persona leyó la imagen.
No guardar URLs ni tokens en logs/base de datos del panel. Los tokens duran 30 minutos y vinculan revisor, conductor, tipo, expediente y objeto.
Si S3 tiene versionado se firma la versión concreta; al aprobar se compara de nuevo el objeto.
La auditoría conserva ETag/versionId y huella de la clave; no archiva copias de archivos de buckets sin versionado.

## Aprobar

Abrir expediente y todos los documentos indicados en `documents` con el mismo administrador. Para registros nuevos son cinco, incluido `ineBack`; los expedientes antiguos mantienen cuatro.
El backend de registro exige cinco referencias privadas/protegidas para expedientes nuevos y rechaza usar la misma foto en ambos lados de la INE.

~~~http
POST /admin/drivers/{driverId}/approve
Authorization: Bearer <JWT_ADMIN>
Content-Type: application/json
~~~

~~~json
{
  "expectedVersion": "<version de 64 caracteres del detalle>",
  "idempotencyKey": "<UUID nuevo para esta decisión>",
  "comment": "Identidad, licencia y vehículo revisados",
  "checks": { "identityMatches": true, "licenseValid": true, "vehicleMatches": true },
  "documentReviewTokens": {
    "profilePhoto": "<token de profilePhoto>", "license": "<token de license>",
    "ine": "<token de ine>", "ineBack": "<token de ineBack si figura en documents>",
    "circulationCard": "<token de circulationCard>"
  }
}
~~~

El revisor confirma visualmente identidad, vigencia de licencia y vehículo.
No existe OCR ni fecha de vencimiento estructurada en el registro actual.
La transacción compara el expediente observado, cambia Provider.status/statusIndex a APPROVED,
limpia rejectionReason y guarda reviewedAt/reviewedBy, auditoría e idempotencia.
Solo acepta pendientes, perfil completo, todos los documentos del expediente revisados y conductor no bloqueado.
No activa Car ni mueve dinero; mantiene los controles financieros/provisión de DriverApp.

Respuesta:

~~~json
{
  "driverId": "provider-id", "userId": "cognito-sub", "status": "APPROVED",
  "statusIndex": "APPROVED", "rejectionReason": null, "reviewAction": "approve",
  "reviewedAt": "<UTC>", "reviewedBy": "admin-sub", "replayed": false
}
~~~

Reintentos idénticos mantienen clave y cuerpo; devuelven replayed=true. Una clave usada con otro cuerpo genera conflicto.
Las escrituras directas de DynamoDB no emiten suscripciones AppSync:
el panel refresca tras la respuesta y DriverApp consulta el estado en su flujo de verificación existente.

## Rechazar o pedir corrección

POST /admin/drivers/{driverId}/reject o /request-correction:

~~~json
{
  "expectedVersion": "<version del detalle>", "idempotencyKey": "<UUID nuevo>",
  "reason": "La licencia no es legible", "documentType": "license"
}
~~~

reason es obligatorio; documentType opcional.
Ambas guardan REJECTED y rejectionReason, compatibles con la pantalla de corrección actual.
La diferencia queda en reviewAction y auditoría; el conductor reenvía su registro para volver a pendiente.

## Errores

Formato Lambda: { error: { code, message, requestId } }.

| HTTP | Códigos principales | Acción |
|---|---|---|
| 400 | INVALID_FIELD, INVALID_VERSION, INVALID_LIMIT, REVIEW_CHECKS_REQUIRED | Corregir cuerpo |
| 401 | AUTH_REQUIRED, AUTH_ISSUER_MISMATCH, AUTH_AUDIENCE_MISMATCH | Revisar sesión/configuración |
| 403 | ADMIN_ROLE_REQUIRED | Revisar grupo |
| 404 | DRIVER_NOT_FOUND, DOCUMENT_NOT_FOUND | Recargar |
| 409 | DRIVER_STATE_CHANGED, DOCUMENT_CHANGED, DOCUMENT_REVIEW_REQUIRED, IDEMPOTENCY_KEY_REUSED | Revisar expediente de nuevo |
| 422 | PROFILE_INCOMPLETE, DOCUMENT_INVALID | Pedir corrección |

API Gateway puede rechazar el JWT antes de Lambda con su propio formato.
Las respuestas de Lambda llevan Cache-Control: no-store.

Referencias: [JWT de API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html),
[URLs firmadas S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html).
