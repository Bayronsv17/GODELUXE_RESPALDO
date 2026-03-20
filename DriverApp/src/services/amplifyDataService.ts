import { client } from './amplifyConfig';
import { 
  listCarsByUser, 
  getOrderById, 
  listNewOrders, 
  listUnfulfilledOrders,
  ordersByCarId 
} from '../graphql/queries';
import { 
  createCar, 
  updateCar, 
  updateOrder 
} from '../graphql/mutations';
import { Car, Order } from '../types';

export const listUserCars = async (userId: string): Promise<Car[]> => {
  const { data }: any = await client.graphql({
    query: listCarsByUser,
    variables: { userId },
  });
  return data?.listCars?.items || [];
};

export const createDriverCar = async (input: any): Promise<Car> => {
  const { data }: any = await client.graphql({
    query: createCar,
    variables: { input },
  });
  return data?.createCar;
};

export const updateDriverCar = async (input: any): Promise<Car> => {
  const { data }: any = await client.graphql({
    query: updateCar,
    variables: { input },
  });
  return data?.updateCar;
};

export const getOrder = async (id: string): Promise<Order | null> => {
  const { data }: any = await client.graphql({
    query: getOrderById,
    variables: { id },
  });
  return data?.getOrder;
};

export const updateOrderData = async (input: any): Promise<Order> => {
  const { data }: any = await client.graphql({
    query: updateOrder,
    variables: { input },
  });
  return data?.updateOrder;
};

export const fetchNewOrders = async (): Promise<Order[]> => {
  const { data }: any = await client.graphql({
    query: listNewOrders,
  });
  // El filtro debería estar en la consulta, pero nos aseguramos de que coincida con PENDING
  return (data?.listNewOrders?.items || []).filter((o: any) => o.status === 'PENDING');
};

export const fetchUnfulfilledOrders = async (carId: string): Promise<Order[]> => {
  const { data }: any = await client.graphql({
    query: listUnfulfilledOrders,
    variables: { carId },
  });
  return data?.listUnfulfilledOrders?.items || [];
};

export const fetchCarOrders = async (carId: string, limit = 20): Promise<Order[]> => {
  const { data }: any = await client.graphql({
    query: ordersByCarId,
    variables: { carId, limit },
  });
  return data?.ordersByCarId?.items || [];
};
