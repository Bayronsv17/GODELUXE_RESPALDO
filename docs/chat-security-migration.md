# Chat Security Migration (MVP Interno)

## Objetivo

Endurecer seguridad del chat sin romper flujos existentes y con camino claro a escala.

## Estado actual aplicado

1. Cliente de chat usa token de Cognito para `createMessage`, `listMessages` y `subscription`.
2. Se definio el modelo `Message` en Amplify Gen2 con acceso solo autenticado.
3. Se implemento una mutacion segura `sendSecureChatMessage` con validacion server-side por `orderId`.

Archivos clave:
- `src/services/amplifyDataService.ts`
- `amplify/data/resource.ts`
- `amplify/functions/sendSecureChatMessage/handler.ts`
- `amplify/functions/sendSecureChatMessage/resource.ts`

## Estrategia de migracion segura

### Fase 1 (actual)

- Transporte autenticado en cliente para operaciones de chat.
- Modelo `Message` con `allow.authenticated()`.

### Fase 2 (siguiente)

- Endurecer lectura de chat por pertenencia al viaje (`orderId`) en backend.
- Migrar app conductor a `sendSecureChatMessage` y validar rol de remitente en ambos clientes.

Opciones:
1. Resolver/Lambda custom para operaciones de chat con validacion de identidad.
2. Mantener modelo y mover acceso a operaciones custom protegidas.

### Fase 3 (escala)

- Rotacion y gestion de llaves de cifrado por viaje (KMS/envelope).
- Trazabilidad de seguridad (metricas 401/403, accesos denegados por `orderId`).
- Alertas operativas ante patrones anormales.

## Checklist de despliegue

1. Ejecutar despliegue de backend Amplify con el nuevo modelo `Message`.
2. Validar en ambiente sandbox que `sendSecureChatMessage` funciona con Cognito y bloquea usuarios ajenos al viaje.
3. Validar que usuarios no autenticados no pueden leer/escribir mensajes.
4. Validar que las apps pasajero y conductor mantienen chat en tiempo real.

## Riesgos conocidos

1. Lectura/listado de mensajes sigue usando operaciones genericas, sin guard server-side por pertenencia al viaje.
2. Si existe backend legado con esquema distinto, se debe alinear antes de promover a produccion.
