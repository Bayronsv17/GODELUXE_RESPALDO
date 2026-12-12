/**
 * Shared mock for @stripe/stripe-react-native.
 * Defined in a separate file so jest.mock() factory
 * can reference stable mock functions without hoisting issues.
 */

const mockInitPaymentSheet = jest.fn();
const mockPresentPaymentSheet = jest.fn();

module.exports = {
  useStripe: () => ({
    initPaymentSheet: mockInitPaymentSheet,
    presentPaymentSheet: mockPresentPaymentSheet,
  }),
  mockInitPaymentSheet,
  mockPresentPaymentSheet,
};
