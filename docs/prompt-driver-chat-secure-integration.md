# Prompt Tecnico - Integracion de Chat Seguro en App Conductor

Actua como Ingeniero Senior React Native + Amplify Gen2.

## Contexto del backend ya implementado

- Existe mutacion segura `sendSecureChatMessage(orderId, senderRole, content, iv)`.
- La mutacion valida server-side que el usuario autenticado pertenezca al viaje (`orderId`) como pasajero o conductor.
- El backend fuerza `senderId` desde identidad autenticada; no debe confiar en `senderId` enviado por cliente.
- El modelo `Message` existe con campos: `orderId`, `senderId`, `senderRole`, `content`, `iv`, `createdAt`, `updatedAt`.

## Objetivo

Integrar la app conductor para enviar mensajes usando exclusivamente `sendSecureChatMessage`, manteniendo compatibilidad con listado/suscripcion actual de mensajes.

## Requisitos funcionales

1. Reemplazar cualquier envio directo por `createMessage` en app conductor y usar `sendSecureChatMessage`.
2. Enviar `senderRole` como `DRIVER` (o `PROVIDER` solo si el dominio actual lo requiere y esta estandarizado).
3. Mantener cifrado de extremo a extremo ya existente en cliente (mismo algoritmo y derivacion de llave por `orderId`).
4. Mostrar error de negocio cuando backend rechace acceso por viaje ajeno.
5. Mantener comportamiento de reintento y estado de envio actual (loading, disabled, error feedback).

## Requisitos no funcionales

1. Cero `any`, tipado estricto TS.
2. No exponer secretos ni API keys en logs.
3. Logs de debug solo en desarrollo.
4. No romper UX en reconexion ni en mensajes duplicados.

## Criterios de aceptacion

1. Conductor asignado al viaje puede enviar mensaje exitosamente.
2. Usuario autenticado no asignado al viaje recibe error de autorizacion.
3. Pasajero sigue recibiendo mensajes por suscripcion sin regresiones.
4. No hay errores de TypeScript/Pylance en archivos modificados.
5. Se agregan pruebas minimas:
   - unit test del servicio de envio conductor (success + forbidden)
   - test del componente/hook para manejo de estado de envio

## Entregables esperados

1. Lista de archivos modificados.
2. Diff resumido por archivo.
3. Riesgos detectados y mitigaciones.
4. Pasos de validacion manual en sandbox.

## Restricciones de implementacion

1. No cambiar contratos publicos innecesariamente fuera del dominio chat.
2. Evitar refactors grandes no relacionados.
3. Si detectas inconsistencias de esquema entre backend legacy y Gen2, documentarlas y dejar fallback controlado.
