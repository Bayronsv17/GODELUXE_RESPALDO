import React, { memo, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  ListRenderItemInfo,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../components/ui/AppIcon';
import { DRIVER_UI as P } from '../components/ui/driverUiTheme';
import { usePerformanceData } from '../hooks/usePerformanceData';
import type { PerformanceSummary, PerformanceTrip } from '../types';
import { getAppLocale } from '../i18n';
import { useDriverStore } from '../store/useDriverStore';
import { kilometersToMeters } from '../utils/distanceUtils';
import TripSummaryScreen from './TripSummaryScreen';
import RatingScreen from './RatingScreen';

interface Props {
  onClose: () => void;
}

export type PerformancePeriod = 'day' | 'week' | 'month';

const PERIODS: PerformancePeriod[] = ['day', 'week', 'month'];
const TRIP_ROW_HEIGHT = 132;

const atLocalNoon = (date: Date) => new Date(
  date.getFullYear(),
  date.getMonth(),
  date.getDate(),
  12,
  0,
  0,
  0,
);

const startOfPeriod = (period: PerformancePeriod, anchorDate: Date): Date => {
  const start = new Date(anchorDate);
  start.setHours(0, 0, 0, 0);

  if (period === 'week') {
    // Date#getDay starts on Sunday. Convert it to a Monday-based offset.
    const daysSinceMonday = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - daysSinceMonday);
  } else if (period === 'month') {
    start.setDate(1);
  }

  return start;
};

/** Builds inclusive local calendar ranges before converting them to ISO for the API. */
export function getPerformancePeriodRange(
  period: PerformancePeriod,
  anchorDate: Date,
): { fromDate: string; toDate: string } {
  const start = startOfPeriod(period, anchorDate);
  const end = new Date(start);

  if (period === 'week') {
    end.setDate(end.getDate() + 6);
  } else if (period === 'month') {
    end.setMonth(end.getMonth() + 1, 0);
  }

  end.setHours(23, 59, 59, 999);
  return { fromDate: start.toISOString(), toDate: end.toISOString() };
}

/** Moves between periods without losing the selected day when the target month supports it. */
export function shiftPerformanceDate(
  anchorDate: Date,
  period: PerformancePeriod,
  amount: number,
): Date {
  if (period === 'month') {
    const originalDay = anchorDate.getDate();
    const target = new Date(anchorDate);
    target.setDate(1);
    target.setMonth(target.getMonth() + amount);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(originalDay, lastDay));
    return atLocalNoon(target);
  }

  const target = new Date(anchorDate);
  target.setDate(target.getDate() + amount * (period === 'week' ? 7 : 1));
  return atLocalNoon(target);
}

export function canAdvancePerformancePeriod(
  period: PerformancePeriod,
  anchorDate: Date,
  today = new Date(),
): boolean {
  const next = shiftPerformanceDate(anchorDate, period, 1);
  return startOfPeriod(period, next).getTime() <= startOfPeriod(period, today).getTime();
}

const formatDatePart = (date: Date, locale: string, includeYear = false) => date
  .toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' as const } : {}),
  })
  .replace(/\./g, '');

export function formatPerformancePeriodLabel(
  period: PerformancePeriod,
  anchorDate: Date,
  locale = getAppLocale(),
): string {
  if (period === 'day') {
    return formatDatePart(anchorDate, locale, true);
  }

  if (period === 'month') {
    return anchorDate.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  }

  const start = startOfPeriod('week', anchorDate);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const crossesYear = start.getFullYear() !== end.getFullYear();
  const startLabel = formatDatePart(start, locale, crossesYear);
  const endLabel = formatDatePart(end, locale, true);
  return `${startLabel} – ${endLabel}`;
}

const safeCurrency = (currency?: string | null) => (
  typeof currency === 'string' && /^[A-Z]{3}$/i.test(currency) ? currency.toUpperCase() : 'MXN'
);

const formatCurrency = (cents: number, currency: string, locale: string) => {
  const normalizedCents = Number.isFinite(cents) ? cents : 0;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: safeCurrency(currency),
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(normalizedCents / 100);
  } catch {
    return `$${(normalizedCents / 100).toFixed(2)}`;
  }
};

const formatTripDate = (iso: string | null | undefined, locale: string) => {
  if (!iso || Number.isNaN(Date.parse(iso))) return '—';
  return new Date(iso).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

function PerformanceIcon({ name, size = 20, color = P.text }: { name: string; size?: number; color?: string }) {
  return <AppIcon name={name} size={size} color={color} testID={`performance-icon-${name}`} />;
}

function StaticBlock({ style }: { style: object }) {
  return <View accessible={false} style={[styles.skeletonBlock, style]} />;
}

function SummarySkeleton() {
  return (
    <View testID="performance-summary-skeleton" accessibilityLabel="loading">
      <View style={styles.heroCard}>
        <StaticBlock style={styles.skeletonHeroLabel} />
        <StaticBlock style={styles.skeletonHeroAmount} />
        <StaticBlock style={styles.skeletonHeroCaption} />
      </View>
      <View style={styles.metricsGrid}>
        {[0, 1, 2, 3].map(index => (
          <View key={index} style={styles.metricCard}>
            <StaticBlock style={styles.skeletonMetricLabel} />
            <StaticBlock style={styles.skeletonMetricValue} />
            <StaticBlock style={styles.skeletonMetricCaption} />
          </View>
        ))}
      </View>
    </View>
  );
}

function HistorySkeleton() {
  return (
    <View testID="performance-history-skeleton" style={styles.historySkeleton}>
      {[0, 1, 2].map(index => (
        <View key={index} style={styles.tripRow}>
          <View style={styles.tripMain}>
            <StaticBlock style={styles.skeletonTripDate} />
            <StaticBlock style={styles.skeletonTripRoute} />
            <StaticBlock style={styles.skeletonTripRouteShort} />
          </View>
          <StaticBlock style={styles.skeletonTripAmount} />
        </View>
      ))}
    </View>
  );
}

function ErrorState({
  testID,
  title,
  message,
  onRetry,
  compact = false,
}: {
  testID: string;
  title: string;
  message?: string | null;
  onRetry: () => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.stateCard, compact && styles.stateCardCompact]}
      testID={testID}
    >
      <PerformanceIcon name="wifi-off" size={compact ? 20 : 26} color={P.error} />
      <View style={styles.stateCopy}>
        <Text style={styles.stateTitle}>{title}</Text>
        {message ? <Text style={styles.stateMessage}>{message}</Text> : null}
      </View>
      <Pressable
        accessibilityLabel={t('performance.retry', 'Retry')}
        accessibilityRole="button"
        hitSlop={8}
        onPress={onRetry}
        style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
      >
        <Text style={styles.retryText}>{t('performance.retry', 'Retry')}</Text>
      </Pressable>
    </View>
  );
}

const MetricCard = memo(function MetricCard({
  icon,
  label,
  value,
  caption,
  narrow,
}: {
  icon: string;
  label: string;
  value: string;
  caption: string;
  narrow: boolean;
}) {
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricHeading}>
        <PerformanceIcon name={icon} size={18} color={P.textSecondary} />
        <Text style={styles.metricLabel} numberOfLines={2}>{label}</Text>
      </View>
      <Text
        adjustsFontSizeToFit
        minimumFontScale={0.72}
        numberOfLines={1}
        style={[styles.metricValue, narrow && styles.metricValueNarrow]}
      >
        {value}
      </Text>
      <Text style={styles.metricCaption} numberOfLines={2}>{caption}</Text>
    </View>
  );
});

function LoadedSummary({
  summary,
  locale,
  narrow,
}: {
  summary: PerformanceSummary;
  locale: string;
  narrow: boolean;
}) {
  const { t } = useTranslation();
  const currency = safeCurrency(summary.currency);
  const partial = summary.settledTrips < summary.completedTrips;
  const averageNet = summary.averageNetPerSettledTripCents == null
    ? '—'
    : formatCurrency(summary.averageNetPerSettledTripCents, currency, locale);
  const netPerKm = summary.netPerKmCents == null
    ? '—'
    : formatCurrency(summary.netPerKmCents, currency, locale);
  const rating = summary.averageRating == null ? '—' : summary.averageRating.toFixed(1);

  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityLabel={t('performance.summaryAccessibility', 'Net earnings {{amount}}, {{count}} trips', {
        amount: formatCurrency(summary.netEarningsCents, currency, locale),
        count: summary.completedTrips,
      })}
      testID="performance-summary"
    >
      <View style={styles.heroCard}>
        <View style={styles.heroLabelRow}>
          <PerformanceIcon name="account-balance-wallet" size={20} color={P.textSecondary} />
          <Text style={styles.heroLabel}>{t('performance.netEarnings', 'Net earnings')}</Text>
        </View>
        <Text
          adjustsFontSizeToFit
          minimumFontScale={0.58}
          numberOfLines={1}
          style={[styles.heroAmount, narrow && styles.heroAmountNarrow]}
        >
          {formatCurrency(summary.netEarningsCents, currency, locale)}
        </Text>
        <Text style={styles.heroCaption}>
          {t('performance.periodCurrency', 'Real settled amount · {{currency}}', { currency })}
        </Text>
      </View>

      {partial ? (
        <View
          accessibilityRole="alert"
          style={styles.partialNotice}
          testID="performance-partial-notice"
        >
          <PerformanceIcon name="info-outline" size={20} color={P.warning} />
          <Text style={styles.partialText}>
            {t('performance.partialCoverage', 'Partial data: {{settled}} of {{total}} trips reconciled.', {
              settled: summary.settledTrips,
              total: summary.completedTrips,
            })}
          </Text>
        </View>
      ) : null}

      <View style={styles.metricsGrid}>
        <MetricCard
          icon="directions-car"
          label={t('performance.trips', 'Trips')}
          value={String(summary.completedTrips)}
          caption={t('performance.completedInPeriod', 'Completed in this period')}
          narrow={narrow}
        />
        <MetricCard
          icon="payments"
          label={t('performance.averageNet', 'Average net / trip')}
          value={averageNet}
          caption={t('performance.settledCoverage', '{{count}} reconciled', { count: summary.settledTrips })}
          narrow={narrow}
        />
        <MetricCard
          icon="route"
          label={t('performance.netPerKm', 'Net / km')}
          value={netPerKm}
          caption={t('performance.distanceCoverage', '{{distance}} km across {{count}} trips', {
            count: summary.distanceTrips,
            distance: summary.totalDistanceKm.toLocaleString(locale, { maximumFractionDigits: 1 }),
          })}
          narrow={narrow}
        />
        <MetricCard
          icon="star-outline"
          label={t('performance.rating', 'Rating')}
          value={rating}
          caption={t('performance.ratingCoverage', '{{count}} ratings', { count: summary.ratedTrips })}
          narrow={narrow}
        />
      </View>
    </View>
  );
}

const TripRow = memo(function TripRow({
  item,
  locale,
  currency,
  onPress,
}: {
  item: PerformanceTrip;
  locale: string;
  currency: string;
  onPress: (trip: PerformanceTrip) => void;
}) {
  const { t } = useTranslation();
  const dateLabel = formatTripDate(item.createdAt, locale);
  const origin = item.originAddress?.trim() || t('performance.addressUnavailable', 'Address unavailable');
  const destination = item.destAddress?.trim() || t('performance.addressUnavailable', 'Address unavailable');
  const settled = item.financial.status === 'SETTLED' && item.financial.netCents != null;
  const amount = settled ? formatCurrency(item.financial.netCents!, currency, locale) : '—';

  return (
    <Pressable
      accessibilityHint={t('performance.openTripHint', 'Opens the trip details')}
      accessibilityLabel={t('performance.tripAccessibility', '{{date}}. From {{origin}} to {{destination}}. Net {{amount}}.', {
        date: dateLabel,
        origin,
        destination,
        amount,
      })}
      accessibilityRole="button"
      onPress={() => onPress(item)}
      style={({ pressed }) => [styles.tripRow, pressed && styles.tripRowPressed]}
      testID={`performance-trip-${item.id}`}
    >
      <View style={styles.tripMain}>
        <Text style={styles.tripDate}>{dateLabel}</Text>
        <View style={styles.routeLine}>
          <PerformanceIcon name="trip-origin" size={15} color={P.textSecondary} />
          <Text style={styles.routeText} numberOfLines={1}>{origin}</Text>
        </View>
        <View style={styles.routeLine}>
          <PerformanceIcon name="place" size={16} color={P.textSecondary} />
          <Text style={styles.routeText} numberOfLines={1}>{destination}</Text>
        </View>
      </View>
      <View style={styles.tripAside}>
        <Text
          adjustsFontSizeToFit
          minimumFontScale={0.72}
          numberOfLines={1}
          style={[styles.tripAmount, !settled && styles.tripAmountMissing]}
        >
          {amount}
        </Text>
        {!settled ? (
          <Text style={styles.tripPending} numberOfLines={2}>
            {t('performance.pendingReconciliation', 'Pending reconciliation')}
          </Text>
        ) : null}
        <PerformanceIcon name="chevron-right" size={22} color={P.textSecondary} />
      </View>
    </Pressable>
  );
});

export default function AnalyticsDashboardScreen({ onClose }: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const narrow = width < 360;
  const locale = getAppLocale();
  const ownerId = useDriverStore(state => state.driverAccount?.userId ?? state.carId);
  const [period, setPeriod] = useState<PerformancePeriod>('day');
  const [anchorDate, setAnchorDate] = useState(() => atLocalNoon(new Date()));
  const [selectedTrip, setSelectedTrip] = useState<PerformanceTrip | null>(null);
  const [showPassengerRating, setShowPassengerRating] = useState(false);
  const [iosDatePickerVisible, setIosDatePickerVisible] = useState(false);
  const [iosDraftDate, setIosDraftDate] = useState(anchorDate);
  const range = useMemo(
    () => getPerformancePeriodRange(period, anchorDate),
    [anchorDate, period],
  );
  const performance = usePerformanceData({ ownerId, ...range });
  const {
    summary,
    trips,
    summaryStatus,
    historyStatus,
    summaryError,
    historyError,
    loadMoreError,
    loadingMore,
    hasMore,
    refresh,
    retrySummary,
    retryHistory,
    loadMore,
    submitPassengerFeedback,
  } = performance;
  const currentPeriodLabel = useMemo(
    () => formatPerformancePeriodLabel(period, anchorDate, locale),
    [anchorDate, locale, period],
  );
  const canAdvance = canAdvancePerformancePeriod(period, anchorDate);
  const refreshing = summaryStatus === 'refreshing' || historyStatus === 'refreshing';
  const refreshDisabled = !ownerId || refreshing;
  const summaryInitiallyLoading = Boolean(ownerId) && !summary && (summaryStatus === 'idle' || summaryStatus === 'loading');
  const historyInitiallyLoading = Boolean(ownerId) && trips.length === 0 && (historyStatus === 'idle' || historyStatus === 'loading');
  const currency = safeCurrency(summary?.currency);

  const announceDate = useCallback((date: Date, nextPeriod = period) => {
    AccessibilityInfo.announceForAccessibility(
      t('performance.showingPeriod', 'Showing {{period}}', {
        period: formatPerformancePeriodLabel(nextPeriod, date, locale),
      }),
    );
  }, [locale, period, t]);

  const selectDate = useCallback((date: Date) => {
    const today = atLocalNoon(new Date());
    const safeDate = atLocalNoon(date.getTime() > today.getTime() ? today : date);
    setAnchorDate(safeDate);
    announceDate(safeDate);
  }, [announceDate]);

  const handlePeriodChange = useCallback((nextPeriod: PerformancePeriod) => {
    if (nextPeriod === period) return;
    setPeriod(nextPeriod);
    AccessibilityInfo.announceForAccessibility(
      t('performance.periodSelected', '{{period}} selected', {
        period: nextPeriod === 'day'
          ? t('performance.daily', 'Daily')
          : nextPeriod === 'week'
            ? t('performance.weekly', 'Week')
            : t('performance.monthly', 'Month'),
      }),
    );
    announceDate(anchorDate, nextPeriod);
  }, [anchorDate, announceDate, period, t]);

  const movePeriod = useCallback((amount: -1 | 1) => {
    if (amount > 0 && !canAdvance) return;
    const next = shiftPerformanceDate(anchorDate, period, amount);
    setAnchorDate(next);
    announceDate(next);
  }, [anchorDate, announceDate, canAdvance, period]);

  const openDatePicker = useCallback(() => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: anchorDate,
        maximumDate: new Date(),
        mode: 'date',
        display: 'default',
        onChange: (event: DateTimePickerEvent, date?: Date) => {
          if (event.type === 'set' && date) selectDate(date);
        },
      });
      return;
    }

    setIosDraftDate(anchorDate);
    setIosDatePickerVisible(true);
  }, [anchorDate, selectDate]);

  const renderTrip = useCallback(({ item }: ListRenderItemInfo<PerformanceTrip>) => (
    <TripRow item={item} locale={locale} currency={currency} onPress={setSelectedTrip} />
  ), [currency, locale]);

  const historyEmpty = !ownerId ? null : historyInitiallyLoading ? (
    <HistorySkeleton />
  ) : historyStatus === 'error' && trips.length === 0 ? (
    <View style={styles.horizontalSection}>
      <ErrorState
        testID="performance-history-error"
        title={t('performance.historyError', 'Could not load trip history')}
        message={historyError}
        onRetry={retryHistory}
      />
    </View>
  ) : (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.stateCard, styles.emptyState]}
      testID="performance-history-empty"
    >
      <PerformanceIcon name="directions-car" size={30} color={P.textSecondary} />
      <Text style={styles.stateTitle}>{t('performance.noTrips', 'No trips in this period')}</Text>
      <Text style={styles.stateMessage}>{t('performance.noTripsHint', 'Choose another date or check back after completing a trip.')}</Text>
    </View>
  );

  const listFooter = loadingMore ? (
    <View style={styles.paginationLoading} testID="performance-loading-more">
      <ActivityIndicator color={P.text} />
      <Text style={styles.paginationStatus}>{t('performance.loadingMoreTrips', 'Loading more trips...')}</Text>
    </View>
  ) : loadMoreError ? (
    <View style={styles.horizontalSection}>
      <ErrorState
        compact
        testID="performance-load-more-error"
        title={t('performance.loadMoreError', 'Could not load more trips')}
        message={loadMoreError}
        onRetry={loadMore}
      />
    </View>
  ) : hasMore ? (
    <Pressable
      accessibilityLabel={t('performance.loadMoreTrips', 'Load more trips')}
      accessibilityRole="button"
      onPress={loadMore}
      style={({ pressed }) => [styles.loadMoreButton, pressed && styles.pressed]}
      testID="performance-load-more"
    >
      <PerformanceIcon name="add" size={20} />
      <Text style={styles.loadMoreText}>{t('performance.loadMoreTrips', 'Load more trips')}</Text>
    </Pressable>
  ) : <View style={styles.listEndSpace} />;

  const listHeader = (
    <View>
      <View style={[styles.horizontalSection, narrow && styles.horizontalSectionNarrow]}>
        <View accessibilityRole="tablist" style={styles.segmentedControl}>
          {PERIODS.map(item => {
            const selected = item === period;
            const label = item === 'day'
              ? t('performance.daily', 'Daily')
              : item === 'week'
                ? t('performance.weekly', 'Week')
                : t('performance.monthly', 'Month');
            return (
              <Pressable
                key={item}
                accessibilityLabel={label}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => handlePeriodChange(item)}
                style={({ pressed }) => [
                  styles.segment,
                  selected && styles.segmentSelected,
                  pressed && styles.pressed,
                ]}
                testID={`performance-tab-${item}`}
              >
                <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.dateNavigation}>
          <Pressable
            accessibilityLabel={t('performance.previousPeriod', 'Previous period')}
            accessibilityRole="button"
            onPress={() => movePeriod(-1)}
            style={({ pressed }) => [styles.dateArrow, pressed && styles.pressed]}
            testID="performance-date-prev"
          >
            <PerformanceIcon name="chevron-left" size={25} />
          </Pressable>
          <Pressable
            accessibilityHint={t('performance.chooseDateHint', 'Opens the date picker')}
            accessibilityLabel={t('performance.chooseDate', 'Choose date. {{date}}', { date: currentPeriodLabel })}
            accessibilityRole="button"
            onPress={openDatePicker}
            style={({ pressed }) => [styles.dateButton, pressed && styles.pressed]}
            testID="performance-date-picker"
          >
            <PerformanceIcon name="calendar-today" size={18} />
            <Text adjustsFontSizeToFit minimumFontScale={0.78} numberOfLines={1} style={styles.dateLabel}>
              {currentPeriodLabel}
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel={t('performance.nextPeriod', 'Next period')}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canAdvance }}
            disabled={!canAdvance}
            onPress={() => movePeriod(1)}
            style={({ pressed }) => [styles.dateArrow, !canAdvance && styles.disabled, pressed && styles.pressed]}
            testID="performance-date-next"
          >
            <PerformanceIcon name="chevron-right" size={25} color={canAdvance ? P.text : P.outline} />
          </Pressable>
        </View>

        {summaryInitiallyLoading ? <SummarySkeleton /> : null}
        {!ownerId ? (
          <View style={[styles.stateCard, styles.sessionState]} testID="performance-session-missing">
            <PerformanceIcon name="person-off" size={28} color={P.textSecondary} />
            <Text style={styles.stateTitle}>{t('performance.sessionMissing', 'No active driver session')}</Text>
            <Text style={styles.stateMessage}>
              {t('performance.sessionMissingHint', 'Return to the home screen and try again after your account loads.')}
            </Text>
          </View>
        ) : null}
        {!summary && summaryStatus === 'error' ? (
          <ErrorState
            testID="performance-summary-error"
            title={t('performance.summaryError', 'Could not load your performance summary')}
            message={summaryError}
            onRetry={retrySummary}
          />
        ) : null}
        {summary ? <LoadedSummary summary={summary} locale={locale} narrow={narrow} /> : null}
        {summary && summaryStatus === 'error' ? (
          <ErrorState
            compact
            testID="performance-summary-error"
            title={t('performance.summaryUpdateError', 'The summary could not be updated')}
            message={summaryError}
            onRetry={retrySummary}
          />
        ) : null}

        <View style={styles.historyHeadingRow}>
          <View>
            <Text style={styles.sectionTitle}>{t('performance.tripHistory', 'Trip history')}</Text>
            <Text style={styles.sectionCaption}>{t('performance.historyCaption', 'Net amount and stored route for each trip')}</Text>
          </View>
          {historyStatus === 'refreshing' ? <ActivityIndicator color={P.textSecondary} size="small" /> : null}
        </View>
        {historyStatus === 'error' && trips.length > 0 ? (
          <ErrorState
            compact
            testID="performance-history-error"
            title={t('performance.historyUpdateError', 'The trip history could not be updated')}
            message={historyError}
            onRetry={retryHistory}
          />
        ) : null}
      </View>
    </View>
  );

  const selectedGrossCents = selectedTrip?.financial.grossCents;
  const selectedFare = selectedGrossCents == null
    ? selectedTrip?.fareTotal ?? 0
    : selectedGrossCents / 100;

  return (
    <View style={styles.screen} testID="performance-screen">
      <StatusBar backgroundColor={P.background} barStyle="dark-content" />
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <Pressable
          accessibilityLabel={t('performance.back', 'Back')}
          accessibilityRole="button"
          hitSlop={4}
          onPress={onClose}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
          testID="performance-back"
        >
          <PerformanceIcon name="arrow-back" size={24} />
        </Pressable>
        <Text adjustsFontSizeToFit minimumFontScale={0.8} numberOfLines={1} style={styles.headerTitle}>
          {t('performance.title', 'My Performance')}
        </Text>
        <Pressable
          accessibilityLabel={t('performance.refresh', 'Refresh performance')}
          accessibilityRole="button"
          accessibilityState={{ busy: refreshing, disabled: refreshDisabled }}
          disabled={refreshDisabled}
          hitSlop={4}
          onPress={refresh}
          style={({ pressed }) => [styles.headerButton, refreshDisabled && styles.disabled, pressed && styles.pressed]}
          testID="performance-refresh"
        >
          {refreshing
            ? <ActivityIndicator color={P.text} size="small" />
            : <PerformanceIcon name="refresh" size={23} />}
        </Pressable>
      </View>

      <FlatList
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        data={trips}
        getItemLayout={(_, index) => ({
          length: TRIP_ROW_HEIGHT,
          offset: TRIP_ROW_HEIGHT * index,
          index,
        })}
        initialNumToRender={10}
        keyExtractor={item => item.id}
        ListEmptyComponent={historyEmpty}
        ListFooterComponent={listFooter}
        ListHeaderComponent={listHeader}
        maxToRenderPerBatch={10}
        refreshControl={(
          <RefreshControl
            colors={[P.text]}
            enabled={Boolean(ownerId)}
            onRefresh={refresh}
            refreshing={refreshing}
            tintColor={P.text}
          />
        )}
        removeClippedSubviews={Platform.OS === 'android'}
        renderItem={renderTrip}
        showsVerticalScrollIndicator={false}
        windowSize={5}
      />

      <Modal
        animationType="fade"
        onRequestClose={() => setIosDatePickerVisible(false)}
        transparent
        visible={iosDatePickerVisible}
      >
        <View
          accessibilityViewIsModal
          style={styles.dateModalBackdrop}
          testID="performance-ios-date-modal"
        >
          <View pointerEvents="none" style={styles.dateModalScrim} />
          <View style={[styles.dateModalCard, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.dateModalHeader}>
              <Pressable
                accessibilityLabel={t('performance.cancel', 'Cancel')}
                accessibilityRole="button"
                onPress={() => setIosDatePickerVisible(false)}
                style={styles.modalAction}
              >
                <Text style={styles.modalActionText}>{t('performance.cancel', 'Cancel')}</Text>
              </Pressable>
              <Text style={styles.dateModalTitle}>{t('performance.selectDate', 'Select a date')}</Text>
              <Pressable
                accessibilityLabel={t('performance.done', 'Done')}
                accessibilityRole="button"
                onPress={() => {
                  setIosDatePickerVisible(false);
                  selectDate(iosDraftDate);
                }}
                style={styles.modalAction}
              >
                <Text style={[styles.modalActionText, styles.modalDoneText]}>{t('performance.done', 'Done')}</Text>
              </Pressable>
            </View>
            <DateTimePicker
              display="spinner"
              locale={locale}
              maximumDate={new Date()}
              mode="date"
              onChange={(_event, date) => {
                if (date) setIosDraftDate(atLocalNoon(date));
              }}
              testID="performance-ios-datepicker"
              value={iosDraftDate}
            />
          </View>
        </View>
      </Modal>

      <Modal
        animationType="slide"
        onRequestClose={() => { setShowPassengerRating(false); setSelectedTrip(null); }}
        presentationStyle="pageSheet"
        visible={Boolean(selectedTrip)}
      >
        {selectedTrip && showPassengerRating ? (
          <RatingScreen
            riderName={selectedTrip.passengerUsername ?? undefined}
            onSubmit={async (rating, comment) => {
              const result = await submitPassengerFeedback({
                orderId: selectedTrip.id, rating, comment,
                idempotencyKey: `passenger-feedback:${selectedTrip.id}:${rating}`,
              });
              setSelectedTrip(current => {
                if (!current || current.id !== result.orderId) return current;
                return {
                  ...current,
                  passengerRating: result.rating,
                  passengerComment: comment.trim() || null,
                };
              });
              setShowPassengerRating(false);
              refresh();
            }}
          />
        ) : selectedTrip ? (
          <TripSummaryScreen
            durationMin={(() => {
              const trip = selectedTrip as PerformanceTrip & {
                durationMin?: number;
                duration?: number;
                startedAt?: string | null;
                completedAt?: string | null;
              };
              const explicit = trip.durationMin ?? trip.duration;
              if (typeof explicit === 'number' && Number.isFinite(explicit)) return explicit;
              const startedAt = trip.startedAt ? Date.parse(trip.startedAt) : NaN;
              const completedAt = trip.completedAt ? Date.parse(trip.completedAt) : NaN;
              return Number.isFinite(startedAt) && Number.isFinite(completedAt) && completedAt >= startedAt
                ? (completedAt - startedAt) / 60000
                : null;
            })()}
            fareTotal={selectedFare}
            financial={{ ...selectedTrip.financial, currency }}
            onContinue={() => setSelectedTrip(null)}
            onRatePassenger={selectedTrip.status === 'COMPLETED' && selectedTrip.passengerRating == null && !selectedTrip.passengerReviewedAt
              ? () => setShowPassengerRating(true)
              : undefined}
            order={selectedTrip}
            quotedDistanceMeters={typeof selectedTrip.distance === 'number' && selectedTrip.distance > 0
              ? kilometersToMeters(selectedTrip.distance)
              : null}
          />
        ) : null}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.background },
  header: {
    alignItems: 'center',
    backgroundColor: P.background,
    flexDirection: 'row',
    minHeight: 64,
    paddingBottom: 8,
    paddingHorizontal: 16,
  },
  headerButton: {
    alignItems: 'center',
    borderRadius: 24,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  headerTitle: {
    color: P.text,
    flex: 1,
    fontSize: 21,
    fontWeight: '700',
    textAlign: 'center',
  },
  horizontalSection: { marginHorizontal: 16 },
  horizontalSectionNarrow: { marginHorizontal: 12 },
  segmentedControl: {
    backgroundColor: P.surfaceVariant,
    borderColor: P.outlineVariant,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    marginTop: 8,
    padding: 4,
  },
  segment: {
    alignItems: 'center',
    borderRadius: 14,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 6,
  },
  segmentSelected: {
    backgroundColor: P.surface,
    borderColor: P.outlineVariant,
    borderWidth: 1,
  },
  segmentText: { color: P.textSecondary, fontSize: 14, fontWeight: '600' },
  segmentTextSelected: { color: P.text, fontWeight: '700' },
  dateNavigation: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
    marginTop: 12,
  },
  dateArrow: {
    alignItems: 'center',
    borderRadius: 24,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  dateButton: {
    alignItems: 'center',
    backgroundColor: P.surface,
    borderColor: P.outlineVariant,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    height: 48,
    justifyContent: 'center',
    marginHorizontal: 4,
    paddingHorizontal: 10,
  },
  dateLabel: { color: P.text, fontSize: 14, fontWeight: '700', marginLeft: 8 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.65 },
  heroCard: {
    backgroundColor: P.surface,
    borderColor: P.outlineVariant,
    borderRadius: 22,
    borderWidth: 1,
    marginBottom: 12,
    paddingHorizontal: 20,
    paddingVertical: 22,
  },
  heroLabelRow: { alignItems: 'center', flexDirection: 'row' },
  heroLabel: { color: P.textSecondary, fontSize: 14, fontWeight: '700', marginLeft: 8 },
  heroAmount: {
    color: P.text,
    fontSize: 42,
    fontVariant: ['tabular-nums'],
    fontWeight: '800',
    letterSpacing: -1.1,
    marginTop: 8,
  },
  heroAmountNarrow: { fontSize: 36 },
  heroCaption: { color: P.textSecondary, fontSize: 12, marginTop: 6 },
  partialNotice: {
    alignItems: 'flex-start',
    backgroundColor: P.warningContainer,
    borderColor: P.outlineVariant,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  partialText: { color: P.text, flex: 1, fontSize: 13, lineHeight: 18, marginLeft: 9 },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  metricCard: {
    backgroundColor: P.surface,
    borderColor: P.outlineVariant,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 10,
    minHeight: 132,
    padding: 14,
    width: '48.4%',
  },
  metricHeading: { alignItems: 'center', flexDirection: 'row', minHeight: 36 },
  metricLabel: { color: P.textSecondary, flex: 1, fontSize: 12, fontWeight: '600', marginLeft: 7 },
  metricValue: { color: P.text, fontSize: 23, fontVariant: ['tabular-nums'], fontWeight: '800', marginTop: 4 },
  metricValueNarrow: { fontSize: 20 },
  metricCaption: { color: P.textSecondary, fontSize: 11, lineHeight: 15, marginTop: 5 },
  historyHeadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 16,
  },
  sectionTitle: { color: P.text, fontSize: 18, fontWeight: '700' },
  sectionCaption: { color: P.textSecondary, fontSize: 12, marginTop: 3 },
  tripRow: {
    backgroundColor: P.surface,
    borderColor: P.outlineVariant,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    height: TRIP_ROW_HEIGHT - 10,
    marginBottom: 10,
    marginHorizontal: 16,
    paddingHorizontal: 15,
    paddingVertical: 14,
  },
  tripRowPressed: { backgroundColor: P.surfaceVariant },
  tripMain: { flex: 1, justifyContent: 'center', minWidth: 0 },
  tripDate: { color: P.textSecondary, fontSize: 11, fontWeight: '600', marginBottom: 8 },
  routeLine: { alignItems: 'center', flexDirection: 'row', marginBottom: 5 },
  routeText: { color: P.text, flex: 1, fontSize: 13, marginLeft: 7 },
  tripAside: { alignItems: 'flex-end', justifyContent: 'center', marginLeft: 8, width: 92 },
  tripAmount: { color: P.text, fontSize: 16, fontVariant: ['tabular-nums'], fontWeight: '800', maxWidth: 92 },
  tripAmountMissing: { color: P.textSecondary },
  tripPending: { color: P.warning, fontSize: 10, lineHeight: 13, marginBottom: 3, marginTop: 3, textAlign: 'right' },
  stateCard: {
    alignItems: 'center',
    backgroundColor: P.surface,
    borderColor: P.outlineVariant,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 12,
    padding: 20,
  },
  stateCardCompact: { flexDirection: 'row', padding: 14 },
  stateCopy: { alignItems: 'center', flex: 1, marginHorizontal: 10 },
  stateTitle: { color: P.text, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  stateMessage: { color: P.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 4, textAlign: 'center' },
  emptyState: { marginHorizontal: 16, minHeight: 150, justifyContent: 'center' },
  sessionState: { minHeight: 150, justifyContent: 'center' },
  retryButton: {
    alignItems: 'center',
    borderColor: P.outline,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    marginTop: 12,
    minHeight: 48,
    minWidth: 92,
    paddingHorizontal: 14,
  },
  retryText: { color: P.text, fontSize: 13, fontWeight: '700' },
  loadMoreButton: {
    alignItems: 'center',
    alignSelf: 'center',
    borderColor: P.outline,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: 12,
    marginTop: 6,
    minHeight: 48,
    paddingHorizontal: 20,
  },
  loadMoreText: { color: P.text, fontSize: 14, fontWeight: '700', marginLeft: 7 },
  paginationLoading: { alignItems: 'center', minHeight: 72, paddingVertical: 12 },
  paginationStatus: { color: P.textSecondary, fontSize: 12, marginTop: 7 },
  listEndSpace: { height: 16 },
  historySkeleton: { paddingTop: 0 },
  skeletonBlock: { backgroundColor: P.skeleton, borderRadius: 8 },
  skeletonHeroLabel: { height: 16, width: '36%' },
  skeletonHeroAmount: { height: 42, marginTop: 14, width: '68%' },
  skeletonHeroCaption: { height: 12, marginTop: 12, width: '48%' },
  skeletonMetricLabel: { height: 12, marginTop: 4, width: '68%' },
  skeletonMetricValue: { height: 24, marginTop: 19, width: '75%' },
  skeletonMetricCaption: { height: 10, marginTop: 12, width: '58%' },
  skeletonTripDate: { height: 10, marginBottom: 14, width: '34%' },
  skeletonTripRoute: { height: 12, marginBottom: 10, width: '88%' },
  skeletonTripRouteShort: { height: 12, width: '70%' },
  skeletonTripAmount: { height: 18, marginLeft: 12, marginTop: 20, width: 64 },
  dateModalBackdrop: { flex: 1, justifyContent: 'flex-end' },
  dateModalScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: P.text,
    opacity: 0.28,
  },
  dateModalCard: {
    backgroundColor: P.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  dateModalHeader: { alignItems: 'center', flexDirection: 'row', minHeight: 52 },
  dateModalTitle: { color: P.text, flex: 1, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  modalAction: { alignItems: 'center', justifyContent: 'center', minHeight: 48, minWidth: 64 },
  modalActionText: { color: P.textSecondary, fontSize: 14, fontWeight: '600' },
  modalDoneText: { color: P.text },
});
