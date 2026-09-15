import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import EdgeToEdgeScreen from '../components/EdgeToEdgeScreen';
import { usePendingVerification } from '../hooks/usePendingVerification';
import { C } from '../theme/colors';

interface Props {
  onSignOut: () => void;
}

export function PendingVerificationScreen({ onSignOut }: Props) {
  const { t } = useTranslation();
  usePendingVerification();

  return (
    <EdgeToEdgeScreen style={styles.root} scroll scrollContentStyle={styles.page} keyboardAvoiding={false}>
      <View style={styles.header}>
        <Text style={styles.brand}>GO DELUXE</Text>
      </View>

      <View style={styles.main}>
        <View style={styles.statusIcon}>
          <Icon name="clipboard-check-outline" size={36} color={C.textSecond} />
        </View>

        <Text style={styles.title}>{t('pending.title', 'Documents under review')}</Text>
        <Text style={styles.message}>
          {t('pending.nextStep', 'Once approved, you can continue in the app. You do not need to upload your documents again.')}
        </Text>

        <View style={styles.statusCard} testID="pending-review-card">
          <View style={styles.statusIconSmall}>
            <Icon name="clock-outline" size={20} color="#A36F1F" />
          </View>
          <View style={styles.statusCopy}>
            <Text style={styles.statusTitle}>{t('pending.reviewTitle', 'Review in progress')}</Text>
            <Text style={styles.statusDescription}>{t('pending.reviewDescription', 'Your documents were received and are being validated.')}</Text>
          </View>
        </View>
      </View>

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={t('pending.signOut', 'Sign out')}
        style={styles.signOutButton}
        onPress={onSignOut}
      >
        <Icon name="logout-variant" size={18} color={C.textMuted} />
        <Text style={styles.signOutButtonText}>{t('pending.signOut', 'Sign out')}</Text>
      </TouchableOpacity>
    </EdgeToEdgeScreen>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: '#FFFFFF',
  },
  page: {
    flexGrow: 1,
    paddingHorizontal: 24,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingBottom: 12,
    paddingTop: 16,
  },
  brand: {
    color: C.textPrimary,
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  main: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingTop: 24,
    paddingBottom: 48,
  },
  statusIcon: {
    alignItems: 'center',
    height: 56,
    justifyContent: 'center',
    marginBottom: 18,
    width: 56,
  },
  title: {
    color: C.textPrimary,
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: 32,
    maxWidth: 330,
    textAlign: 'center',
  },
  message: {
    color: C.textSecond,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 10,
    maxWidth: 330,
    textAlign: 'center',
  },
  statusCard: {
    alignItems: 'center',
    backgroundColor: '#FAF2E4',
    borderColor: '#F0E1C4',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    marginTop: 24,
    maxWidth: 380,
    paddingHorizontal: 16,
    paddingVertical: 14,
    width: '100%',
  },
  statusIconSmall: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    height: 36,
    justifyContent: 'center',
    marginRight: 12,
    width: 36,
  },
  statusCopy: { flex: 1 },
  statusTitle: { color: C.textPrimary, fontSize: 14, fontWeight: '800' },
  statusDescription: { color: C.textSecond, fontSize: 12, lineHeight: 17, marginTop: 3 },
  signOutButton: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 48,
    paddingBottom: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  signOutButtonText: {
    color: C.textMuted,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 7,
  },
});
