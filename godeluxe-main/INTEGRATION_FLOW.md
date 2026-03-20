# Flujo de Reserva de Viaje con Rutas - Guía de Implementación

## 🎯 Flujo Integrado

Tu aplicación ahora tiene un flujo completo de reserva de viaje con visualización de rutas:

```
1. DestinationSearch (Búsqueda) 
   ↓
2. (Usuario selecciona origen y destino)
   ↓
3. SearchResults (Mapa con ruta + coches disponibles)
```

## 📁 Componentes del Flujo

### 1. `RideBookingFlow` (Contenedor Principal)
**Ubicación**: `src/screens/RideBookingFlow/index.jsx`

Este componente orquesta todo el flujo:
- Maneja el estado de origen y destino
- Muestra `DestinationSearch` para la búsqueda
- Cambia automáticamente a `SearchResults` cuando ambos están seleccionados
- Pasa las coordenadas a `SearchResults` para dibujar la ruta

### 2. `DestinationSearch` (Actualizado)
**Ubicación**: `src/screens/DestinationSearch/index.jsx`

Ahora acepta callbacks opcionales:
- `onOriginSelected(data, details)`: Se llama cuando se selecciona el origen
- `onDestinationSelected(data, details)`: Se llama cuando se selecciona el destino

Cuando ambos están seleccionados, notifica al componente padre con las coordenadas.

### 3. `SearchResults` (Actualizado)
**Ubicación**: `src/screens/SearchResults/index.jsx`

Ahora acepta props opcionales para mostrar rutas:
- `origin`: Objeto con `{latitude, longitude}` del punto de partida
- `destination`: Objeto con `{latitude, longitude}` del punto de llegada

Si se proporcionan ambos, muestra automáticamente la ruta en el mapa.

### 4. `HomeMap` (Actualizado)
**Ubicación**: `src/components/HomeMap/index.jsx`

Renderiza el mapa con:
- Coches disponibles (marcadores personalizados)
- Ruta entre origen y destino (si `showRoute=true`)
- Marcadores de origen (verde) y destino (rojo)

## 🚀 Cómo Funciona

### Paso 1: Usuario busca lugares
```jsx
// El usuario ve DestinationSearch
<DestinationSearch 
  onOriginSelected={handleOriginSelected}
  onDestinationSelected={handleDestinationSelected}
/>
```

### Paso 2: Usuario selecciona origen
```
Usuario escribe: "Aeropuerto Tenerife Sur"
↓
Selecciona de la lista
↓
Se guarda: { latitude: 28.044, longitude: -16.572 }
```

### Paso 3: Usuario selecciona destino
```
Usuario escribe: "Plaza de España"
↓
Selecciona de la lista
↓
Se guarda: { latitude: 28.464, longitude: -16.251 }
↓
Automáticamente cambia a SearchResults
```

### Paso 4: Se muestra el mapa con la ruta
```jsx
<SearchResults 
  origin={{ latitude: 28.044, longitude: -16.572 }}
  destination={{ latitude: 28.464, longitude: -16.251 }}
/>
```

El mapa muestra:
- ✅ Ruta dibujada en azul entre origen y destino
- ✅ Marcador verde en el origen
- ✅ Marcador rojo en el destino
- ✅ Coches disponibles en el área
- ✅ Bottom sheet con tipos de Uber

## 🔧 Configuración en App.tsx

```tsx
import RideBookingFlow from './src/screens/RideBookingFlow';

function App(): React.JSX.Element {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar barStyle="dark-content"/>
      <RideBookingFlow />
    </GestureHandlerRootView>
  );
}
```

## 🎨 Personalización

### Cambiar el color de la ruta
En `SearchResults`:
```jsx
<HomeMap 
  showRoute={showRoute}
  origin={origin}
  destination={destination}
  routeStrokeWidth={5}
  routeStrokeColor="#FF4081"  // ← Cambiar color (hotpink, #3b82f6, etc.)
/>
```

### Ajustar el grosor de la línea
```jsx
<HomeMap 
  routeStrokeWidth={8}  // ← Más gruesa (default: 5)
/>
```

## 📊 Datos Disponibles

Cuando la ruta se calcula, puedes acceder a:
- **Distancia**: Total en kilómetros
- **Duración**: Tiempo estimado en minutos
- **Coordenadas**: Array de puntos de la ruta

Estos datos se imprimen en la consola. Para usarlos en tu UI:

```jsx
const handleDirectionsReady = (result) => {
  console.log('Distancia:', result.distance, 'km');
  console.log('Duración:', result.duration, 'min');
  
  // Puedes mostrarlos en la UI
  setTripDistance(result.distance);
  setTripDuration(result.duration);
};
```

## 🐛 Troubleshooting

### La ruta no aparece
1. Verifica que Directions API esté habilitada en Google Cloud Console
2. Revisa la consola por errores de API
3. Verifica que las coordenadas sean válidas

### El mapa no se ajusta a la ruta
- El ajuste automático ocurre en la callback `onReady` de `MapViewDirections`
- Si no ves toda la ruta, ajusta los `edgePadding` en `HomeMap`

### Los coches no se ven
- Si la ruta es muy larga, el mapa se aleja mucho
- Los coches siguen ahí, solo necesitas hacer zoom

## 🔄 Próximos Pasos

1. **Agregar botón de "Volver"** en SearchResults para regresar a la búsqueda
2. **Mostrar distancia y duración** en el bottom sheet
3. **Calcular precio** basado en la distancia
4. **Agregar waypoints** si hay paradas intermedias
5. **Animación de transición** entre pantallas

## ✅ Checklist

- [x] Instalada biblioteca `react-native-maps-directions`
- [x] HomeMap actualizado con soporte de rutas
- [x] SearchResults actualizado para recibir coordenadas
- [x] DestinationSearch actualizado con callbacks
- [x] Creado RideBookingFlow para orquestar el flujo
- [x] Integrado en App.tsx
- [x] Directions API habilitada
- [ ] Probar en dispositivo/emulador
- [ ] Agregar feedback visual durante carga
- [ ] Implementar navegación hacia atrás
