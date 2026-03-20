# Guía de Implementación de Rutas en el Mapa

Esta guía explica cómo se implementó la funcionalidad de dirección de mapa (ruta) usando `react-native-maps-directions`.

## 📦 Instalación

La biblioteca `react-native-maps-directions` fue instalada con:

```bash
npm install react-native-maps-directions
```

## 🗺️ Componentes Disponibles

### 1. MapWithRoute

Componente independiente que muestra un mapa con una ruta entre dos puntos.

**Ubicación**: `src/components/MapWithRoute/index.jsx`

**Propiedades**:
- `origin` (Object): Coordenadas de origen `{latitude, longitude}`
- `destination` (Object): Coordenadas de destino `{latitude, longitude}`
- `strokeWidth` (Number): Ancho de la línea de ruta (default: 5)
- `strokeColor` (String): Color de la línea de ruta (default: "hotpink")
- `showMarkers` (Boolean): Mostrar marcadores de origen y destino (default: true)

**Ejemplo de uso**:
```jsx
import MapWithRoute from '../../components/MapWithRoute';

const MyScreen = () => {
  const origin = { latitude: 28.454, longitude: -16.258 };
  const destination = { latitude: 28.468, longitude: -16.251 };

  return (
    <MapWithRoute
      origin={origin}
      destination={destination}
      strokeWidth={5}
      strokeColor="hotpink"
      showMarkers={true}
    />
  );
};
```

### 2. HomeMap (Actualizado)

El componente `HomeMap` fue actualizado para soportar rutas opcionales.

**Ubicación**: `src/components/HomeMap/index.jsx`

**Nuevas Propiedades**:
- `origin` (Object|null): Coordenadas de origen
- `destination` (Object|null): Coordenadas de destino
- `showRoute` (Boolean): Activar/desactivar la ruta (default: false)
- `routeStrokeWidth` (Number): Ancho de la línea (default: 5)
- `routeStrokeColor` (String): Color de la línea (default: "#3b82f6")

**Ejemplo de uso**:
```jsx
import HomeMap from '../../components/HomeMap';

const MyScreen = () => {
  return (
    <HomeMap
      showRoute={true}
      origin={{ latitude: 28.044, longitude: -16.572 }}
      destination={{ latitude: 28.464, longitude: -16.251 }}
      routeStrokeWidth={5}
      routeStrokeColor="#3b82f6"
    />
  );
};
```

## 🎯 Pantallas de Ejemplo

### RouteExampleScreen
Pantalla simple que demuestra el uso de `MapWithRoute`.

**Ubicación**: `src/screens/RouteExampleScreen/index.jsx`

### HomeMapWithRouteScreen
Pantalla que muestra `HomeMap` con ruta activada, mostrando tanto los coches disponibles como la ruta.

**Ubicación**: `src/screens/HomeMapWithRouteScreen/index.jsx`

## 🔑 Configuración de API Key

La API Key de Google Maps ya está configurada en el código:

```javascript
const GOOGLE_MAPS_API_KEY = "AIzaSyAxmi_rxwxpbYlKQJ1P88bC9gK96oVNxpg";
```

### ⚠️ Importante: Habilitar Directions API

Debes asegurarte de que la **Directions API** esté habilitada en Google Cloud Console:

1. Ve a [Google Cloud Console](https://console.cloud.google.com/)
2. Selecciona tu proyecto
3. Ve a "APIs y servicios" → "Biblioteca"
4. Busca "Directions API"
5. Haz clic en "Habilitar"

## 🎨 Personalización de la Ruta

El componente `MapViewDirections` permite personalizar:

### Ancho de línea (strokeWidth)
```jsx
<MapViewDirections
  strokeWidth={5}
  // ...otras props
/>
```

### Color de línea (strokeColor)
```jsx
<MapViewDirections
  strokeColor="hotpink"
  // o usando colores hex
  strokeColor="#3b82f6"
  // ...otras props
/>
```

### Precisión de la ruta
```jsx
<MapViewDirections
  precision="high" // o "low"
  // ...otras props
/>
```

### Optimizar puntos intermedios
```jsx
<MapViewDirections
  optimizeWaypoints={true}
  // ...otras props
/>
```

## 📍 Marcadores

Se pueden agregar marcadores para origen y destino usando el componente `Marker` de `react-native-maps`:

```jsx
<Marker
  coordinate={origin}
  title="Origen"
  description="Punto de partida"
  pinColor="green"
/>

<Marker
  coordinate={destination}
  title="Destino"
  description="Punto de llegada"
  pinColor="red"
/>
```

## 🔄 Callbacks útiles

### onReady
Se ejecuta cuando la ruta se ha calculado exitosamente:

```jsx
const handleDirectionsReady = (result) => {
  console.log('Distancia:', result.distance, 'km');
  console.log('Duración:', result.duration, 'min');
  console.log('Coordenadas:', result.coordinates);
  
  // Ajustar el mapa para mostrar toda la ruta
  mapRef.current.fitToCoordinates(result.coordinates, {
    edgePadding: { top: 50, right: 50, bottom: 50, left: 50 },
    animated: true,
  });
};

<MapViewDirections
  onReady={handleDirectionsReady}
  // ...otras props
/>
```

### onError
Se ejecuta si hay un error al calcular la ruta:

```jsx
const handleDirectionsError = (error) => {
  console.error('Error al calcular la ruta:', error);
};

<MapViewDirections
  onError={handleDirectionsError}
  // ...otras props
/>
```

## 🚀 Integración con tu aplicación

Para integrar rutas en tus pantallas existentes:

1. **Sin modificar HomeMap**: Usa el componente `MapWithRoute`

2. **Extendiendo HomeMap**: Pasa las props `showRoute`, `origin` y `destination`

3. **Integrando con búsqueda**: Combina con `DestinationSearch` para obtener coordenadas dinámicas:

```jsx
const [origin, setOrigin] = useState(null);
const [destination, setDestination] = useState(null);

// Al seleccionar un lugar en DestinationSearch:
const handlePlaceSelected = (place) => {
  const coords = {
    latitude: place.location.latitude,
    longitude: place.location.longitude,
  };
  setDestination(coords);
};

return (
  <HomeMap
    showRoute={origin && destination}
    origin={origin}
    destination={destination}
  />
);
```

## 🎓 Referencias

- [react-native-maps-directions](https://github.com/bramus/react-native-maps-directions)
- [react-native-maps](https://github.com/react-native-maps/react-native-maps)
- [Google Directions API](https://developers.google.com/maps/documentation/directions/overview)

## ✅ Checklist

- [x] Instalada biblioteca `react-native-maps-directions`
- [x] Creado componente `MapWithRoute`
- [x] Actualizado `HomeMap` con soporte de rutas
- [x] Creadas pantallas de ejemplo
- [ ] Habilitar Directions API en Google Cloud Console
- [ ] Probar en dispositivo/emulador
- [ ] Integrar con navegación de la app
