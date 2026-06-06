import { GOOGLE_MAPS_API_KEY } from '@env';

const geocodeCache: Record<string, string> = {};

/**
 * Convierte coordenadas (lat, lng) en una dirección legible usando la API de Google Maps.
 */
export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  if (geocodeCache[key]) {
    return geocodeCache[key];
  }

  if (!GOOGLE_MAPS_API_KEY) {
    console.warn('[geocodingUtils] No Google Maps API Key found');
    return 'Ubicación desconocida';
  }

  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${GOOGLE_MAPS_API_KEY}&language=es`;
    const response = await fetch(url);
    const data = await response.json();

    if (data.status === 'OK' && data.results.length > 0) {
      // Buscamos el primer resultado que NO sea un 'plus_code'
      const readableResult = data.results.find((res: any) => 
        !res.types.includes('plus_code') && 
        res.formatted_address.length > 10 // Evitar códigos cortos
      ) || data.results[0];

      const fullAddress = readableResult.formatted_address;
      
      // Limpiamos un poco para que no sea excesivamente largo
      // Si el resultado empieza por un código raro, intentamos el siguiente split
      const parts = fullAddress.split(',');
      let resultAddress = '';
      if (parts[0].includes('+') && parts.length > 1) {
        resultAddress = parts.slice(1, 3).join(',').trim();
      } else {
        resultAddress = parts.slice(0, 2).join(',').trim();
      }
      
      geocodeCache[key] = resultAddress;
      return resultAddress;
    }
    
    const fallback = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    geocodeCache[key] = fallback;
    return fallback;
  } catch (error) {
    console.warn('[geocodingUtils] Error:', error);
    return 'Error al obtener dirección';
  }
}

