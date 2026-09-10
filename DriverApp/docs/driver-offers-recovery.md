# Recuperar la consulta de solicitudes del conductor

## Evidencia

- En el emulador, `com.godeluxe.driver` registra repetidamente `driver_offers_refresh_failed` con `Unexpected server error` mientras la pantalla muestra búsqueda de viajes.
- La configuración local de DriverApp y la referencia de Pasajero usa el mismo endpoint AppSync y User Pool; los App Clients son distintos.
- La lectura de rechazos previa a listar ofertas usa `FilterExpression: 'ttl > :now'`. AWS incluye `TTL` entre las palabras reservadas de DynamoDB y exige un alias en las expresiones. La consulta es inválida incluso con una tabla de rechazos vacía.
- Los dos paquetes locales anteriores contienen esa expresión. El ZIP descargado por el usuario desde `godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W` coincide byte por byte con la base local `9d508ced1ca9ddd3` y también contiene la consulta inválida. No se pudo consultar CloudWatch porque el navegador disponible falló al iniciar; la excepción exacta del servidor sigue pendiente de verificación.

Referencia: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ReservedWords.html

## Corrección local

- Backend del conductor: `#ttl > :now` con `ExpressionAttributeNames: { '#ttl': 'ttl' }`.
- DriverApp: muestra que la consulta falló y reintenta automáticamente; deja de presentar ofertas antiguas tras un fallo.
- La consulta en curso sobrevive a actualizaciones frescas del GPS; se cancela al perder ubicación, conexión, vehículo o disponibilidad, o al desmontar el hook.
- Al volver a DriverApp desde otra app se consulta inmediatamente.
- Pasajero, `.main-security` y `main` se utilizaron exclusivamente en lectura. No se modificó AWS ni se aceptaron, cancelaron o eliminaron viajes.

## Validación

- La nueva prueba del contrato de consulta falló antes de corregir el alias y pasó después.
- Backend: 276 pruebas aprobadas y sintaxis de 59 archivos validada.
- DriverApp: 22 pruebas aprobadas en `useOrderDiscovery`, `HomeStateOnline` y `HomeScreen.distance`; TypeScript aprobado.
- ESLint enfocado: 0 errores y 7 advertencias.
- Pendiente: despliegue y prueba de recepción Pasajero-Conductor contra AWS.

## Paquete preparado

`backend/dist/godeluxe-driver-offers-ttl-fix.zip` parte del paquete local `godeluxe-driver-backend-9d508ced1ca9ddd3.zip`. Se comparó el contenido de cada entrada: únicamente cambia `src/adapters/dynamo-repository.js`, con la corrección del alias. Se conserva el paquete anterior.

El manifiesto `backend/dist/godeluxe-driver-offers-ttl-fix.json` registra ambos SHA-256 y la verificación del ZIP descargado desde AWS. Se compararon sus 3502 entradas contra la corrección: sólo cambia la consulta TTL y su comentario explicativo, y el archivo resultante coincide con el código local previamente probado. El paquete todavía no se ha aplicado en AWS.

ZIP descargado: `godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W-c42fa2bb-8865-4fac-9d29-e77c7c470900.zip`.

Verificación del snapshot: `2026-09-05T00:29:29.5546677Z`. SHA-256 descargado: `9d508ced1ca9ddd31dd8887aa3ec0174d2e36544d0437001e5f629e6b7eff61b`. SHA-256 de la corrección: `519617a771d36ce9d9dc76979519fee55d2d7967ec316575952f033e7e7756fe`.

## Aplicación pendiente en el sandbox del conductor

1. La integración `g5vuxfn` de `GET /driver/offers` en API Gateway `jx27evwp34` apunta a `godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W`, según las capturas del usuario. El recurso local correspondiente es `DriverApiFunction`, handler `src/handler.handler`.
2. El paquete vigente descargado ya está respaldado y comparado con la base local. La consulta de CloudWatch para observar la excepción exacta permanece pendiente.
3. En esa Lambda, región `us-east-1`, usar **Código → Cargar desde → Archivo .zip** y cargar `godeluxe-driver-offers-ttl-fix.zip`; guardar y esperar la actualización exitosa. El usuario realiza el despliegue. Este arreglo no requiere cambios de tablas, permisos, AppSync, datos ni código del pasajero.
4. Con el conductor disponible y una solicitud nueva de la categoría compatible creada por el usuario, comprobar que `GET /driver/offers` responde 200 y contiene la solicitud. Verificar que aparece en DriverApp al siguiente refresco, normalmente en cinco segundos más la latencia de red.
5. Cambiar entre las dos apps y confirmar que la recepción se reanuda al volver al conductor. La prueba de recepción no requiere aceptar ni completar el viaje.

Los cambios de interfaz requieren que DriverApp cargue el código nuevo mediante su entorno de desarrollo o una nueva compilación. No se construyó ni instaló un APK en esta intervención.
