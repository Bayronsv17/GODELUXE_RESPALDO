import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getOnboardingDoneKey,
  hasCompletedDriverOnboarding,
  LEGACY_ONBOARDING_DONE_KEY,
  markDriverOnboardingCompleted,
} from '../src/services/onboardingService';

describe('driver onboarding persistence', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('stores completion independently for each driver', async () => {
    await markDriverOnboardingCompleted('driver-a');

    await expect(hasCompletedDriverOnboarding('driver-a')).resolves.toBe(true);
    await expect(hasCompletedDriverOnboarding('driver-b')).resolves.toBe(false);
    await expect(AsyncStorage.getItem(getOnboardingDoneKey('driver-a'))).resolves.toBe('1');
  });

  it('migrates the legacy device-wide key only to the active driver', async () => {
    await AsyncStorage.setItem(LEGACY_ONBOARDING_DONE_KEY, '1');

    await expect(hasCompletedDriverOnboarding('driver-a')).resolves.toBe(true);
    await expect(AsyncStorage.getItem(getOnboardingDoneKey('driver-a'))).resolves.toBe('1');
    await expect(AsyncStorage.getItem(LEGACY_ONBOARDING_DONE_KEY)).resolves.toBeNull();
    await expect(hasCompletedDriverOnboarding('driver-b')).resolves.toBe(false);
  });
});
