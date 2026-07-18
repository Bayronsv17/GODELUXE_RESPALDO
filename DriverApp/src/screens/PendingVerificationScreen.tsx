import React, { useCallback, useEffect } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTranslation } from 'react-i18next';
import EdgeToEdgeScreen from '../components/EdgeToEdgeScreen';
import { fetchFullProviderAccount, fetchProviderStatus } from '../services/providerOnboardingService';
import { useAuthStore } from '../store/useAuthStore';
import { useDriverStore } from '../store/useDriverStore';
import { C } from '../theme/colors';
import { saveSecureData } from '../utils/secureStorage';

const DRIVER_ACCOUNT_STORAGE_KEY = '@godeluxe_driver_account';

interface Props {
  onSignOut: () => void;
}

interface StatusRowProps {
  icon: string;
  iconBackground: string;
  iconColor: string;
  title: string;
  description: string;
}

function StatusRow({ icon, iconBackground, iconColor, title, description }: StatusRowProps) {
  return (
    <View style={styles.statusRow}>
      <View style={[styles.rowIcon, { backgroundColor: iconBackground }]}>
        <Icon name={icon} size={19} color={iconColor} />
      </View>
      <View style={styles.rowCopy}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDescription}>{description}</Text>
      </View>
    </View>
  );
}

export function PendingVerificationScreen({ onSignOut }: Props) {
  const { t } = useTranslation();
  const { authUser } = useAuthStore();
  const { driverAccount, setDriverAccount } = useDriverStore();

  const syncApprovalStatus = useCallback(async () => {
    if (!authUser?.userId || !driverAccount) return;

    try {
      const status = await fetchProviderStatus(authUser.userId);
      if (!status || status === driverAccount.status) return;

      const fullAccount = await fetchFullProviderAccount(authUser.userId, authUser.email);
      if (!fullAccount) return;

      setDriverAccount(fullAccount);
      await saveSecureData(
        `${DRIVER_ACCOUNT_STORAGE_KEY}:${authUser.userId}`,
        JSON.stringify(fullAccount),
      );
    } catch {
      // The status subscription will update this screen once the connection is restored.
    }
  }, [authUser?.email, authUser?.userId, driverAccount, setDriverAccount]);

  useEffect(() => {
    syncApprovalStatus().catch(() => undefined);
  }, [syncApprovalStatus]);

  return (
    <EdgeToEdgeScreen style={styles.root} contentStyle={styles.page} keyboardAvoiding={false}>
      <View style={styles.header}>
        <Text style={styles.brand}>GO DELUXE</Text>
      </View>

      <View style={styles.main}>
        <View style={styles.iconCircle}>
          <Icon name="clipboard-check-outline" size={36} color="#A36F1F" />
        </View>

        <Text style={styles.eyebrow}>{t('pending.eyebrow', 'APPLICATION STATUS')}</Text>
        <Text style={styles.title}>{t('pending.title', 'Your documents are under review')}</Text>
        <Text style={styles.message}>
          {t('pending.message', 'We received your information and our team is now validating it.')}
        </Text>

        <View style={styles.statusCard}>
          <StatusRow
            icon="check"
            iconBackground="#EAF8EF"
            iconColor="#238A50"
            title={t('pending.receivedTitle', 'Documents received')}
            description={t('pending.receivedDescription', 'Your information was uploaded successfully.')}
          />
          <View style={styles.rowDivider} />
          <StatusRow
            icon="clock-outline"
            iconBackground="#FAF2E4"
            iconColor="#A36F1F"
            title={t('pending.reviewTitle', 'Review in progress')}
            description={t('pending.reviewDescription', 'We are validating your documentation.')}
          />
        </View>

        <View style={styles.activationCard}>
          <Icon name="bell-outline" size={19} color={C.textSecond} />
          <View style={styles.activationCopy}>
            <Text style={styles.activationTitle}>{t('pending.autoActivationTitle', 'Automatic access')}</Text>
            <Text style={styles.activationDescription}>
              {t('pending.autoActivationDescription', 'Once approved, you will enter the app directly.')}
            </Text>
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
    flex: 1,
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
    justifyContent: 'flex-start',
    paddingTop: 42,
  },
  iconCircle: {
    alignItems: 'center',
    backgroundColor: '#FAF2E4',
    borderRadius: 40,
    height: 80,
    justifyContent: 'center',
    marginBottom: 18,
    width: 80,
  },
  eyebrow: {
    color: '#A36F1F',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 8,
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
    backgroundColor: '#FFFFFF',
    borderColor: '#E9E9ED',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    marginTop: 28,
    overflow: 'hidden',
    paddingHorizontal: 18,
    paddingVertical: 5,
    width: '100%',
  },
  statusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingVertical: 13,
  },
  rowIcon: {
    alignItems: 'center',
    borderRadius: 18,
    height: 36,
    justifyContent: 'center',
    marginRight: 12,
    width: 36,
  },
  rowCopy: {
    flex: 1,
  },
  rowTitle: {
    color: C.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  rowDescription: {
    color: C.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  rowDivider: {
    backgroundColor: '#EEEEF1',
    height: StyleSheet.hairlineWidth,
    marginLeft: 48,
  },
  activationCard: {
    alignItems: 'flex-start',
    backgroundColor: '#F7F7F8',
    borderRadius: 14,
    flexDirection: 'row',
    marginTop: 14,
    padding: 14,
    width: '100%',
  },
  activationCopy: {
    flex: 1,
    marginLeft: 10,
  },
  activationTitle: {
    color: C.textSecond,
    fontSize: 13,
    fontWeight: '800',
  },
  activationDescription: {
    color: C.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  signOutButton: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    paddingBottom: 18,
    paddingTop: 14,
  },
  signOutButtonText: {
    color: C.textMuted,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 7,
  },
});
