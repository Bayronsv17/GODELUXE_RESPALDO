import { useCallback } from 'react';
import { markDriverOnboardingCompleted } from '../services/onboardingService';
import type { OnboardingExitReason } from '../types';

export const useOnboardingCompletion = ({
  userId,
  close,
}: {
  userId?: string | null;
  close: () => void;
}) => useCallback((reason: OnboardingExitReason) => {
  if (reason === 'closed' || !userId) {
    close();
    return;
  }
  markDriverOnboardingCompleted(userId)
    .catch(() => undefined)
    .finally(close);
}, [close, userId]);
