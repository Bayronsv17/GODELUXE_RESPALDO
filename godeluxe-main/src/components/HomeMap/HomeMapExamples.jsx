// EJEMPLOS AVANZADOS: Uso del Componente HomeMap
// ============================================

import React, { useState, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity, Text } from 'react-native';
import HomeMap from '../components/HomeMap';
import carsData from '../assets/data/cars';

// ============================================
// EJEMPLO 1: HomeMap Básico
// ============================================
export const BasicMapExample = () => {
  return (
    <View style={styles.container}>
      <HomeMap />
    </View>
  );
};

// ============================================
// EJEMPLO 2: HomeMap con Props Personalizadas
// ============================================
export const CustomCarsExample = () => {
  const customCars = [
    {
      id: '100',
      type: 'UberX',
      latitude: 28.450627,
      longitude: -16.263045,
      heading: 130,
    },
    {
      id: '101',
      type: 'Comfort',
      latitude: 28.456312,
      longitude: -16.252929,
      heading: 0,
    },
  ];

  return (
    <View style={styles.container}>
      <HomeMap cars={customCars} />
    </View>
  );
};

// ============================================
// EJEMPLO 3: HomeMap con Actualización en Tiempo Real
// ============================================
export const RealTimeMapExample = () => {
  const [cars, setCars] = useState(carsData);

  useEffect(() => {
    // Simular actualización de posiciones cada 3 segundos
    const interval = setInterval(() => {
      setCars(prevCars =>
        prevCars.map(car => ({
          ...car,
          latitude: car.latitude + (Math.random() - 0.5) * 0.0005,
          longitude: car.longitude + (Math.random() - 0.5) * 0.0005,
        }))
      );
    }, 3000);

    return () => {
      clearInterval(interval);
    };
  }, []);

  return (
    <View style={styles.container}>
      <Text style={styles.header}>Coches en Tiempo Real</Text>
      <HomeMap cars={cars} />
    </View>
  );
};

// ============================================
// EJEMPLO 4: HomeMap con Filtro por Tipo
// ============================================
export const FilteredMapExample = () => {
  const [selectedType, setSelectedType] = useState('all');
  const [filteredCars, setFilteredCars] = useState(carsData);

  const carTypes = ['all', 'UberX', 'Comfort', 'UberXL'];

  useEffect(() => {
    if (selectedType === 'all') {
      setFilteredCars(carsData);
    } else {
      setFilteredCars(carsData.filter(car => car.type === selectedType));
    }
  }, [selectedType]);

  return (
    <View style={styles.container}>
      <View style={styles.filterContainer}>
        {carTypes.map(type => (
          <TouchableOpacity
            key={type}
            style={[
              styles.filterButton,
              selectedType === type && styles.filterButtonActive,
            ]}
            onPress={() => setSelectedType(type)}
          >
            <Text
              style={[
                styles.filterButtonText,
                selectedType === type && styles.filterButtonTextActive,
              ]}
            >
              {type === 'all' ? 'Todos' : type}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <HomeMap cars={filteredCars} />
    </View>
  );
};

// ============================================
// EJEMPLO 5: HomeMap con Búsqueda por Proximidad
// ============================================
export const ProximitySearchExample = () => {
  const [userLocation] = useState({
    latitude: 28.454,
    longitude: -16.258,
  });

  const [nearestCar, setNearestCar] = useState(null);

  useEffect(() => {
    // Calcular distancia entre dos puntos (Fórmula de Haversine simplificada)
    const calculateDistance = (lat1, lon1, lat2, lon2) => {
      const R = 6371; // Radio de la Tierra en km
      const dLat = (lat2 - lat1) * (Math.PI / 180);
      const dLon = (lon2 - lon1) * (Math.PI / 180);
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * (Math.PI / 180)) *
          Math.cos(lat2 * (Math.PI / 180)) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return R * c; // Distancia en km
    };

    // Encontrar el coche más cercano
    const nearest = carsData.reduce((prev, current) => {
      const prevDistance = calculateDistance(
        userLocation.latitude,
        userLocation.longitude,
        prev.latitude,
        prev.longitude
      );
      const currentDistance = calculateDistance(
        userLocation.latitude,
        userLocation.longitude,
        current.latitude,
        current.longitude
      );
      return currentDistance < prevDistance ? current : prev;
    });

    setNearestCar(nearest);
  }, [userLocation]);

  return (
    <View style={styles.container}>
      {nearestCar && (
        <View style={styles.nearestCarInfo}>
          <Text style={styles.nearestCarText}>
            Coche más cercano: {nearestCar.type} (ID: {nearestCar.id})
          </Text>
        </View>
      )}
      <HomeMap cars={carsData} />
    </View>
  );
};

// ============================================
// EJEMPLO 6: HomeMap con Control de UI
// ============================================
export const ControlledMapExample = () => {
  const [selectedCar, setSelectedCar] = useState(null);
  const [showDetails, setShowDetails] = useState(false);

  const handleSelectCar = (carId) => {
    const car = carsData.find(c => c.id === carId);
    setSelectedCar(car);
    setShowDetails(true);
  };

  return (
    <View style={styles.container}>
      <HomeMap cars={carsData} />
      {showDetails && selectedCar && (
        <View style={styles.detailsPanel}>
          <Text style={styles.detailsTitle}>Detalles del Coche</Text>
          <Text style={styles.detailsText}>ID: {selectedCar.id}</Text>
          <Text style={styles.detailsText}>Tipo: {selectedCar.type}</Text>
          <Text style={styles.detailsText}>
            Lat: {selectedCar.latitude.toFixed(6)}
          </Text>
          <Text style={styles.detailsText}>
            Lon: {selectedCar.longitude.toFixed(6)}
          </Text>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={() => setShowDetails(false)}
          >
            <Text style={styles.closeButtonText}>Cerrar</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

// ============================================
// ESTILOS
// ============================================
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    padding: 15,
    fontSize: 18,
    fontWeight: 'bold',
    backgroundColor: '#f5f5f5',
    textAlign: 'center',
  },
  filterContainer: {
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: '#f5f5f5',
    justifyContent: 'space-between',
  },
  filterButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#e0e0e0',
  },
  filterButtonActive: {
    backgroundColor: '#000',
  },
  filterButtonText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#333',
  },
  filterButtonTextActive: {
    color: '#fff',
  },
  nearestCarInfo: {
    backgroundColor: '#e3f2fd',
    padding: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#2196F3',
  },
  nearestCarText: {
    fontSize: 14,
    color: '#1565c0',
    fontWeight: '500',
  },
  detailsPanel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#fff',
    padding: 20,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: -2},
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 8,
  },
  detailsTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 10,
    color: '#000',
  },
  detailsText: {
    fontSize: 14,
    marginVertical: 5,
    color: '#666',
  },
  closeButton: {
    marginTop: 15,
    paddingVertical: 10,
    paddingHorizontal: 20,
    backgroundColor: '#000',
    borderRadius: 8,
    alignItems: 'center',
  },
  closeButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});

// ============================================
// EXPORTAR TODOS LOS EJEMPLOS
// ============================================
export default {
  BasicMapExample,
  CustomCarsExample,
  RealTimeMapExample,
  FilteredMapExample,
  ProximitySearchExample,
  ControlledMapExample,
};
