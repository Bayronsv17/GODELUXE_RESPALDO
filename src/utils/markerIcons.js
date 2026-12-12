// Mapeo de tipos de coches a imágenes de marcadores
// Las imágenes están en src/assets/cars/

export const getMarkerIcon = (carType) => {
  const iconMap = {
    'Go Taxi': require('../assets/cars/Go-Taxi.png'),
    'Go Select': require('../assets/cars/Go-Select.png'),
    'Go Deluxe': require('../assets/cars/Go-Deluxe.png'),
    'Go Crew': require('../assets/cars/Go-Crew.png'),
    'Go Green': require('../assets/cars/Go-Green.png'),
    'Go Moto': require('../assets/images/top-UberX.png'),
  };

  return iconMap[carType] || iconMap['Go Taxi'];
};

// Opcional: Mapeo de tipos a colores para marcadores con texto
export const getMarkerColor = (carType) => {
  const colorMap = {
    'Go Taxi': '#000000',
    'Go Select': '#36b37e',
    'Go Deluxe': '#36b37e',
    'Go Crew': '#3498db',
    'Go Moto': '#ea580c',
    'Go Green': '#16a34a',
    // Legacy aliases
    UberX: '#000000',
    Comfort: '#36b37e',
    Black: '#36b37e',
    XL: '#3498db',
    Moto: '#ea580c',
    Green: '#16a34a',
    UberXL: '#3498db',
  };

  return colorMap[carType] || '#000000';
};

// Opcional: Obtener nombre legible del tipo de coche
export const getCarTypeName = (carType) => {
  const nameMap = {
    'Go Taxi': 'GO TAXI',
    'Go Select': 'GO SELECT',
    'Go Deluxe': 'GO DELUXE',
    'Go Crew': 'GO CREW',
    'Go Moto': 'GO MOTO',
    'Go Green': 'GO GREEN',
    // Legacy aliases
    UberX: 'Uber X',
    Comfort: 'Comfort',
    Black: 'Black',
    XL: 'XL',
    Moto: 'Moto',
    Green: 'Green',
    UberXL: 'Uber XL',
  };

  return nameMap[carType] || carType;
};
