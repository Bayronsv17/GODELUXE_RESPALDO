import { Platform, StyleSheet } from 'react-native';
import { C } from '../../theme/colors';
import { T } from '../../theme/typography';

export const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgPrimary,
  },
  topNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'ios' ? 50 : 20,
    paddingHorizontal: 20,
    height: 80,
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
    paddingBottom: 40,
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
  },
  wizardLargeInput: {
    color: C.textPrimary,
    fontSize: 26,
    paddingVertical: 12,
    marginBottom: 6,
    letterSpacing: 1.5,
  },
  cleanDivider: {
    height: 1,
    backgroundColor: C.gold,
    marginBottom: 20,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
    backgroundColor: '#1C1C1E',
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    marginBottom: 16,
    marginTop: 8,
    elevation: 0,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  errorIcon: {
    marginRight: 12,
  },
  errorBannerText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    flex: 1,
  },
  spacer: {
    flex: 1,
    minHeight: 40,
  },
  loginActions: {
    marginTop: 48,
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
    width: '100%',
  },
  otpSlot: {
    width: '14%',
    maxWidth: 54,
    minWidth: 38,
    height: 66,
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
    fontSize: 36,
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    backgroundColor: C.bgPrimary,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  modalTitle: {
    color: C.textPrimary,
    ...T.h3,
    marginBottom: 12,
    textAlign: 'center',
  },
  modalMessage: {
    color: C.textSecond,
    ...T.body,
    textAlign: 'center',
    marginBottom: 24,
  },
  modalBtn: {
    backgroundColor: C.gold,
    borderRadius: 12,
    paddingVertical: 14,
    width: '100%',
    alignItems: 'center',
  },
  modalBtnText: {
    color: C.textOnGold,
    fontWeight: '700',
    fontSize: 16,
  },
});
