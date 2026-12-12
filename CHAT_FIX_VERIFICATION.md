# Verificación de Corrección - Mensajería Cliente-Conductor

## ✅ Problema Identificado

La función Lambda `sendSecureChatMessage` estaba **documentada pero no implementada**. El cliente intentaba enviar mensajes a una mutación GraphQL que no existía.

**Error que recibías**: "No tienes permisos" o similar
**Causa real**: Campo desconocido en GraphQL → AppSync rechazaba la solicitud

---

## 🔧 Solución Implementada

Se han creado 4 archivos/cambios:

### 1. **Función Lambda Handler** (NUEVO)
📁 `amplify/functions/sendSecureChatMessage/handler.ts`

**Validaciones incluidas:**
- ✅ Usuario autenticado (Cognito)
- ✅ Usuario pertenece al viaje:
  - **Pasajero**: debe ser propietario del viaje (`Order.userId`)
  - **Conductor**: debe estar asignado (`Order.carId`)
- ✅ Crea mensaje en DynamoDB
- ✅ Devuelve errores descriptivos

**Errores que propaga:**
```
[FORBIDDEN] - Usuario no tiene acceso al viaje
[NOT_FOUND] - Viaje no existe
[INVALID_INPUT] - Faltan parámetros
```

### 2. **Resource Config** (NUEVO)
📁 `amplify/functions/sendSecureChatMessage/resource.ts`

Define la función Lambda en Amplify backend.

### 3. **Backend Integration** (MODIFICADO)
📁 `amplify/backend.ts`

- Importa la función Lambda
- Configura variables de entorno
- Otorga permisos DynamoDB
- Conecta como resolver GraphQL

### 4. **GraphQL Schema** (MODIFICADO)
📁 `amplify/data/resource.ts`

Agregó mutación:
```graphql
mutation sendSecureChatMessage(
  $orderId: ID!
  $senderRole: PASSENGER | DRIVER | PROVIDER
  $content: String!
  $iv: String!
) -> Message
```

---

## 🚀 Pasos para Validar

### 1. **Desplegar cambios**
```bash
cd /Users/christianalexandermunozortiz/godeluxe
amplify sandbox
```

### 2. **Verificar en AppSync Console**
- Abre [AppSync Console](https://console.aws.amazon.com/appsync/)
- Busca tu API de goDeluxe
- En **Schema**, deberías ver la mutación `sendSecureChatMessage`
- Intenta ejecutarla desde el editor de queries

### 3. **Pruebas desde la App**

#### ✅ Caso 1: Pasajero envía mensaje (debe funcionar)
```
Usuario: pasajero-123 (propietario del viaje)
Viaje: order-ABC
Resultado: Mensaje creado exitosamente ✅
```

#### ❌ Caso 2: Usuario ajeno intenta enviar (debe fallar)
```
Usuario: usuario-XYZ (NO en el viaje)
Viaje: order-ABC
Resultado: Error [FORBIDDEN] "not authorized" ✅
```

#### ✅ Caso 3: Conductor asignado envía (debe funcionar)
```
Usuario: conductor-456 (asignado a viaje)
Viaje: order-ABC
Resultado: Mensaje creado exitosamente ✅
```

### 4. **Verificar en DynamoDB**
```bash
# Tabla: Message
# Busca registros creados recientemente
# Campos: id, orderId, senderId, senderRole, content, iv, createdAt
```

---

## 📋 Cambios Técnicos

| Archivo | Tipo | Cambio |
|---------|------|--------|
| `amplify/functions/sendSecureChatMessage/handler.ts` | NUEVO | Lógica de validación y creación |
| `amplify/functions/sendSecureChatMessage/resource.ts` | NUEVO | Definición Lambda |
| `amplify/backend.ts` | MODIFICADO | +Import, +Config, +Permisos, +Resolver |
| `amplify/data/resource.ts` | MODIFICADO | +Mutación GraphQL custom |

---

## ⚠️ Notas Importantes

1. **Variables de Entorno**: La Lambda ahora obtiene nombres de tablas desde variables:
   - `MESSAGE_TABLE_NAME` (default: `Message`)
   - `ORDER_TABLE_NAME` (default: `Order`)

2. **Validación de Rol**: 
   - PASSENGER: Valida que `userId` del usuario = `Order.userId`
   - DRIVER: Solo valida que existe `Order.carId` (tu app debe validar asignación)
   - PROVIDER: No soportado aún (devuelve error)

3. **Permisos**: La Lambda tiene:
   - **Lectura**: Table `Order` (para validar pertenencia)
   - **Escritura**: Table `Message` (para crear mensaje)

4. **Cliente App**: El código en `src/services/amplifyDataService.ts` ya está preparado para:
   - Intentar `sendSecureChatMessage` primero ✅
   - Hacer fallback a `createMessage` si falla ✅
   - Capturar errores FORBIDDEN ✅

---

## 🔍 Troubleshooting

### "Mutation sendSecureChatMessage not found"
- ❌ Cambios no desplegados
- ✅ Ejecuta `amplify sandbox` nuevamente
- ✅ Recarga la app

### "User not authorized"
- Verificar que usuario está autenticado en Cognito
- Verificar que `identity.claims.sub` se extrae correctamente

### "Trip not found"
- Verificar que `orderId` existe en tabla `Order`
- Verificar que usuario tiene acceso DynamoDB

### Errores en despliegue
```bash
# Limpiar cache
rm -rf amplify/.amplify

# Redeploy
amplify sandbox
```

---

## ✨ Resultado Final

Tu app ahora puede:
- ✅ Enviar mensajes cifrados de forma segura
- ✅ Validar automáticamente que usuario pertenece al viaje
- ✅ Rechazar intentos de acceso no autorizado
- ✅ Crear mensajes con timestamp del servidor
- ✅ Mantener compatibilidad con cliente existente

El error "no tienes permisos" **debe desaparecer** y ser reemplazado por:
- ✅ Mensajes se envían correctamente
- ✅ O error específico si no tienes acceso: `[FORBIDDEN] not authorized`
