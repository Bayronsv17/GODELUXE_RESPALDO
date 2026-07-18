import React from 'react';
import {
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { S3Image } from '../components/S3Image';
import { AppIcon } from '../components/ui/AppIcon';
import { DRIVER_UI as P } from '../components/ui/driverUiTheme';
import { normalizeServiceType } from '../constants/driverConstants';
import { useDriverStore } from '../store/useDriverStore';
import { ProviderStatus } from '../types';

interface Props {
  onBack: () => void;
  onOpenSupport: () => void;
  onDeleteAccount?: () => void;
}

type ProfileTone = 'success' | 'warning' | 'error';

interface ProfileRow {
  icon: string;
  label: string;
  value: string;
  supporting?: string;
  selectable?: boolean;
}

interface DocumentRow {
  icon: string;
  label: string;
  uri?: string;
}

const cleanNamePart = (name?: string) => {
  if (!name) return '';
  const trimmed = name.replace(/\s+/g, ' ').trim();
  const words = trimmed.split(/\s+/);

  if (words.length > 1 && words.length % 2 === 0) {
    const half = words.length / 2;
    if (words.slice(0, half).join(' ').toLowerCase() === words.slice(half).join(' ').toLowerCase()) {
      return words.slice(0, half).join(' ');
    }
  }

  return trimmed;
};

const getFullName = (firstName?: string, lastName?: string) => {
  const first = cleanNamePart(firstName);
  const last = cleanNamePart(lastName);
  const combined = !last || first.toLowerCase() === last.toLowerCase()
    ? first
    : `${first} ${last}`.trim();
  return cleanNamePart(combined);
};

const joinPresent = (values: Array<string | undefined>, separator = ' · ') =>
  values.map(value => value?.trim()).filter(Boolean).join(separator);

const getVehicleName = (brand?: string, model?: string) => {
  const cleanBrand = brand?.trim() ?? '';
  const cleanModel = model?.trim() ?? '';
  if (!cleanBrand) return cleanModel;
  if (!cleanModel || cleanModel.toLowerCase().startsWith(cleanBrand.toLowerCase())) return cleanModel || cleanBrand;
  return `${cleanBrand} ${cleanModel}`;
};

const tonePalette = (tone: ProfileTone) => {
  if (tone === 'success') return { foreground: P.success, background: P.successContainer };
  if (tone === 'warning') return { foreground: P.warning, background: P.warningContainer };
  return { foreground: P.error, background: P.errorContainer };
};

function ProfileIcon({ name, size = 20, color = P.text }: { name: string; size?: number; color?: string }) {
  return (
    <AppIcon
      name={name}
      size={size}
      color={color}
      testID={`profile-icon-${name}`}
    />
  );
}

function SectionTitle({ title, supporting }: { title: string; supporting?: string }) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {supporting ? <Text style={styles.sectionSupporting}>{supporting}</Text> : null}
    </View>
  );
}

function InfoList({ rows }: { rows: ProfileRow[] }) {
  return (
    <View style={styles.listCard}>
      {rows.map((row, index) => (
        <View key={`${row.label}-${row.value}`} style={styles.infoRow}>
          <View style={styles.rowIconBox}>
            <ProfileIcon name={row.icon} />
          </View>
          <View style={[styles.rowCopy, index < rows.length - 1 && styles.rowDivider]}>
            <Text style={styles.rowLabel}>{row.label}</Text>
            <Text style={styles.rowValue} selectable={row.selectable}>{row.value}</Text>
            {row.supporting ? <Text style={styles.rowSupporting}>{row.supporting}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function getStatusPresentation(status: ProviderStatus, t: (key: string, fallback: string) => string) {
  switch (status) {
    case 'APPROVED':
      return { label: t('profile.verified', 'Verified'), icon: 'verified', tone: 'success' as const };
    case 'REJECTED':
      return { label: t('profile.needsAttention', 'Needs attention'), icon: 'error-outline', tone: 'error' as const };
    case 'PENDING_APPROVAL':
    default:
      return { label: t('profile.underReview', 'Under review'), icon: 'hourglass-top', tone: 'warning' as const };
  }
}

export default function ProfileScreen({ onBack, onOpenSupport, onDeleteAccount }: Props) {
  const { t } = useTranslation();
  const user = useDriverStore(state => state.driverAccount);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isNarrowScreen = width < 360;

  if (!user) return null;

  const fullName = getFullName(user.firstName, user.lastName) || t('profile.driverFallback', 'Driver');
  const serviceType = normalizeServiceType(user.vehicleTier) ?? user.vehicleTier;
  const vehicleName = getVehicleName(user.vehicleBrand, user.vehicleModel);
  const vehicleMeta = joinPresent([user.vehicleYear, user.autoColor]);
  const profileSummary = joinPresent([serviceType, vehicleName]);
  const notProvided = t('profile.notProvided', 'Not provided');
  const status = getStatusPresentation(user.status, (key, fallback) => t(key, fallback));
  const statusColors = tonePalette(status.tone);

  const infoRows: ProfileRow[] = [
    { icon: 'phone', label: t('profile.phone', 'Phone'), value: user.phone || notProvided, selectable: true },
    { icon: 'location-on', label: t('profile.city', 'City'), value: user.city || notProvided },
    { icon: 'badge', label: 'CURP', value: user.curp || notProvided, selectable: true },
  ];

  const vehicleRows: ProfileRow[] = [
    {
      icon: 'directions-car',
      label: t('profile.model', 'Vehicle'),
      value: vehicleName || notProvided,
      supporting: vehicleMeta || undefined,
    },
    { icon: 'pin', label: t('profile.plate', 'Plate'), value: user.vehiclePlate || notProvided, selectable: true },
    { icon: 'category', label: t('profile.category', 'Category'), value: serviceType || notProvided },
  ];

  const documents: DocumentRow[] = [
    { icon: 'description', label: t('profile.license', 'Driver license'), uri: user.documents?.licensePhotoUri },
    { icon: 'credit-card', label: t('profile.circulationCard', 'Vehicle registration card'), uri: user.documents?.circulationCardPhotoUri },
    { icon: 'account-circle', label: t('profile.profilePhoto', 'Profile photo'), uri: user.documents?.profilePhotoUri },
  ];
  const uploadedDocuments = documents.filter(document => Boolean(document.uri?.trim())).length;
  const documentProgress = t('profile.documentProgress', '{{completed}} of {{total}} documents uploaded', {
    completed: uploadedDocuments,
    total: documents.length,
  });

  return (
    <View style={styles.screen} testID="profile-screen">
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t('profile.back', 'Back')}
          hitSlop={4}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
          testID="profile-back"
        >
          <ProfileIcon name="arrow-back" size={24} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('profile.title', 'My Profile')}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isNarrowScreen && styles.scrollContentNarrow,
          { paddingBottom: insets.bottom + 32 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.summaryCard, isNarrowScreen && styles.summaryCardNarrow]} testID="profile-summary">
          <View style={[styles.avatar, isNarrowScreen && styles.avatarNarrow, { borderColor: statusColors.foreground }]}>
            {user.documents?.profilePhotoUri ? (
              <S3Image
                path={user.documents.profilePhotoUri}
                style={styles.avatarImage}
                resizeMode="cover"
              />
            ) : (
              <ProfileIcon name="account-circle" size={isNarrowScreen ? 52 : 58} color={P.textSecondary} />
            )}
          </View>

          <View style={styles.summaryCopy}>
            <Text style={styles.fullName}>{fullName}</Text>
            {profileSummary ? <Text style={styles.profileSummary}>{profileSummary}</Text> : null}
            <View
              style={[styles.statusChip, { backgroundColor: statusColors.background }]}
              accessibilityLabel={status.label}
              testID={`profile-status-${user.status.toLowerCase()}`}
            >
              <ProfileIcon name={status.icon} size={16} color={statusColors.foreground} />
              <Text style={[styles.statusText, { color: statusColors.foreground }]}>{status.label}</Text>
            </View>
          </View>
        </View>

        {user.status === 'REJECTED' ? (
          <View style={styles.rejectionNotice} testID="profile-rejection-reason">
            <ProfileIcon name="error-outline" color={P.error} />
            <View style={styles.noticeCopy}>
              <Text style={styles.rejectionTitle}>{t('profile.reviewRequired', 'Review required')}</Text>
              <Text style={styles.rejectionText}>
                {user.rejectionReason || t('profile.rejectionFallback', 'Contact support to review your account status.')}
              </Text>
            </View>
          </View>
        ) : null}

        <View style={styles.multiplierCard} testID="profile-multiplier">
          <View style={styles.rowIconBox}>
            <ProfileIcon name="trending-up" />
          </View>
          <View style={styles.multiplierCopy}>
            <Text style={styles.multiplierTitle}>{t('profile.multiplier', 'Earnings multiplier')}</Text>
            <Text style={styles.multiplierDescription}>{t('profile.multiplierDesc', 'Factor applied to the base fare')}</Text>
          </View>
          <Text style={styles.multiplierValue}>×{user.earningsMultiplier?.toFixed(2) ?? '1.00'}</Text>
        </View>

        <SectionTitle title={t('profile.personalInfo', 'Personal information')} />
        <InfoList rows={infoRows} />

        <SectionTitle title={t('profile.vehicle', 'Associated vehicle')} />
        <InfoList rows={vehicleRows} />

        <SectionTitle title={t('profile.documentation', 'Documentation')} supporting={documentProgress} />
        <View style={styles.listCard}>
          {documents.map((document, index) => {
            const uploaded = Boolean(document.uri?.trim());
            const documentTone = uploaded ? tonePalette('success') : tonePalette('warning');
            return (
              <View key={document.label} style={styles.infoRow}>
                <View style={styles.rowIconBox}>
                  <ProfileIcon name={document.icon} />
                </View>
                <View style={[styles.documentRowCopy, index < documents.length - 1 && styles.rowDivider]}>
                  <Text style={styles.documentLabel}>{document.label}</Text>
                  <View
                    style={[styles.documentStatus, { backgroundColor: documentTone.background }]}
                    accessibilityLabel={`${document.label}: ${uploaded ? t('profile.uploaded', 'Uploaded') : t('profile.pending', 'Pending')}`}
                  >
                    <ProfileIcon name={uploaded ? 'check-circle' : 'schedule'} size={15} color={documentTone.foreground} />
                    <Text style={[styles.documentStatusText, { color: documentTone.foreground }]}>
                      {uploaded ? t('profile.uploaded', 'Uploaded') : t('profile.pending', 'Pending')}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
        </View>

        <SectionTitle title={t('profile.helpAndSupport', 'Help and support')} />
        <Pressable
          onPress={onOpenSupport}
          accessibilityRole="button"
          accessibilityLabel={t('profile.contactSupport', 'Contact support')}
          style={({ pressed }) => [styles.actionCard, pressed && styles.pressedCard]}
          testID="profile-open-support"
        >
          <View style={styles.rowIconBox}>
            <ProfileIcon name="support-agent" />
          </View>
          <View style={styles.actionCopy}>
            <Text style={styles.actionTitle}>{t('profile.contactSupport', 'Contact support')}</Text>
            <Text style={styles.actionDescription}>{t('profile.supportNotice', 'Contact support to update your information or official documents.')}</Text>
          </View>
          <ProfileIcon name="chevron-right" size={22} color={P.textSecondary} />
        </Pressable>

        {onDeleteAccount ? (
          <Pressable
            onPress={onDeleteAccount}
            accessibilityRole="button"
            accessibilityLabel={t('profile.deleteAccount', 'Delete my account')}
            style={({ pressed }) => [styles.deleteAction, pressed && styles.deleteActionPressed]}
            testID="profile-delete-account"
          >
            <ProfileIcon name="delete-outline" size={20} color={P.error} />
            <Text style={styles.deleteText}>{t('profile.deleteAccount', 'Delete my account')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: P.background,
  },
  header: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 4,
    backgroundColor: P.background,
  },
  headerButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: 48,
    height: 48,
  },
  headerTitle: {
    flex: 1,
    color: P.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  pressed: {
    backgroundColor: P.surfaceVariant,
  },
  scrollContent: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  scrollContentNarrow: {
    paddingHorizontal: 12,
  },
  summaryCard: {
    minHeight: 124,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.outlineVariant,
    backgroundColor: P.surface,
  },
  summaryCardNarrow: {
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: P.surfaceVariant,
  },
  avatarNarrow: {
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  summaryCopy: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  fullName: {
    color: P.text,
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '700',
  },
  profileSummary: {
    color: P.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 3,
  },
  statusChip: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    marginTop: 10,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
  },
  rejectionNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#F2B8B5',
    backgroundColor: P.errorContainer,
    marginTop: 12,
  },
  noticeCopy: {
    flex: 1,
  },
  rejectionTitle: {
    color: P.error,
    fontSize: 14,
    fontWeight: '700',
  },
  rejectionText: {
    color: P.error,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 3,
  },
  multiplierCard: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.outlineVariant,
    backgroundColor: P.surface,
    marginTop: 12,
    marginBottom: 26,
  },
  multiplierCopy: {
    flex: 1,
    minWidth: 0,
  },
  multiplierTitle: {
    color: P.text,
    fontSize: 14,
    fontWeight: '700',
  },
  multiplierDescription: {
    color: P.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  multiplierValue: {
    flexShrink: 0,
    color: P.primary,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  sectionHeading: {
    marginHorizontal: 4,
    marginBottom: 8,
  },
  sectionTitle: {
    color: P.text,
    fontSize: 15,
    fontWeight: '700',
  },
  sectionSupporting: {
    color: P.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  listCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.outlineVariant,
    backgroundColor: P.surface,
    overflow: 'hidden',
    marginBottom: 24,
  },
  infoRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
  },
  rowIconBox: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.surfaceVariant,
  },
  rowCopy: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    paddingVertical: 11,
    marginLeft: 12,
    paddingRight: 14,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: P.outlineVariant,
  },
  rowLabel: {
    color: P.textSecondary,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '500',
  },
  rowValue: {
    color: P.text,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    marginTop: 2,
  },
  rowSupporting: {
    color: P.textSecondary,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  documentRowCopy: {
    minHeight: 64,
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginLeft: 12,
    paddingRight: 12,
    paddingVertical: 10,
  },
  documentLabel: {
    flex: 1,
    minWidth: 0,
    color: P.text,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },
  documentStatus: {
    flexShrink: 0,
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  documentStatusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  actionCard: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.outlineVariant,
    backgroundColor: P.surface,
  },
  pressedCard: {
    backgroundColor: '#F7F5F0',
  },
  actionCopy: {
    flex: 1,
    minWidth: 0,
  },
  actionTitle: {
    color: P.text,
    fontSize: 14,
    fontWeight: '700',
  },
  actionDescription: {
    color: P.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  deleteAction: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    marginTop: 16,
  },
  deleteActionPressed: {
    backgroundColor: P.errorContainer,
  },
  deleteText: {
    color: P.error,
    fontSize: 14,
    fontWeight: '700',
  },
});
