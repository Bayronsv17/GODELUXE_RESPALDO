import AsyncStorage from '@react-native-async-storage/async-storage';

const STRIPE_CUSTOMER_PREFIX = 'godeluxe.stripe.customer.v1';

const buildKey = (userId: string): string => {
  const normalizedUserId = userId.trim();
  return `${STRIPE_CUSTOMER_PREFIX}:${normalizedUserId}`;
};

export const getStoredStripeCustomerId = async (userId: string): Promise<string | null> => {
  const key = buildKey(userId);
  const value = await AsyncStorage.getItem(key);
  return value?.trim() || null;
};

export const setStoredStripeCustomerId = async (userId: string, customerId: string): Promise<void> => {
  const key = buildKey(userId);
  const normalizedCustomerId = customerId.trim();

  if (!normalizedCustomerId) return;

  await AsyncStorage.setItem(key, normalizedCustomerId);
};

export const clearStoredStripeCustomerId = async (userId: string): Promise<void> => {
  const key = buildKey(userId);
  await AsyncStorage.removeItem(key);
};