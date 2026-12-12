# Guía: Renderizar Múltiples Marcadores de Coches en React Native Maps

## 📋 Descripción General
Esta guía explica cómo renderizar múltiples marcadores de coches en un mapa usando **react-native-maps** con imágenes personalizadas según el tipo de coche.

---

## 📁 Estructura de Archivos

```
src/
├── assets/
│   ├── data/
│   │   └── cars.js                 # Datos de coches
│   └── images/
│       ├── UberX.jpeg
│       ├── Comfort.jpeg
│       └── UberXL.jpeg
├── components/
│   └── HomeMap/
│       └── index.jsx               # Componente principal del mapa
└── utils/
    └── markerIcons.js              # Funciones de utilidad para iconos
```

---

## 🚗 Estructura de Datos de Coches

El archivo `src/assets/data/cars.js` contiene un array con los datos de los coches:

```javascript
export default [
  {
    id: '0',
    type: 'UberX',                   // Tipo de coche (afecta al icono)
    latitude: 28.450627,             // Latitud
    longitude: -16.263045,           // Longitud
    heading: 130,                    // Dirección (opcional)
  },
  {
    id: '1',
    type: 'Comfort',
    latitude: 28.456312,
    longitude: -16.252929,
    heading: 0,
  },
  // ... más coches
];
```

---

## 🗺️ Utilidades: markerIcons.js

El archivo `src/utils/markerIcons.js` mapea tipos de coches a sus imágenes:

```javascript
// Obtener imagen del marcador según el tipo de coche
getMarkerIcon('UberX')   // → require('../assets/images/UberX.jpeg')
getMarkerIcon('Comfort') // → require('../assets/images/Comfort.jpeg')

// Obtener color del marcador (opcional)
getMarkerColor('UberX')  // → '#000000'

// Obtener nombre legible del tipo
getCarTypeName('UberX')  // → 'Uber X'
```

---

## 🗺️ Componente HomeMap

### Importaciones Clave:
```jsx
import MapView, { PROVIDER_GOOGLE, Marker } from 'react-native-maps';
import carsData from '../../assets/data/cars';
import { getMarkerIcon, getCarTypeName } from '../../utils/markerIcons';
```

### Renderización de Marcadores:

```jsx
{/* Renderizar cada coche como un Marker con imagen personalizada */}
{cars && cars.map((car) => (
    <Marker
        key={car.id}
        coordinate={{
            latitude: car.latitude,
            longitude: car.longitude,
        }}
        title={getCarTypeName(car.type)}           // "Uber X", "Comfort", etc.
        description={`Tipo: ${car.type}`}
        onPress={() => setSelectedMarkerId(car.id)} // Seleccionar al tocar
    >
        {/* Imagen personalizada del marcador */}
        <Image
            source={getMarkerIcon(car.type)}        // Imagen según tipo
            style={[
                styles.markerImage,
                selectedMarkerId === car.id && styles.markerImageSelected,
            ]}
            resizeMode="contain"
        />
    </Marker>
))}
```

### Props Важных del Componente:

| Prop | Tipo | Descripción |
|------|------|-------------|
| `cars` | Array | Array de coches (por defecto usa `carsData`) |
| `selectedMarkerId` | String | ID del marcador seleccionado |
| `setSelectedMarkerId` | Function | Callback cuando se toca un marcador |

---

## 🎨 Estilos

```javascript
const styles = StyleSheet.create({
    markerImage: {
        width: 50,
        height: 50,
        borderRadius: 25,
        borderWidth: 2,
        borderColor: '#fff',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 3.84,
        elevation: 5,  // Sombra en Android
    },
    markerImageSelected: {
        width: 60,
        height: 60,
        borderRadius: 30,
        borderWidth: 3,
        borderColor: '#FFD700', // Borde dorado cuando está seleccionado
    },
});
```

---

## 💡 Cómo Agregar Nuevos Tipos de Coches

### Paso 1: Agregar datos en `cars.js`
```javascript
{
  id: '4',
  type: 'UberBlack',  // Nuevo tipo
  latitude: 28.455,
  longitude: -16.260,
  heading: 45,
}
```

### Paso 2: Agregar imagen en `assets/images/`
Coloca la imagen: `UberBlack.jpeg`

### Paso 3: Actualizar `markerIcons.js`
```javascript
export const getMarkerIcon = (carType) => {
  const iconMap = {
    UberX: require('../assets/images/UberX.jpeg'),
    Comfort: require('../assets/images/Comfort.jpeg'),
    UberXL: require('../assets/images/UberXL.jpeg'),
    UberBlack: require('../assets/images/UberBlack.jpeg'), // ✅ Nuevo
  };
  return iconMap[carType] || iconMap['UberX'];
};

export const getMarkerColor = (carType) => {
  const colorMap = {
    UberX: '#000000',
    Comfort: '#36b37e',
    UberXL: '#3498db',
    UberBlack: '#1a1a1a', // ✅ Nuevo
  };
  return colorMap[carType] || '#000000';
};

export const getCarTypeName = (carType) => {
  const nameMap = {
    UberX: 'Uber X',
    Comfort: 'Comfort',
    UberXL: 'Uber XL',
    UberBlack: 'Uber Black', // ✅ Nuevo
  };
  return nameMap[carType] || carType;
};
```

---

## 🚀 Uso en Otros Componentes

```javascript
import HomeMap from '../../components/HomeMap';

export default function HomeScreen() {
  return (
    <View style={{flex: 1}}>
      <HomeMap />
    </View>
  );
}
```

---

## ⚡ Consideraciones de Rendimiento

### Para listas grandes (> 50 coches):

**1. Usar `shouldRasterizeIOS` en MapView:**
```jsx
<MapView
  // ... otras props
  shouldRasterizeIOS={true}  // Mejora rendimiento en iOS
  zoomTapEnabled={false}     // Deshabilitar doble tap si no se necesita
>
```

**2. Implementar virtualización (FlatList):**
```jsx
import { FlatList } from 'react-native';

// Si necesitas una lista de coches junto con el mapa
<FlatList
  data={cars}
  renderItem={({ item }) => <CarListItem car={item} />}
  keyExtractor={(item) => item.id}
  getItemLayout={(data, index) => ({
    length: 80,
    offset: 80 * index,
    index,
  })}
/>
```

**3. Usar react-native-reanimated para animaciones suaves:**
```jsx
import Animated, { 
  useAnimatedStyle, 
  withSpring 
} from 'react-native-reanimated';

const animatedStyle = useAnimatedStyle(() => ({
  transform: [
    { scale: withSpring(selectedMarkerId === car.id ? 1.2 : 1) }
  ]
}));

<Animated.Image
  source={getMarkerIcon(car.type)}
  style={[styles.markerImage, animatedStyle]}
/>
```

---

## 🔄 Actualizar Posiciones en Tiempo Real

Si necesitas actualizar las posiciones de los coches en tiempo real:

```jsx
const HomeMap = ({ cars = carsData }) => {
    const [dynamicCars, setDynamicCars] = useState(cars);
    
    useEffect(() => {
        // Simular actualización de posiciones cada 5 segundos
        const interval = setInterval(() => {
            setDynamicCars(prevCars =>
                prevCars.map(car => ({
                    ...car,
                    latitude: car.latitude + (Math.random() - 0.5) * 0.001,
                    longitude: car.longitude + (Math.random() - 0.5) * 0.001,
                }))
            );
        }, 5000);
        
        return () => clearInterval(interval);
    }, []);
    
    // Luego usa dynamicCars en lugar de cars
    return (
        <MapView>
            {dynamicCars && dynamicCars.map((car) => (
                // ... renderizar marcadores
            ))}
        </MapView>
    );
};
```

---

## 📍 Centrar Mapa en Coches

```jsx
const fitMarkers = () => {
    if (cars && cars.length > 0 && mapRef.current) {
        const coordinates = cars.map(car => ({
            latitude: car.latitude,
            longitude: car.longitude,
        }));
        
        mapRef.current.fitToCoordinates(coordinates, {
            edgePadding: {
                top: 100,
                right: 100,
                bottom: 100,
                left: 100,
            },
            animated: true,
        });
    }
};

// Llamar al montar el componente
useEffect(() => {
    const timer = setTimeout(fitMarkers, 500);
    return () => clearTimeout(timer);
}, [cars]);
```

---

## ✅ Requisitos

- ✅ `react-native-maps` v1.27.1 (ya instalado)
- ✅ Google Maps API Key configurada
- ✅ Imágenes en `src/assets/images/`
- ✅ Datos de coches en `src/assets/data/cars.js`

---

## 🐛 Troubleshooting

| Problema | Solución |
|----------|----------|
| Los marcadores no aparecen | Verifica que Google Maps API esté configurado en `android/build.gradle` |
| Imágenes no se cargan | Usa rutas relativas correctas en `getMarkerIcon()` |
| Mapa muy lento | Reduce cantidad de marcadores o implementa virtualización |
| Marcadores se superponen | Ajusta `latitudeDelta` y `longitudeDelta` en region |

---

## 📚 Recursos

- [Documentación react-native-maps](https://github.com/react-native-maps/react-native-maps)
- [Documentación React Native Image](https://reactnative.dev/docs/image)
- [Google Maps Platform](https://developers.google.com/maps)
