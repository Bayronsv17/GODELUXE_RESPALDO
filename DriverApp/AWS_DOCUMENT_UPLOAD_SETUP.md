# Subida de documentos con AWS (Amplify + S3)

Este proyecto ya guarda el onboarding en AppSync (`createProvider` / `updateProvider`).
Con este cambio, los documentos del conductor se suben primero a S3 y luego se guarda en GraphQL la ruta final en S3.

## 1) Crear Storage en Amplify

Desde la carpeta del proyecto:

```bash
cd DriverApp
amplify add storage
```

Config recomendada:

- **Content (Images, audio, video, etc.)**
- Bucket name: `driverdocuments` (o el nombre que prefieras)
- Access:
  - Auth users: `create/update/read`
  - Guest: `none` (recomendado para documentos sensibles)

Luego:

```bash
amplify push
```

## 2) Actualizar configuración local

Después del `push`, sincroniza configuración:

```bash
amplify pull
```

Verifica que `src/amplifyconfiguration.json` incluya claves de storage, por ejemplo:

- `aws_user_files_s3_bucket`
- `aws_user_files_s3_bucket_region`

## 3) Flujo implementado en app

Archivo: `src/services/documentUploadService.ts`

- Si el documento ya es URL HTTP/HTTPS, se conserva tal cual.
- Si es URI local (`file://`, `content://`, etc.), se sube a S3 con `uploadData`.
- Antes de subir imágenes (`jpg`, `jpeg`, `png`, `webp`, `heic`), se comprimen automáticamente para reducir tamaño y costo.
- Se guarda en GraphQL la ruta S3 resultante (`providers/<userId>/<doc>-<timestamp>.<ext>`).

Archivo: `src/services/providerOnboardingService.ts`

- Antes de `createProvider`/`updateProvider`, se ejecuta la subida a S3.
- Los campos guardados son:
  - `profilePhotoUri`
  - `licensePhotoUri`
  - `circulationCardPhotoUri`

## 4) Seguridad recomendada

Para KYC/documentos personales:

- Mantener bucket privado (sin acceso público).
- No guardar URLs firmadas permanentes en DB.
- Guardar solo key/path de S3 y generar URL firmada temporal desde panel admin cuando se necesite visualizar.

## 5) Nota importante

Si intentas enviar rutas locales y `Storage` no está configurado en Amplify, la app ahora lanza error explícito para evitar perder documentos.

## 6) Costos estimados de S3 (siempre revisar antes de producción)

Los precios pueden cambiar por región y fecha. Para este proyecto en `us-east-1`, toma esto como referencia aproximada:

- **Almacenamiento S3 Standard:** ~USD 0.023 por GB/mes.
- **Requests PUT/COPY/POST/LIST:** ~USD 0.005 por cada 1,000 requests.
- **Requests GET:** ~USD 0.0004 por cada 1,000 requests.
- **Transferencia de salida a internet:** normalmente es lo más caro; subir desde app a S3 suele ser barato, pero servir archivos fuera de AWS puede incrementar costo.

Ejemplo rápido para onboarding de conductor:

- 3 imágenes por conductor de ~2 MB cada una = ~6 MB por conductor.
- 1,000 conductores nuevos/mes ≈ 6 GB almacenados.
- Almacenamiento mensual aproximado: `6 * 0.023 = USD 0.138`.
- PUT requests: 3,000 subidas ≈ `3 * 0.005 = USD 0.015`.

Total base estimado (sin egreso fuerte): **~USD 0.15–0.50/mes** para este volumen.

### Recomendación para controlar costos

- Habilitar lifecycle policy para borrar/reducir documentos antiguos si ya no se requieren.
- Mantener compresión de imágenes antes de subir (ya implementado en app).
- Evitar lecturas innecesarias y usar URLs firmadas con expiración corta.
- Configurar AWS Budgets con alertas (por ejemplo: USD 5, USD 10, USD 20).
