// Mapeo de tipos de coches a imágenes de marcadores
// Las imágenes están en src/assets/images/

export const getMarkerIcon = (carType) => {
  const iconMap = {
    UberX: require('../assets/images/top-UberX.png'),
    Comfort: require('../assets/images/top-Comfort.png'),
    UberXL: require('../assets/images/top-UberXL.png'),
  };

  return iconMap[carType] || iconMap['UberX']; // Default a UberX si no existe el tipo
};

// Opcional: Mapeo de tipos a colores para marcadores con texto
export const getMarkerColor = (carType) => {
  const colorMap = {
    UberX: '#000000',
    Comfort: '#36b37e',
    UberXL: '#3498db',
  };

  return colorMap[carType] || '#000000';
};

// Opcional: Obtener nombre legible del tipo de coche
export const getCarTypeName = (carType) => {
  const nameMap = {
    UberX: 'Uber X',
    Comfort: 'Comfort',
    UberXL: 'Uber XL',
  };

  return nameMap[carType] || carType;
};
