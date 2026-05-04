/**
 * restOrderService.ts
 *
 * Capa de compatibilidad — re-exporta las funciones de amplifyDataService
 * para que los imports existentes en hooks y pantallas no cambien.
 *
 * TODO: una vez que todos los archivos importen directamente de amplifyDataService,
 * este archivo puede eliminarse.
 */

export {
  fetchNewOrders,
  fetchUnfulfilledOrders,
  updateOrderData,
  updateDriverCar,
  getOrder,
  listUserCars,
  createDriverCar,
  fetchCompletedOrders,
  updateDriverLocation,
} from './amplifyDataService';
