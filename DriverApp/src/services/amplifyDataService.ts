import { client } from './amplifyConfig';
import { Car, Order } from '../types';

export const listUserCars = async (userId: string): Promise<Car[]> => {
  const { data, errors }: any = await client.models.Car.list({
    filter: { driverUsername: { eq: userId } }
  });
  if (errors) console.warn(errors);
  return data || [];
};

export const createDriverCar = async (input: any): Promise<Car> => {
  const { data, errors }: any = await client.models.Car.create(input);
  if (errors) console.warn(errors);
  return data;
};

export const updateDriverCar = async (input: any): Promise<Car> => {
  const { data, errors }: any = await client.models.Car.update(input);
  if (errors) console.warn(errors);
  return data;
};

export const getOrder = async (id: string): Promise<Order | null> => {
  const { data, errors }: any = await client.models.Order.get({ id });
  if (errors) console.warn(errors);
  return data;
};

export const updateOrderData = async (input: any): Promise<Order> => {
  const { data, errors }: any = await client.models.Order.update(input);
  if (errors) console.warn(errors);
  return data;
};

export const fetchNewOrders = async (): Promise<Order[]> => {
  const { data, errors }: any = await client.models.Order.list({
    filter: { status: { eq: 'PENDING' } }
  });
  if (errors) console.warn(errors);
  return data || [];
};

export const fetchUnfulfilledOrders = async (carId: string): Promise<Order[]> => {
  const { data, errors }: any = await client.models.Order.list({
    filter: { carId: { eq: carId }, status: { ne: 'COMPLETED' } }
  });
  if (errors) console.warn(errors);
  return data || [];
};

export const fetchCarOrders = async (carId: string, limit = 20): Promise<Order[]> => {
  const { data, errors }: any = await client.models.Order.list({
    filter: { carId: { eq: carId } },
    limit
  });
  if (errors) console.warn(errors);
  return data || [];
};
