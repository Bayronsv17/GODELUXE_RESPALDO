/**
 * DriverInfo — Tipo que representa un conductor asignado a un viaje.
 *
 * Todos los campos provienen de AppSync (Order + Car + Provider models).
 * `rating` y `eta` son opcionales hasta que estén disponibles como campos reales.
 */
export interface DriverInfo {
  /** ID del usuario conductor (driverUsername del Order) */
  id: string;
  /** Nombre visible del conductor */
  name: string;
  /** Rating promedio del conductor — null si aún no hay valoraciones */
  rating: number | null;
  /** Tipo/categoría del vehículo */
  vehicleType: string;
  /** Placa real del vehículo si está disponible */
  licensePlate: string;
  /** Modelo comercial del vehículo si está disponible */
  vehicleModel?: string | null;
  /** ETA en minutos calculado desde la posición real del Car */
  eta: number | null;
  /** ID del Car record en AppSync */
  carId: string;
  /** GPS actual del conductor si ya fue resuelto */
  latitude?: number | null;
  longitude?: number | null;
  heading?: number | null;
  /** Ruta S3 (no URL) de la foto de perfil del Provider — null si no tiene */
  profilePhotoUri?: string | null;
}
