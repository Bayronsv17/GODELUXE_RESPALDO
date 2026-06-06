# Push Notifications — Setup Guide

## Qué se implementó

Este PR implementa el stack completo de notificaciones push para DriverApp:

| Capa | Tecnología | Propósito |
|---|---|---|
| Transport | Firebase Cloud Messaging (FCM) | Entrega de mensajes en background/killed |
| Display | @notifee/react-native | Canal Android de alta prioridad (heads-up) |
| Backend | DynamoDB `Provider.fcmToken` | Almacenar token del dispositivo |

## Flujo completo

```
Driver se pone ONLINE
    ↓
requestNotificationPermission()   ← Cuadro de diálogo del sistema
    ↓
messaging().getToken()            ← Token FCM único del dispositivo
    ↓
updateProviderFcmToken(userId, token) → DynamoDB Provider.fcmToken
    ↓
Backend Lambda: nueva orden creada
    ↓ (busca fcmToken del driver más cercano)
FCM.send({ token, notification }) → llega al dispositivo
    ↓
App en foreground:  onMessage → notifee.displayNotification()
App en background:  setBackgroundMessageHandler → notifee.displayNotification()
App cerrada (killed): Firebase inicia la app → mismo handler
```

---

## ⚠️ Acción requerida: `google-services.json`

Este archivo NO está en el repositorio (`.gitignore`). Debes colocarlo manualmente en:

```
android/app/google-services.json
```

### Cómo obtenerlo:

1. Ve a [Firebase Console](https://console.firebase.google.com)
2. Selecciona o crea el proyecto **GO DELUXE Driver**
3. Ve a **Configuración del proyecto → General → Tus apps**
4. Selecciona la app Android (`com.godeluxe.driver`)
5. Descarga `google-services.json`
6. Cópialo a `android/app/google-services.json`

> **El Package Name de la app es: `com.godeluxe.driver`**

---

## ⚠️ Acción requerida: Campo `fcmToken` en el Schema GraphQL

El token FCM se guarda en `Provider.fcmToken`. Este campo debe existir en el schema de AppSync.

### Si NO existe el campo:

Agrega al schema de amplify el campo `fcmToken: String` al tipo `Provider`:

```graphql
type Provider @model @auth(...) {
  id: ID! @primaryKey
  ...campos existentes...
  fcmToken: String    # ← AGREGAR
}
```

Luego ejecutar `amplify push` para propagar el cambio al backend.

### Si el campo NO se puede agregar inmediatamente:

El código en `providerOnboardingService.ts` → `updateProviderFcmToken` fallará silenciosamente (non-blocking). El resto de la app no se ve afectada. Las notificaciones en foreground seguirán funcionando.

---

## Rebuild requerido

Después de colocar el `google-services.json`, ejecutar:

```bash
# Limpiar y reconstruir para que Gradle procese el google-services.json
cd android && ./gradlew clean && cd ..
npx react-native run-android
```

---

## Archivos modificados

| Archivo | Cambio |
|---|---|
| `src/services/pushNotificationService.ts` | Reescrito con Firebase real |
| `src/services/providerOnboardingService.ts` | `updateProviderFcmToken()` agregado |
| `src/App.tsx` | Listener de foreground + token refresh |
| `index.js` | Background handler registrado |
| `android/build.gradle` | Classpath de Google Services |
| `android/app/build.gradle` | Plugin + Firebase BOM |
| `android/app/src/main/AndroidManifest.xml` | Permisos + Notifee receiver |
| `android/app/src/main/res/values/colors.xml` | Color de notificación (nuevo) |
| `.gitignore` | `google-services.json` excluido |
