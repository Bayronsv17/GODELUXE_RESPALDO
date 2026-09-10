import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';

export const saveSecureData = async (key: string, value: string): Promise<void> => {
  try {
    await Keychain.setGenericPassword(key, value, { service: key });
  } catch (error) {
    throw new Error(`SECURE_STORAGE_WRITE_FAILED:${error instanceof Error ? error.name : 'unknown'}`);
  }
};

export const getSecureData = async (key: string): Promise<string | null> => {
  try {
    const credentials = await Keychain.getGenericPassword({ service: key });
    if (credentials && credentials.password) {
      return credentials.password;
    }
    // One-time migration from versions that used plaintext AsyncStorage.
    const oldData = await AsyncStorage.getItem(key);
    if (oldData) {
      try {
        await saveSecureData(key, oldData);
        await AsyncStorage.removeItem(key);
        return oldData;
      } catch {
        // Never retain or return sensitive plaintext when encryption is not
        // available. The user can safely sign in or fill the draft again.
        await AsyncStorage.removeItem(key);
        return null;
      }
    }
    return null;
  } catch {
    return null;
  }
};

export const purgeLegacyInsecureData = (key: string): Promise<void> =>
  AsyncStorage.removeItem(key);

export const removeSecureData = async (key: string): Promise<void> => {
  try {
    await Keychain.resetGenericPassword({ service: key });
    await AsyncStorage.removeItem(key);
  } catch {
    await AsyncStorage.removeItem(key);
  }
};
