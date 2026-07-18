import AsyncStorage from '@react-native-async-storage/async-storage';

export const LEGACY_ONBOARDING_DONE_KEY = '@godeluxe_onboarding_done';
export const ONBOARDING_KEY_VERSION = 'v2';

export const getOnboardingDoneKey = (userId: string) =>
  `@godeluxe_onboarding:${ONBOARDING_KEY_VERSION}:${userId}`;

export async function hasCompletedDriverOnboarding(userId: string): Promise<boolean> {
  const userKey = getOnboardingDoneKey(userId);
  const completed = await AsyncStorage.getItem(userKey);
  if (completed === '1') return true;

  const legacyCompleted = await AsyncStorage.getItem(LEGACY_ONBOARDING_DONE_KEY);
  if (legacyCompleted !== '1') return false;

  // Attribute the old device-wide completion to the currently active driver,
  // then remove it so another account on the same device gets its own guide.
  await AsyncStorage.setItem(userKey, '1');
  await AsyncStorage.removeItem(LEGACY_ONBOARDING_DONE_KEY);
  return true;
}

export async function markDriverOnboardingCompleted(userId: string): Promise<void> {
  await AsyncStorage.setItem(getOnboardingDoneKey(userId), '1');
}
