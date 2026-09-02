import i18n from '../src/i18n';
import { translateAuthError } from '../src/screens/AuthSession/authErrorUtils';

const namedError = (name: string, message: string) => Object.assign(new Error(message), { name });

describe('email authentication error translations', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es');
  });

  it.each([
    ['CodeMismatchException', 'Invalid verification code', 'auth.errors.cognitoCodeMismatch'],
    ['ExpiredCodeException', 'Confirmation code expired', 'auth.errors.cognitoExpiredCode'],
    ['LimitExceededException', 'Attempt limit exceeded', 'auth.errors.cognitoLimitExceeded'],
    ['CodeDeliveryFailureException', 'Code delivery failed', 'auth.errors.emailDelivery'],
    ['InvalidPasswordException', 'Password does not conform to policy', 'auth.errors.passwordPolicy'],
    ['PasswordResetRequiredException', 'Password reset required', 'auth.errors.passwordResetRequired'],
    ['UserNotConfirmedException', 'User is not confirmed', 'auth.errors.cognitoUserNotConfirmed'],
    ['UserNotFoundException', 'User does not exist', 'auth.errors.cognitoUserNotFound'],
    ['NotAuthorizedException', 'Incorrect username or password', 'auth.errors.cognitoNotAuthorized'],
  ])('maps %s without exposing raw Cognito details', (name, message, translationKey) => {
    expect(translateAuthError(namedError(name, message))).toBe(i18n.t(translationKey));
  });

  it('keeps an already translated local validation message unchanged', () => {
    const localMessage = i18n.t('auth.errors.passwordPolicy');
    expect(translateAuthError(localMessage)).toBe(localMessage);
  });
});
