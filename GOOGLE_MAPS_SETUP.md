# 🗺️ Configuración de Google Maps - goDeluxe

## ✅ Cambios Realizados

### 1. **Dependencias Instaladas**
- ✅ `react-native-maps` (ya estaba instalado)
- ✅ `@react-native-community/geolocation` (instalado ahora)

### 2. **Configuración Android**
- ✅ API Key agregada en `AndroidManifest.xml`
- ✅ Permisos de ubicación agregados:
  - `ACCESS_FINE_LOCATION`
  - `ACCESS_COARSE_LOCATION`

### 3. **Configuración iOS**
- ✅ Permisos de ubicación en `Info.plist`:
  - `NSLocationWhenInUseUsageDescription`
  - `NSLocationAlwaysAndWhenInUseUsageDescription`
  - `NSLocationAlwaysUsageDescription`

### 4. **Componente HomeMap**
- ✅ MapView de Google Maps integrado
- ✅ Ubicación del usuario en tiempo real
- ✅ Manejo de permisos Android/iOS
- ✅ Marker en ubicación actual
- ✅ Animaciones al cambiar ubicación

---

## 🚀 Pasos para Ejecutar

### **Para Android:**

1. **Limpiar la build anterior:**
   ```bash
   cd android
   ./gradlew clean
   cd ..
   ```

2. **Rebuilder la app:**
   ```bash
   npm run android
   ```

### **Para iOS (requiere macOS):**

1. **Instalar Pods:**
   ```bash
   cd ios
   pod install
   cd ..
   ```

2. **Ejecutar la app:**
   ```bash
   npm run ios
   ```

---

## 📱 Cómo Funciona

El componente `HomeMap` ahora:

1. **Solicita permisos** de ubicación automáticamente
2. **Obtiene ubicación en tiempo real** del dispositivo
3. **Muestra el mapa de Google** con:
   - Ubicación del usuario actualizada
   - Botón "Mi ubicación"
   - Marker personalizable
   - Animaciones suaves

### Ubicación por defecto:
- **Ciudad de México**: `19.4326, -99.1332`
- Se usa si no hay permisos o hay error

---

## 🎨 Personalización

### Cambiar altura del mapa:
```jsx
// En HomeMap/index.jsx
const styles = StyleSheet.create({
    container: {
        height: 400, // Cambia aquí
        width: '100%',
    },
    // ...
});
```

### Cambiar estilo del mapa:
```jsx
// Ya está incluido un mapStyle básico
// Puedes personalizarlo más en:
// https://mapstyle.withgoogle.com/
```

### Agregar marcadores personalizados:
```jsx
<Marker
    coordinate={{ latitude: 19.4326, longitude: -99.1332 }}
    title="Conductor"
    description="5 minutos"
    pinColor="red" // o usa una imagen custom
/>
```

---

## 🔧 Solución de Problemas

### **Error: "Maps API Key not found"**
- Verifica que el API Key esté en `AndroidManifest.xml`
- Asegúrate de habilitar la API de Maps en Google Cloud Console

### **Mapa no se muestra (Android)**
```bash
cd android
./gradlew clean
cd ..
npm run android
```

### **Permisos no se piden**
- Desinstala la app del dispositivo
- Vuelve a instalar con `npm run android`

### **iOS: "No se encuentra el módulo"**
```bash
cd ios
pod install
cd ..
```

---

## 🌟 Próximos Pasos Sugeridos

1. **Integrar con SearchResults:** Mostrar ruta desde origen a destino
2. **Agregar marcadores de conductores** cercanos
3. **Dibujar polylines** para rutas
4. **Estimación de tiempo** usando Directions API
5. **Agregar estilos nocturnos** según hora del día

---

## 📚 Arquitectura Actual

```
src/
├── components/
│   ├── HomeMap/
│   │   └── index.jsx  ← 🗺️ Mapa interactivo con Google Maps
│   ├── HomeSearch/    ← Búsqueda de destino
│   └── CovidMessage/  ← Mensaje informativo
├── screens/
│   ├── HomeScreen/    ← Pantalla principal (usa HomeMap)
│   └── DestinationSearch/ ← Búsqueda con Places API
```

### Flujo de ubicación:
1. `HomeMap` pide permisos
2. `Geolocation` obtiene coordenadas
3. `MapView` muestra ubicación en mapa
4. Actualiza en tiempo real con `watchPosition`

---

## 🔑 API Key de Google

**Actual:** `AIzaSyAxmi_rxwxpbYlKQJ1P88bC9gK96oVNxpg`

### APIs habilitadas necesarias:
- ✅ Maps SDK for Android
- ✅ Maps SDK for iOS  
- ✅ Places API (new)
- ⚠️ Directions API (para rutas - opcional)
- ⚠️ Distance Matrix API (para estimaciones - opcional)

### Para habilitar más APIs:
1. Ve a [Google Cloud Console](https://console.cloud.google.com/)
2. Selecciona tu proyecto
3. APIs & Services → Library
4. Busca y habilita las APIs necesarias

---

**¡El mapa ya está listo para usar! 🎉**
