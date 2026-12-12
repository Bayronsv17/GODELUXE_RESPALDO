/**
 * @format
 *
 * Test del cross-check stripeAccountHint en useSetupPaymentSheet.
 */

jest.mock('../src/services/paymentIntentService', () => ({
  createSetupPaymentMethod: jest.fn(),
  getCachedSetupIntent: jest.fn(() => null),
  setCachedSetupIntent: jest.fn(),
  invalidateSetupIntentCache: jest.fn(),
}));

jest.mock('../src/services/stripeCustomerStore', () => ({
  setStoredStripeCustomerId: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@stripe/stripe-react-native', () => {
  const mockShared = require('./testutils/stripeReactNative');
  return mockShared;
});

jest.mock(
  '../src/config/env',
  () => ({
    __esModule: true,
    default: {
      STRIPE_PUBLISHABLE_KEY: 'pk_test_51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz',
    },
    config: {
      STRIPE_PUBLISHABLE_KEY: 'pk_test_51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz',
    },
    STRIPE_PUBLISHABLE_KEY: 'pk_test_51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz',
  }),
  { virtual: false },
);

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useSetupPaymentSheet } from '../src/hooks/useSetupPaymentSheet';
import { createSetupPaymentMethod } from '../src/services/paymentIntentService';

const mockedCreateSetupPaymentMethod = jest.mocked(createSetupPaymentMethod);

let mockInitPaymentSheet: jest.Mock;
let mockPresentPaymentSheet: jest.Mock;

beforeAll(() => {
  const stripeMock = require('./testutils/stripeReactNative');
  mockInitPaymentSheet = stripeMock.mockInitPaymentSheet;
  mockPresentPaymentSheet = stripeMock.mockPresentPaymentSheet;
});

const DEFAULT_OPTIONS = {
  userId: 'user-1',
  customerId: 'cus_test123',
  orderId: 'order-1',
  tripId: 'trip-1',
};

const ACCOUNT_PREFIX = '51FAKEKEYFORTESTS1234567890abcdefghijklmnopqrstuvwxyz';

const MOCK_VALID_RESPONSE = {
  setupIntentId: 'seti_1_test',
  setupIntentClientSecret: 'seti_1_test_secret_xxx',
  customerId: 'cus_test123',
  customerEphemeralKeySecret: 'eph_key_test_xxx',
  stripeAccountHint: ACCOUNT_PREFIX,
  status: 'requires_payment_method',
};

const MountHook: React.FC = () => {
  const { initAndPresent } = useSetupPaymentSheet();

  React.useEffect(() => {
    initAndPresent(DEFAULT_OPTIONS);
  }, [initAndPresent]);

  return null;
};

const mountInComponent = async (): Promise<ReactTestRenderer> => {
  let renderer: ReactTestRenderer;
  await act(async () => {
    renderer = create(<MountHook />);
  });
  return renderer!;
};

describe('useSetupPaymentSheet - stripeAccountHint cross-check', () => {
  beforeEach(() => {
    mockedCreateSetupPaymentMethod.mockReset();
    mockInitPaymentSheet.mockReset();
    mockInitPaymentSheet.mockResolvedValue({ error: undefined });
    mockPresentPaymentSheet.mockReset();
    mockPresentPaymentSheet.mockResolvedValue({ error: { code: 'Canceled' } });
  });

  test('calls initPaymentSheet when accounts match', async () => {
    mockedCreateSetupPaymentMethod.mockResolvedValue(MOCK_VALID_RESPONSE);

    await mountInComponent();

    expect(mockInitPaymentSheet).toHaveBeenCalled();
  });

  test('calls initPaymentSheet when stripeAccountHint is missing (backward compat)', async () => {
    const { stripeAccountHint, ...responseWithoutHint } = MOCK_VALID_RESPONSE;
    mockedCreateSetupPaymentMethod.mockResolvedValue(responseWithoutHint);

    await mountInComponent();

    expect(mockInitPaymentSheet).toHaveBeenCalled();
  });
});
