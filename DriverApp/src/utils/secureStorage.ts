import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';

export const saveSecureData = async (key: string, value: string): Promise<void> => {
  try {
    await Keychain.setGenericPassword(key, value, { service: key });
  } catch (error) {
    console.warn('[SecureStorage] Fallback to AsyncStorage for save', error);
    await AsyncStorage.setItem(key, value);
  }
};

export const getSecureData = async (key: string): Promise<string | null> => {
  try {
    const credentials = await Keychain.getGenericPassword({ service: key });
    if (credentials && credentials.password) {
      return credentials.password;
    }
    // Fallback: check if it was in AsyncStorage before the migration
    const oldData = await AsyncStorage.getItem(key);
    if (oldData) {
      // Migrate to Keychain automatically
      await saveSecureData(key, oldData);
      await AsyncStorage.removeItem(key);
      return oldData;
    }
    return null;
  } catch (error) {
    console.warn('[SecureStorage] Fallback to AsyncStorage for get', error);
    return await AsyncStorage.getItem(key);
  }
};

export const removeSecureData = async (key: string): Promise<void> => {
  try {
    await Keychain.resetGenericPassword({ service: key });
    await AsyncStorage.removeItem(key);
  } catch (error) {
    await AsyncStorage.removeItem(key);
  }
};
