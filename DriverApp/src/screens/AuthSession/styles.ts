import { StyleSheet } from 'react-native';
import { C } from '../../theme/colors';
import { T } from '../../theme/typography';

export const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgPrimary,
  },
  rootContent: {
    flex: 1,
    backgroundColor: C.bgPrimary,
  },
  topNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    minHeight: 56,
    paddingVertical: 10,
  },
  backButton: {
    padding: 4,
    marginLeft: -4,
  },
  backButtonPlaceholder: {
    width: 36,
    height: 36,
  },
  tertiaryText: {
    color: C.textPrimary,
    fontWeight: 'bold',
    fontSize: 16,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 28,
    flexGrow: 1,
  },
  brandContainer: {
    alignItems: 'center',
    marginBottom: 40,
    marginTop: 20,
  },
  logoImage: {
    width: 220,
    height: 60,
  },
  mainCard: {
    flex: 1,
  },
  title: {
    color: C.textPrimary,
    ...T.h2,
    marginBottom: 30,
    textAlign: 'center',
  },
  wizardTitle: {
    color: C.textPrimary,
    ...T.h1,
    fontSize: 32,
    marginBottom: 10,
    fontWeight: '800',
    flexShrink: 1,
  },
  wizardSubtitle: {
    color: C.textSecond,
    ...T.body,
    marginBottom: 30,
  },
  cleanInput: {
    color: C.textPrimary,
    fontSize: 16,
    paddingVertical: 12,
    marginBottom: 6,
    minWidth: 0,
  },
  phoneInputRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  phonePrefix: {
    color: C.textPrimary,
    fontSize: 16,
    fontWeight: '600',
    marginRight: 12,
  },
  phoneInput: {
    color: C.textPrimary,
    flex: 1,
    fontSize: 16,
    paddingVertical: 12,
  },
  wizardLargeInput: {
    color: C.textPrimary,
    fontSize: 24,
    paddingVertical: 12,
    marginBottom: 6,
    letterSpacing: 1.5,
    minWidth: 0,
  },
  cleanDivider: {
    height: 1,
    backgroundColor: C.gold,
    marginBottom: 20,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  eyeIcon: {
    padding: 10,
    marginRight: -10,
  },
  helperText: {
    color: C.textMuted,
    fontSize: 13,
  },
  linkText: {
    color: C.textMuted,
    fontSize: 14,
  },
  linkTextDark: {
    color: C.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  errorBanner: {
    flexDirection: 'row',
    backgroundColor: '#FFF4F4',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
    marginBottom: 14,
    elevation: 0,
    borderWidth: 1,
    borderColor: '#F1C5C5',
  },
  errorIcon: {
    marginRight: 10,
  },
  errorBannerText: {
    color: '#5C2323',
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 19,
    flex: 1,
  },
  spacer: {
    flex: 1,
    minHeight: 40,
  },
  loginActions: {
    marginTop: 36,
  },
  primaryButton: {
    backgroundColor: C.gold,
    borderRadius: 12,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 0,
  },
  disabledButton: {
    backgroundColor: '#E5E5EA',
    shadowOpacity: 0,
    elevation: 0,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
  secondaryButton: {
    backgroundColor: C.bgPrimary,
    borderColor: C.textPrimary,
    borderRadius: 12,
    borderWidth: 1.5,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  secondaryButtonDisabled: {
    borderColor: '#C7C7CC',
  },
  secondaryButtonText: {
    color: C.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  footerRow: {
    marginTop: 40,
    alignItems: 'center',
  },
  otpContainer: {
    marginTop: 20,
    width: '100%',
    justifyContent: 'center',
  },
  otpSlots: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
    width: '100%',
  },
  otpSlot: {
    flex: 1,
    maxWidth: 46,
    minWidth: 0,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: C.borderMd,
  },
  otpSlotActive: {
    borderBottomWidth: 2,
    borderBottomColor: C.gold,
  },
  otpDigit: {
    fontSize: 30,
    fontWeight: '300',
    color: C.textPrimary,
    textAlign: 'center',
  },
  otpDigitPlaceholder: {
    color: C.textMuted,
  },
  otpHiddenInput: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
});
