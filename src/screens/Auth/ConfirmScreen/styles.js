import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingTop: 32,
    paddingBottom: 40,
  },
  backButton: {
    position: 'absolute',
    top: 60,
    left: 28,
    padding: 4,
    zIndex: 10,
  },
  backText: {
    fontSize: 15,
    color: '#1C1C1E',
    fontWeight: '500',
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    color: '#1C1C1E',
    marginBottom: 8,
    marginTop: 48,
  },
  subtitle: {
    fontSize: 14,
    color: '#636366',
    marginBottom: 8,
  },
  usernameHint: {
    fontSize: 13,
    color: '#1C1C1E',
    fontWeight: '600',
    marginBottom: 32,
    backgroundColor: '#F2F2F7',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  inputWrapper: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1C1C1E',
    marginBottom: 6,
  },
  codeInputContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
    width: '100%',
  },
  codeBox: {
    flex: 1,
    maxWidth: 48,
    minWidth: 40,
    height: 56,
    borderWidth: 1.5,
    borderColor: '#E5E5EA',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F9F9F9',
  },
  codeBoxActive: {
    borderColor: '#1C1C1E',
    backgroundColor: '#FFFFFF',
  },
  codeBoxError: {
    borderColor: '#FF3B30',
  },
  codeDigit: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1C1C1E',
  },
  hiddenInput: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
  errorText: {
    fontSize: 12,
    color: '#FF3B30',
    marginTop: 4,
    textAlign: 'center',
  },
  button: {
    backgroundColor: '#1C1C1E',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 24,
  },
  buttonDisabled: {
    backgroundColor: '#8E8E93',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  resendContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 20,
  },
  resendText: {
    fontSize: 14,
    color: '#636366',
  },
  resendLink: {
    fontSize: 14,
    color: '#1C1C1E',
    fontWeight: '700',
  },
  resendDisabled: {
    color: '#8E8E93',
  },
  fullScreen: { flex: 1, backgroundColor: '#FFFFFF' },
  successText: {
    fontSize: 12,
    color: '#34C759',
    marginTop: 4,
    textAlign: 'center',
  },
});

export default styles;
