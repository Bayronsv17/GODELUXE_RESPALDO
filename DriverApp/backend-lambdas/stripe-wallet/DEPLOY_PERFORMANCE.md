# Despliegue de Mi Rendimiento

No requiere instalar ni descargar dependencias. El ZIP contiene `index.js` y
`performance-helpers.js`; las dependencias `@aws-sdk/*` las proporciona el
runtime actual de AWS Lambda.

## 1. Actualizar permisos

1. En AWS abre **IAM > Roles > goDeluxe-stripe-wallet-manager-role**.
2. En **Add permissions > Create inline policy**, abre la pestaña **JSON**.
3. Pega el contenido de `performance-iam-policy.json`.
4. Guarda la política con el nombre `GoDeluxeWalletPerformanceRead`.

La política permite solamente consultar los índices `byUser` y
`byCarCreatedAt`, y leer en lote las órdenes y movimientos conciliados.

## 2. Actualizar la Lambda

1. Abre **Lambda > goDeluxe-stripe-wallet-manager**.
2. En **Configuration > Environment variables**, confirma que existan:

   - `API_GODELUXE_PROVIDERTABLE_NAME=Provider-ighbnatywjdc3jucff2n4suz7u-dev`
   - `API_GODELUXE_ORDERTABLE_NAME=Order-ighbnatywjdc3jucff2n4suz7u-dev`
   - `API_GODELUXE_CARTABLE_NAME=Car-ighbnatywjdc3jucff2n4suz7u-dev`
   - `API_GODELUXE_DRIVERBALANCETABLE_NAME=DriverBalance-ighbnatywjdc3jucff2n4suz7u-dev`
   - `API_GODELUXE_DRIVERBALANCEMOVEMENTTABLE_NAME=DriverBalanceMovement-ighbnatywjdc3jucff2n4suz7u-dev`
   - `API_GODELUXE_PAYOUTTABLE_NAME=Payout-ighbnatywjdc3jucff2n4suz7u-dev`

3. En la sección **Code**, selecciona **Upload from > .zip file**.
4. Sube `stripe-wallet-performance.zip` y pulsa **Save**.
5. En **Runtime settings / Configuración de la versión ejecutable**, confirma
   que el handler sea exactamente `index.handler`. Si aparece
   `stripe-wallet/index.handler`, edítalo: ese valor pertenecía al ZIP antiguo,
   que tenía una carpeta adicional.
6. Conserva las demás variables de entorno.

El ZIP debe tener estos archivos directamente en su raíz:

```text
index.js
performance-helpers.js
security.js
```

## 3. Verificar

1. Espera unos segundos después de guardar los permisos.
2. Cierra y vuelve a abrir **Mi rendimiento**, o pulsa actualizar.
3. El error `Ruta no encontrada` confirma código antiguo; si reaparece, revisa
   que el ZIP se haya cargado en `goDeluxe-stripe-wallet-manager`.
4. Un error `not authorized to perform dynamodb:Query` indica que la política
   se guardó en un rol diferente al que usa la Lambda.
