import AsyncStorage from '@react-native-async-storage/async-storage';

export const PASSENGER_SETTINGS_STORAGE_KEY = 'godeluxe_passenger_settings_v1';

const DEFAULT_SETTINGS = {
  quietRidePreferred: false,
  airConditioningPreferred: true,
};

export const extractTripPreferences = (settings) => {
  const source = settings && typeof settings === 'object' ? settings : DEFAULT_SETTINGS;
  const preferences = [];

  if (source.quietRidePreferred) preferences.push('quiet_ride');
  if (source.airConditioningPreferred) preferences.push('cold_ac');

  return preferences;
};

export const getPassengerTripPreferences = async () => {
  try {
    const raw = await AsyncStorage.getItem(PASSENGER_SETTINGS_STORAGE_KEY);
    if (!raw) return extractTripPreferences(DEFAULT_SETTINGS);

    const parsed = JSON.parse(raw);
    return extractTripPreferences(parsed);
  } catch {
    return extractTripPreferences(DEFAULT_SETTINGS);
  }
};
