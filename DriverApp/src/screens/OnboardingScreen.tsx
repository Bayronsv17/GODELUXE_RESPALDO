/**
 * Product tour shown after driver approval and available later from the drawer.
 * Persistence is intentionally owned by the caller so mounting this screen never
 * marks the guide as completed.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';
import EdgeToEdgeScreen from '../components/EdgeToEdgeScreen';
import type { OnboardingExitReason } from '../types';

export type OnboardingMode = 'approval' | 'replay';
export type { OnboardingExitReason } from '../types';

interface Props {
  mode: OnboardingMode;
  driverFirstName?: string;
  onExit: (reason: OnboardingExitReason) => void;
}

type PreviewKind = 'approval' | 'trips' | 'earnings' | 'safety';

type MuiIconName =
  | 'account-balance-wallet'
  | 'analytics'
  | 'arrow-back'
  | 'arrow-forward'
  | 'chevron-right'
  | 'directions-car'
  | 'emergency'
  | 'health-and-safety'
  | 'location-on'
  | 'receipt-long'
  | 'route'
  | 'support-agent'
  | 'verified';

interface Slide {
  key: PreviewKind;
  eyebrow: string;
  title: string;
  description: string;
  cta: string;
}

interface MuiIconProps {
  name: MuiIconName;
  size?: number;
  color?: string;
  accessibilityLabel?: string;
}

const SLIDE_COUNT = 4;

// MUI-like theme tokens scoped to this tour. Black and gold remain brand accents,
// while neutral surfaces carry the information hierarchy.
const MUI = {
  background: '#FAF9F6',
  surface: '#FFFFFF',
  surfaceVariant: '#F2F0EA',
  surfaceSelected: '#F8F1D9',
  outline: '#D8D5CD',
  outlineVariant: '#E8E5DE',
  onSurface: '#1C1B1F',
  onSurfaceVariant: '#625F66',
  primary: '#171717',
  onPrimary: '#FFFFFF',
  brand: '#D4AF37',
  brandDark: '#725C08',
  success: '#2E7D32',
  successContainer: '#EDF7ED',
  onSuccessContainer: '#1B5E20',
  error: '#B3261E',
  errorContainer: '#FDEDED',
} as const;

function MuiIcon({
  name,
  size = 24,
  color = MUI.onSurface,
  accessibilityLabel,
}: MuiIconProps) {
  return (
    <MaterialIcon
      name={name}
      size={size}
      color={color}
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? 'yes' : 'no'}
      testID={`mui-icon-${name}`}
    />
  );
}

export default function OnboardingScreen({ mode, driverFirstName, onExit }: Props) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const [current, setCurrent] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const previousWidthRef = useRef(width);
  const isCompactHeight = height < 680;
  const cleanedName = driverFirstName?.replace(/\s+/g, ' ').trim();

  const slides = useMemo<Slide[]>(() => [
    {
      key: 'approval',
      eyebrow: t('onboarding.approval.eyebrow'),
      title: cleanedName
        ? t('onboarding.approval.titleWithName', { name: cleanedName })
        : t('onboarding.approval.titleFallback'),
      description: t('onboarding.approval.description'),
      cta: t('onboarding.approval.cta'),
    },
    {
      key: 'trips',
      eyebrow: t('onboarding.trips.eyebrow'),
      title: t('onboarding.trips.title'),
      description: t('onboarding.trips.description'),
      cta: t('onboarding.next'),
    },
    {
      key: 'earnings',
      eyebrow: t('onboarding.earnings.eyebrow'),
      title: t('onboarding.earnings.title'),
      description: t('onboarding.earnings.description'),
      cta: t('onboarding.next'),
    },
    {
      key: 'safety',
      eyebrow: t('onboarding.safety.eyebrow'),
      title: t('onboarding.safety.title'),
      description: t('onboarding.safety.description'),
      cta: mode === 'replay'
        ? t('onboarding.backHome')
        : t('onboarding.setupPayments'),
    },
  ], [cleanedName, mode, t]);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (enabled) setReduceMotion(true);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (previousWidthRef.current === width) return;
    previousWidthRef.current = width;
    scrollRef.current?.scrollTo({ x: current * width, animated: false });
  }, [current, width]);

  const goTo = useCallback((index: number) => {
    const nextIndex = Math.max(0, Math.min(SLIDE_COUNT - 1, index));
    scrollRef.current?.scrollTo({ x: nextIndex * width, animated: !reduceMotion });
    setCurrent(nextIndex);
  }, [reduceMotion, width]);

  const handleMomentumEnd = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nextIndex = Math.round(event.nativeEvent.contentOffset.x / Math.max(width, 1));
    setCurrent(Math.max(0, Math.min(SLIDE_COUNT - 1, nextIndex)));
  }, [width]);

  const handlePrimaryAction = () => {
    if (current === SLIDE_COUNT - 1) {
      onExit('completed');
      return;
    }
    goTo(current + 1);
  };

  const handleDismiss = () => onExit(mode === 'approval' ? 'skipped' : 'closed');
  const currentSlide = slides[current];

  return (
    <EdgeToEdgeScreen style={styles.screen} keyboardAvoiding={false} testID="driver-onboarding">
      <StatusBar barStyle="dark-content" backgroundColor={MUI.background} />

      <View style={styles.header}>
        {current > 0 ? (
          <TouchableOpacity
            style={styles.headerIconButton}
            onPress={() => goTo(current - 1)}
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.back')}
            activeOpacity={0.72}
            testID="onboarding-back"
          >
            <MuiIcon name="arrow-back" size={24} />
          </TouchableOpacity>
        ) : (
          <Text style={styles.headerBrand}>{t('onboarding.brand')}</Text>
        )}

        <TouchableOpacity
          style={styles.dismissButton}
          onPress={handleDismiss}
          accessibilityRole="button"
          accessibilityLabel={mode === 'approval'
            ? t('onboarding.skipLabel')
            : t('onboarding.closeLabel')}
          activeOpacity={0.72}
          testID="onboarding-dismiss"
        >
          <Text style={styles.dismissText}>
            {mode === 'approval' ? t('onboarding.skip') : t('onboarding.close')}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        directionalLockEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleMomentumEnd}
        scrollEventThrottle={16}
        style={styles.pager}
        testID="onboarding-pager"
      >
        {slides.map((slide) => (
          <ScrollView
            key={slide.key}
            style={{ width }}
            contentContainerStyle={[
              styles.slide,
              isCompactHeight && styles.slideCompact,
            ]}
            bounces={false}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
          >
            <View
              style={[styles.hero, isCompactHeight && styles.heroCompact]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              testID={`onboarding-hero-${slide.key}`}
            >
              <SlidePreview kind={slide.key} compact={isCompactHeight} t={t} />
            </View>

            <View style={styles.copyBlock}>
              <View style={styles.sectionChip}>
                <Text style={styles.sectionChipText}>{slide.eyebrow}</Text>
              </View>
              <Text
                style={[styles.title, isCompactHeight && styles.titleCompact]}
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.84}
              >
                {slide.title}
              </Text>
              <Text style={[styles.description, isCompactHeight && styles.descriptionCompact]}>
                {slide.description}
              </Text>
            </View>
          </ScrollView>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View
          style={styles.progressRow}
          accessible
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: SLIDE_COUNT, now: current + 1 }}
          accessibilityLabel={t('onboarding.progress', {
            current: current + 1,
            total: SLIDE_COUNT,
          })}
          testID="onboarding-progress"
        >
          {slides.map((slide, index) => (
            <View
              key={slide.key}
              style={[styles.progressDot, index === current && styles.progressDotActive]}
            />
          ))}
        </View>

        <TouchableOpacity
          style={styles.primaryButton}
          onPress={handlePrimaryAction}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel={currentSlide.cta}
          testID="onboarding-primary"
        >
          <Text style={styles.primaryButtonText}>{currentSlide.cta}</Text>
          <MuiIcon name="arrow-forward" size={20} color={MUI.onPrimary} />
        </TouchableOpacity>
      </View>
    </EdgeToEdgeScreen>
  );
}

function SlidePreview({ kind, compact, t }: { kind: PreviewKind; compact: boolean; t: TFunction }) {
  switch (kind) {
    case 'approval':
      return <ApprovalPreview compact={compact} t={t} />;
    case 'trips':
      return <TripsPreview compact={compact} t={t} />;
    case 'earnings':
      return <EarningsPreview compact={compact} t={t} />;
    case 'safety':
      return <SafetyPreview compact={compact} t={t} />;
  }
}

function PreviewToolbar({
  icon,
  title,
  chip,
  chipTone = 'neutral',
  compact,
}: {
  icon: MuiIconName;
  title: string;
  chip?: string;
  chipTone?: 'neutral' | 'success';
  compact: boolean;
}) {
  return (
    <View style={[styles.previewToolbar, compact && styles.previewToolbarCompact]}>
      <View style={styles.toolbarTitleGroup}>
        <MuiIcon name={icon} size={compact ? 19 : 21} />
        <Text style={styles.toolbarTitle} numberOfLines={1}>{title}</Text>
      </View>
      {chip ? (
        <View style={[styles.muiChip, chipTone === 'success' && styles.muiChipSuccess]}>
          <Text style={[styles.muiChipText, chipTone === 'success' && styles.muiChipTextSuccess]}>
            {chip}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function PreviewListItem({
  icon,
  title,
  subtitle,
  compact,
  tone = 'neutral',
  trailing = false,
}: {
  icon: MuiIconName;
  title: string;
  subtitle?: string;
  compact: boolean;
  tone?: 'neutral' | 'success' | 'error';
  trailing?: boolean;
}) {
  const iconColor = tone === 'error'
    ? MUI.error
    : tone === 'success'
      ? MUI.success
      : MUI.onSurfaceVariant;

  return (
    <View style={[styles.listItem, compact && styles.listItemCompact, tone === 'error' && styles.listItemError]}>
      <View style={[
        styles.listItemIcon,
        compact && styles.listItemIconCompact,
        tone === 'success' && styles.listItemIconSuccess,
        tone === 'error' && styles.listItemIconError,
      ]}>
        <MuiIcon name={icon} size={compact ? 18 : 20} color={iconColor} />
      </View>
      <View style={styles.listItemCopy}>
        <Text style={styles.listItemTitle} numberOfLines={1}>{title}</Text>
        {!compact && subtitle ? (
          <Text style={styles.listItemSubtitle} numberOfLines={1}>{subtitle}</Text>
        ) : null}
      </View>
      {trailing ? <MuiIcon name="chevron-right" size={20} color={MUI.onSurfaceVariant} /> : null}
    </View>
  );
}

function ApprovalPreview({ compact, t }: { compact: boolean; t: TFunction }) {
  return (
    <View style={[styles.previewCanvas, compact && styles.previewCanvasCompact]}>
      <PreviewToolbar
        icon="verified"
        title={t('onboarding.brand')}
        chip={t('onboarding.approval.status')}
        chipTone="success"
        compact={compact}
      />

      <View style={[styles.muiAlert, compact && styles.muiAlertCompact]}>
        <MuiIcon name="verified" size={compact ? 22 : 26} color={MUI.success} />
        <View style={styles.alertCopy}>
          <Text style={styles.alertTitle}>{t('onboarding.approval.cardTitle')}</Text>
          {!compact ? <Text style={styles.alertText}>{t('onboarding.approval.alertHint')}</Text> : null}
        </View>
      </View>

      <View style={styles.listCard}>
        <PreviewListItem
          icon="verified"
          title={t('onboarding.approval.profile')}
          subtitle={t('onboarding.approval.profileHint')}
          tone="success"
          compact={compact}
        />
        <View style={styles.listDivider} />
        <PreviewListItem
          icon="directions-car"
          title={t('onboarding.approval.vehicle')}
          subtitle={t('onboarding.approval.vehicleHint')}
          tone="success"
          compact={compact}
        />
      </View>
    </View>
  );
}

function TripsPreview({ compact, t }: { compact: boolean; t: TFunction }) {
  return (
    <View style={[styles.previewCanvas, compact && styles.previewCanvasCompact]}>
      <PreviewToolbar
        icon="route"
        title={t('onboarding.trips.eyebrow')}
        chip={t('onboarding.trips.offline')}
        compact={compact}
      />

      <View style={[styles.startShiftCard, compact && styles.startShiftCardCompact]}>
        <View style={styles.startShiftCopy}>
          <Text style={styles.cardLabel}>{t('onboarding.trips.shiftStatus')}</Text>
          <Text style={styles.cardTitle}>{t('onboarding.trips.ready')}</Text>
        </View>
        <View style={[styles.previewFilledButton, compact && styles.previewFilledButtonCompact]}>
          <MuiIcon name="directions-car" size={17} color={MUI.onPrimary} />
          <Text style={styles.previewFilledButtonText}>{t('onboarding.trips.startShift')}</Text>
        </View>
      </View>

      <View style={[styles.requestCard, compact && styles.requestCardCompact]}>
        <View style={styles.requestHeader}>
          <View>
            <Text style={styles.cardLabel}>{t('onboarding.trips.estimated')}</Text>
            <Text style={styles.neutralAmount}>— <Text style={styles.currencyText}>{t('onboarding.earnings.currency')}</Text></Text>
          </View>
          <View style={styles.requestMetaChip}>
            <Text style={styles.requestMetaText}>{t('onboarding.trips.timeDistance')}</Text>
          </View>
        </View>
        {!compact ? (
          <View style={styles.routeSummary}>
            <View style={styles.routeSummaryItem}>
              <MuiIcon name="location-on" size={18} color={MUI.success} />
              <Text style={styles.routeSummaryText}>{t('onboarding.trips.pickup')}</Text>
            </View>
            <View style={styles.routeSummaryItem}>
              <MuiIcon name="location-on" size={18} color={MUI.onSurface} />
              <Text style={styles.routeSummaryText}>{t('onboarding.trips.destination')}</Text>
            </View>
            <View style={styles.previewAcceptButton}>
              <Text style={styles.previewAcceptButtonText}>{t('onboarding.trips.accept')}</Text>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function EarningsPreview({ compact, t }: { compact: boolean; t: TFunction }) {
  return (
    <View style={[styles.previewCanvas, compact && styles.previewCanvasCompact]}>
      <PreviewToolbar
        icon="account-balance-wallet"
        title={t('onboarding.earnings.wallet')}
        compact={compact}
      />

      <View style={[styles.balanceCard, compact && styles.balanceCardCompact]}>
        <Text style={styles.balanceLabel}>{t('onboarding.earnings.balance')}</Text>
        <View style={styles.balanceAmountRow}>
          <Text style={styles.balanceAmount}>—</Text>
          <Text style={styles.balanceCurrency}>{t('onboarding.earnings.currency')}</Text>
        </View>
        <Text style={styles.balanceHint} numberOfLines={1}>{t('onboarding.earnings.balanceHint')}</Text>
      </View>

      <View style={styles.listCard}>
        <PreviewListItem
          icon="receipt-long"
          title={t('onboarding.earnings.history')}
          subtitle={t('onboarding.earnings.historyHint')}
          trailing
          compact={compact}
        />
        <View style={styles.listDivider} />
        <PreviewListItem
          icon="analytics"
          title={t('onboarding.earnings.performance')}
          subtitle={t('onboarding.earnings.performanceHint')}
          trailing
          compact={compact}
        />
      </View>
    </View>
  );
}

function SafetyPreview({ compact, t }: { compact: boolean; t: TFunction }) {
  return (
    <View style={[styles.previewCanvas, compact && styles.previewCanvasCompact]}>
      <PreviewToolbar
        icon="health-and-safety"
        title={t('onboarding.safety.center')}
        compact={compact}
      />

      <View style={[styles.safetyIntro, compact && styles.safetyIntroCompact]}>
        <View style={styles.safetyIntroIcon}>
          <MuiIcon name="health-and-safety" size={compact ? 22 : 26} color={MUI.brandDark} />
        </View>
        <View style={styles.safetyIntroCopy}>
          <Text style={styles.cardTitle}>{t('onboarding.safety.cardTitle')}</Text>
          {!compact ? <Text style={styles.cardSupportingText}>{t('onboarding.safety.cardHint')}</Text> : null}
        </View>
      </View>

      <View style={styles.safetyList}>
        <PreviewListItem
          icon="emergency"
          title={t('onboarding.safety.sos')}
          subtitle={t('onboarding.safety.sosHint')}
          tone="error"
          trailing
          compact={compact}
        />
        <PreviewListItem
          icon="support-agent"
          title={t('onboarding.safety.support')}
          subtitle={t('onboarding.safety.supportHint')}
          trailing
          compact={compact}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: MUI.background },
  header: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  headerBrand: {
    color: MUI.onSurface,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  headerIconButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissButton: {
    minHeight: 48,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissText: { color: MUI.onSurfaceVariant, fontSize: 14, fontWeight: '600' },
  pager: { flex: 1 },
  slide: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 8,
  },
  slideCompact: { paddingHorizontal: 14, paddingTop: 2 },
  hero: {
    width: '100%',
    maxWidth: 460,
    minHeight: 300,
    maxHeight: 340,
    flex: 1,
    alignSelf: 'center',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: MUI.surface,
    borderWidth: 1,
    borderColor: MUI.outlineVariant,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 2,
  },
  heroCompact: { minHeight: 220, maxHeight: 235, borderRadius: 10 },
  copyBlock: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingTop: 20,
  },
  sectionChip: {
    alignSelf: 'flex-start',
    minHeight: 28,
    borderRadius: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: MUI.surfaceSelected,
    marginBottom: 10,
  },
  sectionChipText: {
    color: MUI.brandDark,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.25,
  },
  title: {
    color: MUI.onSurface,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.45,
    marginBottom: 8,
  },
  titleCompact: { fontSize: 23, lineHeight: 28, marginBottom: 5 },
  description: {
    color: MUI.onSurfaceVariant,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
  },
  descriptionCompact: { fontSize: 13, lineHeight: 18 },
  footer: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 12, alignItems: 'center' },
  progressRow: {
    minHeight: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 8,
  },
  progressDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: MUI.outline },
  progressDotActive: { width: 20, backgroundColor: MUI.brand },
  primaryButton: {
    width: '100%',
    maxWidth: 520,
    minHeight: 52,
    borderRadius: 8,
    backgroundColor: MUI.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 3,
    elevation: 2,
  },
  primaryButtonText: { color: MUI.onPrimary, fontSize: 15, fontWeight: '700' },
  previewCanvas: { flex: 1, padding: 18, backgroundColor: MUI.surface },
  previewCanvasCompact: { padding: 12 },
  previewToolbar: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  previewToolbarCompact: { minHeight: 34, marginBottom: 7 },
  toolbarTitleGroup: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  toolbarTitle: { flex: 1, color: MUI.onSurface, fontSize: 15, fontWeight: '600' },
  muiChip: {
    minHeight: 26,
    borderRadius: 8,
    paddingHorizontal: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: MUI.surfaceVariant,
    borderWidth: 1,
    borderColor: MUI.outline,
  },
  muiChipSuccess: { backgroundColor: MUI.successContainer, borderColor: '#A5D6A7' },
  muiChipText: { color: MUI.onSurfaceVariant, fontSize: 10, fontWeight: '600' },
  muiChipTextSuccess: { color: MUI.onSuccessContainer },
  muiAlert: {
    minHeight: 74,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    backgroundColor: MUI.successContainer,
    borderWidth: 1,
    borderColor: '#A5D6A7',
    marginBottom: 12,
  },
  muiAlertCompact: { minHeight: 48, alignItems: 'center', padding: 10, marginBottom: 7 },
  alertCopy: { flex: 1 },
  alertTitle: { color: MUI.onSuccessContainer, fontSize: 14, fontWeight: '700' },
  alertText: { color: MUI.onSuccessContainer, fontSize: 12, lineHeight: 17, marginTop: 3 },
  listCard: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: MUI.outlineVariant,
    backgroundColor: MUI.surface,
    overflow: 'hidden',
  },
  listItem: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  listItemCompact: { minHeight: 48, paddingVertical: 5, paddingHorizontal: 9 },
  listItemError: {
    backgroundColor: MUI.errorContainer,
    borderWidth: 1,
    borderColor: '#F2B8B5',
    borderRadius: 8,
  },
  listItemIcon: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: MUI.surfaceVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listItemIconCompact: { width: 32, height: 32, borderRadius: 7 },
  listItemIconSuccess: { backgroundColor: MUI.successContainer },
  listItemIconError: { backgroundColor: '#F9DEDC' },
  listItemCopy: { flex: 1, marginHorizontal: 12 },
  listItemTitle: { color: MUI.onSurface, fontSize: 13, fontWeight: '600' },
  listItemSubtitle: { color: MUI.onSurfaceVariant, fontSize: 11, marginTop: 2 },
  listDivider: { height: 1, marginLeft: 64, backgroundColor: MUI.outlineVariant },
  startShiftCard: {
    minHeight: 66,
    borderRadius: 8,
    backgroundColor: MUI.surfaceVariant,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    marginBottom: 10,
  },
  startShiftCardCompact: { minHeight: 52, padding: 8, marginBottom: 7 },
  startShiftCopy: { flex: 1 },
  cardLabel: {
    color: MUI.onSurfaceVariant,
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.35,
  },
  cardTitle: { color: MUI.onSurface, fontSize: 14, fontWeight: '700', marginTop: 2 },
  cardSupportingText: { color: MUI.onSurfaceVariant, fontSize: 11, marginTop: 3 },
  previewFilledButton: {
    minHeight: 40,
    borderRadius: 8,
    backgroundColor: MUI.primary,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  previewFilledButtonCompact: { minHeight: 36, paddingHorizontal: 10 },
  previewFilledButtonText: { color: MUI.onPrimary, fontSize: 10, fontWeight: '700' },
  requestCard: {
    flex: 1,
    minHeight: 116,
    borderRadius: 8,
    backgroundColor: MUI.surface,
    borderWidth: 1,
    borderColor: MUI.outline,
    padding: 12,
  },
  requestCardCompact: { minHeight: 70, padding: 9 },
  requestHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  neutralAmount: { color: MUI.onSurface, fontSize: 20, fontWeight: '700', marginTop: 2 },
  currencyText: { color: MUI.onSurfaceVariant, fontSize: 10, fontWeight: '600' },
  requestMetaChip: {
    borderRadius: 8,
    backgroundColor: MUI.surfaceVariant,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  requestMetaText: { color: MUI.onSurfaceVariant, fontSize: 9, fontWeight: '600' },
  routeSummary: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 9 },
  routeSummaryItem: { flex: 1, gap: 2 },
  routeSummaryText: { color: MUI.onSurfaceVariant, fontSize: 9, fontWeight: '500' },
  previewAcceptButton: {
    minHeight: 36,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: MUI.primary,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewAcceptButtonText: { color: MUI.primary, fontSize: 9, fontWeight: '700' },
  balanceCard: {
    minHeight: 94,
    borderRadius: 8,
    backgroundColor: MUI.primary,
    padding: 14,
    marginBottom: 12,
  },
  balanceCardCompact: { minHeight: 66, padding: 10, marginBottom: 7 },
  balanceLabel: { color: '#D0CCD1', fontSize: 10, fontWeight: '600' },
  balanceAmountRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 7, marginTop: 2 },
  balanceAmount: { color: MUI.onPrimary, fontSize: 25, lineHeight: 30, fontWeight: '700' },
  balanceCurrency: { color: MUI.brand, fontSize: 10, fontWeight: '700', marginBottom: 4 },
  balanceHint: { color: '#B8B4B9', fontSize: 10, marginTop: 4 },
  safetyIntro: {
    minHeight: 74,
    borderRadius: 8,
    backgroundColor: MUI.surfaceSelected,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    marginBottom: 10,
  },
  safetyIntroCompact: { minHeight: 48, padding: 8, marginBottom: 7 },
  safetyIntroIcon: {
    width: 42,
    height: 42,
    borderRadius: 8,
    backgroundColor: '#F2E2A8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyIntroCopy: { flex: 1, marginLeft: 12 },
  safetyList: { gap: 8 },
});
