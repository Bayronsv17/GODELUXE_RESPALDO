# Envío de chat del conductor

El backend envía `createdAt` dentro de `CreateMessageInput`. El esquema vigente de AppSync acepta únicamente `content`, `id`, `iv`, `orderId`, `senderId` y `senderRole`. AppSync genera la fecha. Esta incompatibilidad bloquea la creación de mensajes del conductor; el historial usa otra ruta y puede seguir recibiendo mensajes del pasajero.

Verificación de solo lectura en AWS: 2026-09-05T15:51:17Z. Lambda: `godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W`, modificada el 2026-09-05T08:55:34Z. SHA-256 del paquete descargado: `2b32cfadaedddea75210d970ee6941b8dd8d6436a897f8ecb9be24b93a960c28`. La descarga coincide con el hash informado por Lambda. El publicador descargado coincide con el código local anterior, normalizando finales de línea.

La corrección construye la entrada con los seis campos admitidos y conserva la fecha devuelta por AppSync. Mantiene el JWT Cognito, las comprobaciones de pertenencia al viaje y el identificador del mensaje.

- La prueba contra el contrato de Pasajero falla antes del cambio y pasa después.
- 297 pruebas backend aprobadas; comprobación de sintaxis de 62 archivos aprobada.
- ZIP: `backend/dist/godeluxe-driver-chat-fix.zip`.
- SHA-256: `48DDC53C21B6E9812E127EEBA0D7FD200349084513CE3E26A57E7F472A4303FF`.
- Se compararon las 3503 entradas del ZIP con la Lambda descargada: únicamente cambia `src/adapters/appsync-publisher.js`.

Pendiente: autorización para cargar el ZIP en esa Lambda del sandbox y comprobar después un mensaje desde el chat del conductor y su recepción por el pasajero. No se ha desplegado ni enviado un mensaje de prueba. Esta corrección no requiere un APK nuevo. Antes de desplegar, comprobar que la Lambda sigue teniendo el hash base; si cambió, reconstruir la corrección sobre la nueva versión. Para revertir, usar el paquete base descargado en `backend/.verification/chat-contract/deployed.zip`.
