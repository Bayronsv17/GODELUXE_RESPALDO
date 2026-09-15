import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  FlatList,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { APP_CONFIG } from '../config/appConfig';
import BackupCardSetup from '../components/stripe/BackupCardSetup';
import { AppIcon } from '../components/ui/AppIcon';
import { DRIVER_UI as P } from '../components/ui/driverUiTheme';
import { useWalletData, WalletLoadStatus } from '../hooks/useWalletData';
import type { StripeConnectAccount, WalletTransaction } from '../types';
import { useDriverStore } from '../store/useDriverStore';
import { WalletDateFilter, WalletTabType } from '../store/useWalletStore';
import { getAppLocale } from '../i18n';
import { formatClabeWithSpaces, isValidClabe, normalizeClabe } from '../utils/clabe';

const DATE_FILTERS: Array<{ key: WalletDateFilter; translation: string }> = [
  { key: 'TODAY', translation: 'wallet.today' },
  { key: 'WEEK', translation: 'wallet.days7' },
  { key: 'MONTH', translation: 'wallet.days30' },
  { key: 'ALL', translation: 'wallet.all' },
];

const formatMXN = (cents: number, locale = getAppLocale()) => {
  const sign = cents < 0 ? '-' : '';
  return `${sign}$${Math.abs(cents / 100).toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const formatDate = (iso: string, locale = getAppLocale()) =>
  new Date(iso).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const formatLastUpdated = (timestamp: number, t: any) => {
  const minutes = Math.floor(Math.max(0, Date.now() - timestamp) / 60000);
  if (minutes < 1) return t('wallet.updatedJustNow', 'Updated just now');
  if (minutes < 60) return t('wallet.updatedMinutesAgo', 'Updated {{count}} min ago', { count: minutes });
  return t('wallet.updatedHoursAgo', 'Updated {{count}} h ago', { count: Math.floor(minutes / 60) });
};

function WalletIcon({ name, size = 20, color = P.text }: { name: string; size?: number; color?: string }) {
  return <AppIcon name={name} size={size} color={color} testID={`wallet-icon-${name}`} />;
}

function useSkeletonOpacity() {
  const opacity = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    let animation: Animated.CompositeAnimation | undefined;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then(reduceMotion => {
      if (cancelled || reduceMotion) {
        return;
      }
      animation = Animated.loop(Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 720, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.55, duration: 720, useNativeDriver: true }),
      ]));
      animation.start();
    });
    return () => {
      cancelled = true;
      animation?.stop();
    };
  }, [opacity]);

  return opacity;
}

function SkeletonBlock({ style, opacity }: { style: StyleProp<ViewStyle>; opacity: Animated.Value }) {
  return <Animated.View accessible={false} style={[styles.skeletonBlock, style, { opacity }]} />;
}

function WalletInitialSkeleton() {
  const opacity = useSkeletonOpacity();
  return (
    <View testID="wallet-initial-skeleton" style={styles.initialSkeleton}>
      <View style={styles.balanceCard}>
        <SkeletonBlock opacity={opacity} style={styles.skeletonLabel} />
        <SkeletonBlock opacity={opacity} style={styles.skeletonBalance} />
        <SkeletonBlock opacity={opacity} style={styles.skeletonStatus} />
        <SkeletonBlock opacity={opacity} style={styles.skeletonPayoutInfo} />
      </View>
      <View style={styles.connectCardSkeleton}>
        <SkeletonBlock opacity={opacity} style={styles.skeletonConnectIcon} />
        <View style={styles.flex}>
          <SkeletonBlock opacity={opacity} style={styles.skeletonConnectTitle} />
          <SkeletonBlock opacity={opacity} style={styles.skeletonConnectBody} />
        </View>
      </View>
      <View style={styles.navCard}>
        <SkeletonBlock opacity={opacity} style={styles.skeletonTabs} />
        <View style={styles.skeletonFilterRow}>
          {DATE_FILTERS.map(filter => <SkeletonBlock key={filter.key} opacity={opacity} style={styles.skeletonFilter} />)}
        </View>
      </View>
      <View style={styles.statsRow}>
        {[0, 1, 2].map(index => <SkeletonBlock key={index} opacity={opacity} style={styles.skeletonStatCard} />)}
      </View>
      <WalletHistorySkeleton rows={3} />
    </View>
  );
}

function WalletHistorySkeleton({ rows = 3, testID = 'wallet-history-skeleton' }: { rows?: number; testID?: string }) {
  const opacity = useSkeletonOpacity();
  return (
    <View testID={testID} style={styles.historySkeletonWrap}>
      <SkeletonBlock opacity={opacity} style={styles.historySkeletonHeader} />
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.historySkeletonRow}>
          <SkeletonBlock opacity={opacity} style={styles.historySkeletonIcon} />
          <View style={styles.historySkeletonBody}>
            <SkeletonBlock opacity={opacity} style={styles.historySkeletonPrimary} />
            <SkeletonBlock opacity={opacity} style={styles.historySkeletonSecondary} />
          </View>
          <SkeletonBlock opacity={opacity} style={styles.historySkeletonAmount} />
        </View>
      ))}
    </View>
  );
}

const WalletTabs = React.memo(function WalletTabs({
  active,
  onChange,
}: {
  active: WalletTabType;
  onChange: (tab: WalletTabType) => void;
}) {
  const { t } = useTranslation();
  const tabs: Array<{ key: WalletTabType; label: string; icon: string }> = [
    { key: 'TRIPS', label: t('wallet.trips', 'Trips'), icon: 'directions-car' },
    { key: 'PAYOUTS', label: t('wallet.payouts', 'Payouts'), icon: 'arrow-upward' },
  ];

  return (
    <View style={styles.tabs} accessibilityRole="tablist">
      {tabs.map(tab => {
        const selected = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(tab.key)}
            style={({ pressed }) => [
              styles.tab,
              selected && styles.tabSelected,
              pressed && styles.pressed,
            ]}
            testID={`wallet-tab-${tab.key.toLowerCase()}`}
          >
            <WalletIcon name={tab.icon} size={17} color={selected ? P.text : P.textSecondary} />
            <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
});

const DateFilters = React.memo(function DateFilters({
  active,
  onChange,
}: {
  active: WalletDateFilter;
  onChange: (filter: WalletDateFilter) => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.filterRow} accessibilityRole="radiogroup">
      {DATE_FILTERS.map(filter => {
        const selected = filter.key === active;
        const label = t(filter.translation);
        return (
          <Pressable
            key={filter.key}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => onChange(filter.key)}
            style={({ pressed }) => [
              styles.filter,
              selected && styles.filterSelected,
              pressed && styles.pressed,
            ]}
            testID={`wallet-filter-${filter.key.toLowerCase()}`}
          >
            <Text style={[styles.filterText, selected && styles.filterTextSelected]} numberOfLines={1}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
});

const ConnectBankCard = React.memo(function ConnectBankCard({
  loading,
  clabe,
  onClabeChange,
  onPress,
  onCancel,
  compact,
}: {
  loading: boolean;
  clabe: string;
  onClabeChange: (value: string) => void;
  onPress: () => void;
  onCancel?: () => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const valid = isValidClabe(clabe);

  return (
    <View style={[styles.connectCardCol, compact && styles.connectCardColCompact]}>
      <View style={styles.connectCardHeader}>
        <View style={styles.connectIconSmall}>
          <WalletIcon name="account-balance" size={22} color={P.surface} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.connectTitle}>{t('wallet.bankAccountTitle', 'Cuenta bancaria para depósitos')}</Text>
          <Text style={styles.connectDescription}>
            {t('wallet.clabeHint', 'Escribe tu CLABE de 18 dígitos para recibir tus ganancias automáticamente cada semana.')}
          </Text>
        </View>
      </View>

      {/* Field header with counter & validation badge */}
      <View style={styles.clabeFieldHeader}>
        <Text style={styles.clabeFieldLabel}>
          {t('wallet.clabeFieldLabel', 'CLABE interbancaria (18 dígitos)')}
        </Text>
        {valid ? (
          <View style={styles.validBadge}>
            <WalletIcon name="check-circle" size={13} color="#00C853" />
            <Text style={styles.validBadgeText}>{t('wallet.validClabeBadge', 'VÁLIDA')}</Text>
          </View>
        ) : (
          <Text style={styles.counterText}>{clabe.length} / 18</Text>
        )}
      </View>

      {/* Designed input field with bank icon, grouped spacing, and clear button */}
      <View style={[styles.clabeInputBox, valid && styles.clabeInputBoxValid]}>
        <View style={[styles.clabeBankIconCircle, valid && styles.clabeBankIconCircleValid]}>
          <WalletIcon name="account-balance" size={18} color={valid ? '#00C853' : P.textSecondary} />
        </View>
        <TextInput
          testID="wallet-clabe-input"
          value={formatClabeWithSpaces(clabe)}
          onChangeText={onClabeChange}
          keyboardType="number-pad"
          maxLength={22}
          style={styles.clabeInputFormatted}
          placeholder="0000 0000 0000 0000 00"
          placeholderTextColor={P.textSecondary}
          editable={!loading}
        />
        {clabe.length > 0 && !loading ? (
          <Pressable
            onPress={() => onClabeChange('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('wallet.clearClabe', 'Borrar CLABE')}
            style={styles.clearInputButton}
          >
            <WalletIcon name="cancel" size={18} color={P.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {/* Dynamic helper feedback */}
      {clabe.length > 0 && clabe.length < 18 ? (
        <View style={styles.feedbackRow}>
          <WalletIcon name="info-outline" size={13} color={P.textSecondary} />
          <Text style={styles.feedbackText}>
            {t('wallet.clabeRemainingDigits', 'Faltan {{count}} dígitos para completar tu CLABE.', { count: 18 - clabe.length })}
          </Text>
        </View>
      ) : clabe.length === 18 && !valid ? (
        <View style={styles.feedbackRow}>
          <WalletIcon name="error-outline" size={13} color={P.error} />
          <Text style={[styles.feedbackText, { color: P.error }]}>
            {t('wallet.clabeChecksumError', 'El dígito de control no coincide. Revisa los 18 dígitos.')}
          </Text>
        </View>
      ) : valid ? (
        <View style={styles.feedbackRow}>
          <WalletIcon name="check-circle" size={13} color="#00C853" />
          <Text style={[styles.feedbackText, { color: '#00C853', fontWeight: '700' }]}>
            {t('wallet.clabeVerifiedOk', 'CLABE con estructura bancaria válida para transferencias SPEI.')}
          </Text>
        </View>
      ) : (
        <View style={styles.feedbackRow}>
          <WalletIcon name="lock" size={12} color={P.textSecondary} />
          <Text style={styles.feedbackText}>
            {t('wallet.clabeEncryptedNote', 'Tus datos están protegidos con cifrado bancario de 256 bits.')}
          </Text>
        </View>
      )}

      {/* Action button */}
      <Pressable
        testID="wallet-link-bank"
        accessibilityRole="button"
        accessibilityLabel={t('wallet.continueBankSetup', 'Vincular cuenta bancaria')}
        disabled={loading || !valid}
        onPress={onPress}
        style={({ pressed }) => [
          styles.connectAction,
          valid && styles.connectActionActive,
          pressed && styles.pressedCard,
          (loading || !valid) && styles.disabled,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={P.surface} />
        ) : (
          <View style={styles.actionButtonRow}>
            <WalletIcon
              name={valid ? 'verified-user' : 'lock'}
              size={18}
              color={valid ? '#00E676' : P.surface}
            />
            <Text style={styles.connectActionText}>
              {t('wallet.continueBankSetup', 'Vincular cuenta bancaria')}
            </Text>
          </View>
        )}
      </Pressable>
      {onCancel ? (
        <Pressable
          testID="wallet-cancel-change-bank"
          accessibilityRole="button"
          accessibilityLabel={t('common.cancel', 'Cancelar')}
          disabled={loading}
          onPress={onCancel}
          style={styles.cancelEditBankBtn}
        >
          <Text style={styles.cancelEditBankText}>{t('common.cancel', 'Cancelar')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

interface PaymentMethodsCardProps {
  stripeAccount: StripeConnectAccount | null;
  backupMethod: ReturnType<typeof useWalletData>['backupMethod'];
  showConnect: boolean;
  editingClabe: boolean;
  onEditClabe: () => void;
  onCancelEditClabe: () => void;
  connectLoading: boolean;
  onConnect: () => void;
  clabe: string;
  onClabeChange: (value: string) => void;
  onBackupMethod: () => void;
  narrow?: boolean;
}

const PaymentMethodsCard = React.memo(function PaymentMethodsCard({
  stripeAccount,
  backupMethod,
  showConnect,
  editingClabe,
  onEditClabe,
  onCancelEditClabe,
  connectLoading,
  onConnect,
  clabe,
  onClabeChange,
  onBackupMethod,
  narrow,
}: PaymentMethodsCardProps) {
  const { t } = useTranslation();
  const hasLinkedBank = Boolean(stripeAccount?.bankLast4);
  const backupActive = backupMethod?.status === 'ACTIVE';

  return (
    <View style={[styles.paymentMethodsCard, narrow && styles.cardNarrow]} testID="wallet-payment-methods">
      <Text style={styles.paymentMethodsSectionLabel}>
        {t('wallet.paymentMethodsTitle', 'MÉTODOS DE COBRO Y PAGO')}
      </Text>

      {/* 1. Depósitos bancarios (CLABE vinculada o campo de entrada) */}
      {hasLinkedBank && !editingClabe ? (
        <View style={styles.methodRow}>
          <View style={[styles.methodIconBox, { backgroundColor: 'rgba(0, 200, 83, 0.12)' }]}>
            <WalletIcon name="account-balance" size={20} color="#00C853" />
          </View>
          <View style={styles.methodDetails}>
            <Text style={styles.methodTitle}>{t('wallet.payoutMethod', 'Depósitos semanales')}</Text>
            <View style={styles.methodValueRow}>
              {stripeAccount?.bankName ? (
                <Text style={[styles.methodValue, styles.methodBankName]} numberOfLines={1} ellipsizeMode="tail">
                  {stripeAccount.bankName} ·{' '}
                </Text>
              ) : null}
              <Text style={[styles.methodValue, styles.methodDigits]}>
                •••• {stripeAccount?.bankLast4}
              </Text>
            </View>
            <Text style={styles.methodSubtext} numberOfLines={1}>
              {t('wallet.weeklyDepositSubtitle', 'Transferencias automáticas cada lunes')}
            </Text>
          </View>
          <Pressable
            testID="wallet-change-bank"
            accessibilityRole="button"
            accessibilityLabel={t('wallet.changeBank', 'Cambiar')}
            onPress={onEditClabe}
            style={({ pressed }) => [styles.methodActionBtn, pressed && styles.pressed]}
          >
            <Text style={styles.methodActionBtnText}>{t('wallet.changeBank', 'Cambiar')}</Text>
          </Pressable>
        </View>
      ) : showConnect ? (
        <ConnectBankCard
          onPress={onConnect}
          loading={connectLoading}
          clabe={clabe}
          onClabeChange={onClabeChange}
          onCancel={hasLinkedBank ? onCancelEditClabe : undefined}
          compact
        />
      ) : null}

      {/* Divisor sutil */}
      <View style={styles.methodDivider} />

      {/* 2. Tarjeta de respaldo para cobro de comisiones en efectivo */}
      <Pressable
        testID="wallet-backup-method"
        accessibilityRole={backupActive ? 'text' : 'button'}
        accessibilityLabel={backupActive
          ? t('wallet.backupActive', 'Backup card ending in {{last4}}', { last4: backupMethod?.last4 ?? '••••' })
          : t('wallet.setupBackup', 'Add backup card')}
        accessibilityState={{ busy: connectLoading, disabled: connectLoading || backupActive }}
        disabled={connectLoading || backupActive}
        onPress={onBackupMethod}
        style={({ pressed }) => [
          styles.methodRow,
          !backupActive && pressed && styles.pressed,
        ]}
      >
        <View style={[styles.methodIconBox, { backgroundColor: backupActive ? 'rgba(0, 200, 83, 0.12)' : P.surfaceVariant }]}>
          {connectLoading ? (
            <ActivityIndicator size="small" color={P.text} />
          ) : (
            <WalletIcon
              name={backupActive ? 'credit-card' : 'add-card'}
              size={20}
              color={backupActive ? '#00C853' : P.textSecondary}
            />
          )}
        </View>
        <View style={styles.methodDetails}>
          <Text style={styles.methodTitle}>{t('wallet.backupMethodTitle', 'Tarjeta de respaldo')}</Text>
          <View style={styles.methodValueRow}>
            {backupActive && backupMethod?.brand ? (
              <Text style={[styles.methodValue, styles.methodBankName]} numberOfLines={1}>
                {backupMethod.brand.toUpperCase()} ·{' '}
              </Text>
            ) : null}
            <Text style={[styles.methodValue, styles.methodDigits]}>
              {backupActive
                ? `•••• ${backupMethod?.last4}`
                : t('wallet.setupBackup', 'Agregar tarjeta de respaldo')}
            </Text>
          </View>
          <Text style={styles.methodSubtext}>
            {backupActive
              ? t('wallet.backupSubtextConfigured', 'Respaldo para viajes en efectivo')
              : t('wallet.backupSubtextPending', 'Requerida para recibir viajes en efectivo')}
          </Text>
        </View>
        {!backupActive ? (
          <View style={styles.methodSetupBtn}>
            <Text style={styles.methodSetupBtnText}>{t('wallet.setupAction', 'Configurar')}</Text>
          </View>
        ) : (
          <View style={styles.verifiedCheckPill}>
            <WalletIcon name="check" size={14} color="#00C853" />
          </View>
        )}
      </Pressable>
    </View>
  );
});

function InlineNotice({
  message,
  tone = 'error',
  onRetry,
}: {
  message: string;
  tone?: 'error' | 'warning';
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  const errorTone = tone === 'error';
  return (
    <View
      style={[styles.notice, errorTone ? styles.noticeError : styles.noticeWarning]}
      accessibilityRole="alert"
    >
      <WalletIcon
        name={errorTone ? 'error-outline' : 'info-outline'}
        size={18}
        color={errorTone ? P.error : P.warning}
      />
      <Text style={[styles.noticeText, errorTone ? styles.noticeErrorText : styles.noticeWarningText]}>{message}</Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('wallet.retry', 'Retry')}
          onPress={onRetry}
          hitSlop={8}
          style={({ pressed }) => [styles.noticeRetry, pressed && styles.pressed]}
        >
          <Text style={styles.noticeRetryText}>{t('wallet.retry', 'Retry')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const txPresentation = (transaction: WalletTransaction) => {
  switch (transaction.type) {
    case 'TRIP_EARNING': return { icon: 'directions-car', label: 'trip' };
    case 'PAYOUT': return { icon: 'account-balance', label: 'payout' };
    case 'BONUS': return { icon: 'redeem', label: 'bonus' };
    case 'FEE': return { icon: 'receipt-long', label: 'fee' };
    case 'ADJUSTMENT': return { icon: 'swap-horiz', label: 'adjustment' };
    default: return { icon: 'payments', label: 'movement' };
  }
};

const TransactionRow = React.memo(function TransactionRow({ item }: { item: WalletTransaction }) {
  const { t } = useTranslation();
  const presentation = txPresentation(item);
  const negative = item.amount < 0;
  const pending = item.status === 'PENDING' || item.status === 'PROCESSING';
  const method = item.paymentMethod === 'CARD'
    ? { icon: 'credit-card', label: t('wallet.card', 'Card') }
    : item.paymentMethod === 'CASH'
      ? { icon: 'payments', label: t('wallet.cash', 'Cash') }
      : { icon: 'schedule', label: t('wallet.processing', 'Processing') };
  const description = item.description
    ?.replace('Viaje', t('wallet.tripWord', 'Trip'))
    ?.replace('Ubicación actual', t('wallet.currentLoc', 'Current location'))
    ?.replace('Ubicacion actual', t('wallet.currentLoc', 'Current location'));

  return (
    <View
      style={styles.transactionRow}
      accessible
      accessibilityLabel={`${description}, ${formatDate(item.createdAt)}, ${formatMXN(item.amount)}`}
      testID={`wallet-transaction-${item.id}`}
    >
      <View style={styles.transactionIcon}>
        <WalletIcon name={presentation.icon} size={21} />
      </View>
      <View style={styles.transactionCopy}>
        <Text style={styles.transactionDescription} numberOfLines={2}>{description}</Text>
        <View style={styles.transactionMeta}>
          <Text style={styles.transactionDate}>{formatDate(item.createdAt)}</Text>
          {item.type === 'TRIP_EARNING' && item.paymentMethod ? (
            <View style={styles.methodBadge}>
              <WalletIcon name={method.icon} size={12} color={P.textSecondary} />
              <Text style={styles.methodText}>{method.label}</Text>
            </View>
          ) : null}
        </View>
        {pending ? <Text style={styles.pendingText}>{t('wallet.pending', 'Pending')}</Text> : null}
      </View>
      <View style={styles.transactionAmountColumn}>
        <Text style={[styles.transactionAmount, !negative && styles.transactionAmountPositive]} numberOfLines={1}>
          {negative ? formatMXN(item.amount) : `+${formatMXN(item.amount)}`}
        </Text>
        {item.fee > 0 ? <Text style={styles.transactionFee}>-{formatMXN(item.fee)} {t('wallet.fee', 'fee')}</Text> : null}
      </View>
    </View>
  );
});

interface StatItem {
  icon: string;
  value: string;
  label: string;
}

const LoadedSummary = React.memo(function LoadedSummary({
  items,
  loading,
  narrow,
}: {
  items: StatItem[];
  loading: boolean;
  narrow: boolean;
}) {
  const opacity = useSkeletonOpacity();
  return (
    <View style={[styles.statsRow, narrow && styles.statsRowNarrow]} testID="wallet-loaded-summary">
      {items.map(item => (
        <View key={item.label} style={[styles.statCard, narrow && styles.statCardNarrow]}>
          <WalletIcon name={item.icon} size={20} />
          {loading ? <SkeletonBlock opacity={opacity} style={styles.statValueSkeleton} /> : <Text style={styles.statValue}>{item.value}</Text>}
          <Text style={styles.statLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
});

function stripeStatusPresentation(account: StripeConnectAccount | null, t: any) {
  if (account?.bankLast4) {
    return {
      icon: 'verified-user',
      color: P.success,
      text: t('wallet.stripeActiveWithBank', 'Depósitos bancarios · Activos (••{{last4}} · {{bank}})', {
        last4: account.bankLast4,
        bank: account.bankName || t('wallet.bankFallback', 'Banco'),
      }),
    };
  }
  switch (account?.status) {
    case 'ACTIVE':
      return {
        icon: 'verified-user',
        color: P.success,
        text: t('wallet.stripeActive', 'Depósitos bancarios · Activos'),
      };
    case 'PENDING_VERIFICATION':
      return { icon: 'hourglass-top', color: P.warning, text: t('wallet.stripePendingVerification', 'Depósitos bancarios · Verificación pendiente') };
    case 'VERIFIED':
      return { icon: 'verified', color: P.warning, text: t('wallet.stripeVerified', 'Depósitos bancarios · En espera de aprobación') };
    case 'RESTRICTED':
      return { icon: 'error-outline', color: P.error, text: t('wallet.stripeRestricted', 'Depósitos bancarios · Restringidos') };
    case 'NOT_CONNECTED':
      return { icon: 'link-off', color: P.textSecondary, text: t('wallet.stripeNotConnected', 'Cuenta bancaria sin vincular') };
    default:
      return { icon: 'shield', color: P.textSecondary, text: t('wallet.stripeLoading', 'Depósitos bancarios · Cargando...') };
  }
}

interface WalletHeaderContentProps {
  activeTab: WalletTabType;
  dateFilter: WalletDateFilter;
  onTabChange: (tab: WalletTabType) => void;
  onFilterChange: (filter: WalletDateFilter) => void;
  walletBalance: ReturnType<typeof useWalletData>['walletBalance'];
  stripeAccount: StripeConnectAccount | null;
  balanceStatus: WalletLoadStatus;
  stripeStatus: WalletLoadStatus;
  balanceError: string | null;
  stripeError: string | null;
  onRetryBalance: () => void;
  onRetryStripe: () => void;
  showConnect: boolean;
  editingClabe: boolean;
  onEditClabe: () => void;
  onCancelEditClabe: () => void;
  connectLoading: boolean;
  onConnect: () => void;
  clabe: string;
  onClabeChange: (value: string) => void;
  backupMethod: ReturnType<typeof useWalletData>['backupMethod'];
  onBackupMethod: () => void;
  summaryItems: StatItem[];
  summaryLoading: boolean;
  lastUpdatedAt: number | null;
  historyError: string | null;
  hasTransactions: boolean;
  onRetryHistory: () => void;
  narrow: boolean;
}

const WalletHeaderContent = React.memo(function WalletHeaderContent(props: WalletHeaderContentProps) {
  const { t } = useTranslation();
  const skeletonOpacity = useSkeletonOpacity();
  const accountPresentation = stripeStatusPresentation(props.stripeAccount, t);
  const hasBalance = Boolean(props.walletBalance);

  return (
    <>
      <View style={[styles.balanceCard, props.narrow && styles.cardNarrow]} testID="wallet-balance-card">
        <View style={styles.balanceTopRow}>
          <View style={styles.balanceCopy}>
            <Text style={styles.balanceLabel}>{t('wallet.totalBalance', 'Total balance')}</Text>
            {props.balanceStatus === 'loading' && !hasBalance ? (
              <>
                <SkeletonBlock opacity={skeletonOpacity} style={styles.skeletonBalance} />
                <SkeletonBlock opacity={skeletonOpacity} style={styles.skeletonStatus} />
              </>
            ) : (
              <>
                <View style={styles.balanceAmountRow}>
                  <Text
                    style={[styles.balanceAmount, props.narrow && styles.balanceAmountNarrow]}
                    accessibilityLabel={hasBalance ? `${formatMXN(props.walletBalance?.balanceGeneralCents ?? 0)} MXN` : t('wallet.noData', 'No data')}
                  >
                    {hasBalance ? formatMXN(props.walletBalance?.balanceGeneralCents ?? 0) : t('wallet.noData', 'No data')}
                  </Text>
                  {hasBalance ? <Text style={styles.balanceCurrency}>MXN</Text> : null}
                </View>
                {props.stripeStatus === 'loading' && !props.stripeAccount ? (
                  <SkeletonBlock opacity={skeletonOpacity} style={styles.skeletonStatus} />
                ) : !props.stripeAccount?.bankLast4 && accountPresentation ? (
                  <View style={styles.stripeStatusRow}>
                    <WalletIcon name={accountPresentation.icon} size={15} color={accountPresentation.color} />
                    <Text style={[styles.stripeStatusText, { color: accountPresentation.color }]} numberOfLines={2}>
                      {accountPresentation.text}
                    </Text>
                  </View>
                ) : null}
                {props.lastUpdatedAt ? (
                  <Text style={styles.lastUpdatedText}>
                    {formatLastUpdated(props.lastUpdatedAt, t)}
                    {props.balanceStatus === 'refreshing' || props.stripeStatus === 'refreshing'
                      ? ` · ${t('wallet.updating', 'Updating...')}`
                      : ''}
                  </Text>
                ) : null}
              </>
            )}
          </View>
          <View style={styles.balanceIcon}>
            <WalletIcon name="account-balance-wallet" size={22} />
          </View>
        </View>

        {props.balanceError ? <InlineNotice message={props.balanceError} onRetry={props.onRetryBalance} /> : null}
        {props.stripeError ? <InlineNotice message={props.stripeError} onRetry={props.onRetryStripe} /> : null}
        {props.walletBalance?.cashPolicy?.cashTripsAllowed === false ? (
          <InlineNotice
            tone="warning"
            message={t('wallet.cashTripsBlocked', 'Cash trips are blocked at {{limit}} MXN debt. Card trips remain available.', {
              limit: formatMXN(props.walletBalance.cashPolicy.debtLimitCents),
            })}
          />
        ) : null}
      </View>

      <PaymentMethodsCard
        stripeAccount={props.stripeAccount}
        backupMethod={props.backupMethod}
        showConnect={props.showConnect}
        editingClabe={props.editingClabe}
        onEditClabe={props.onEditClabe}
        onCancelEditClabe={props.onCancelEditClabe}
        connectLoading={props.connectLoading}
        onConnect={props.onConnect}
        clabe={props.clabe}
        onClabeChange={props.onClabeChange}
        onBackupMethod={props.onBackupMethod}
        narrow={props.narrow}
      />

      <View style={[styles.navCard, props.narrow && styles.cardNarrow]}>
        <WalletTabs active={props.activeTab} onChange={props.onTabChange} />
        <DateFilters active={props.dateFilter} onChange={props.onFilterChange} />
      </View>

      <View style={styles.summaryHeading}>
        <View>
          <Text style={styles.sectionTitle}>{t('wallet.loadedSummary', 'LOADED SUMMARY')}</Text>
          <Text style={styles.sectionSupporting}>{t('wallet.loadedSummaryHint', 'Updates as you load more movements.')}</Text>
        </View>
        <WalletIcon name="info-outline" size={18} color={P.textSecondary} />
      </View>
      <LoadedSummary items={props.summaryItems} loading={props.summaryLoading} narrow={props.narrow} />

      <Text style={styles.historyTitle}>
        {props.activeTab === 'TRIPS' ? t('wallet.tripHistory', 'TRIP HISTORY') : t('wallet.payoutHistory', 'PAYOUT HISTORY')}
      </Text>
      {props.historyError && props.hasTransactions ? (
        <View style={styles.historyNoticeWrap}>
          <InlineNotice message={props.historyError} onRetry={props.onRetryHistory} />
        </View>
      ) : null}
    </>
  );
});

interface WalletModalConfig {
  icon: string;
  tone: 'success' | 'warning' | 'error';
  title: string;
  message: string;
  primaryLabel: string;
}

function WalletAlertModal({ config, onDismiss }: { config: WalletModalConfig | null; onDismiss: () => void }) {
  if (!config) return null;
  const success = config.tone === 'success';
  const warning = config.tone === 'warning';
  const iconColor = success ? P.success : warning ? P.warning : P.error;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.alertBackdrop}>
        <View style={styles.alertCard} accessibilityViewIsModal accessibilityRole="alert">
          <View style={[
            styles.alertIcon,
            success ? styles.alertIconSuccess : warning ? styles.alertIconWarning : styles.alertIconError,
          ]}>
            <WalletIcon name={config.icon} size={30} color={iconColor} />
          </View>
          <Text style={styles.alertTitle}>{config.title}</Text>
          <Text style={styles.alertMessage}>{config.message}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={config.primaryLabel}
            onPress={onDismiss}
            style={({ pressed }) => [styles.alertButton, pressed && styles.pressed]}
          >
            <Text style={styles.alertButtonText}>{config.primaryLabel}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function BackupCardConsentModal({
  visible,
  loading,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  loading: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    if (visible) setAccepted(false);
  }, [visible]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={loading ? undefined : onCancel}
    >
      <View style={styles.consentBackdrop} testID="wallet-backup-consent-overlay">
        <View
          style={styles.consentCard}
          accessibilityViewIsModal
          accessibilityRole="alert"
          accessibilityLabel={t('wallet.backupConsentTitle', 'Add a backup card')}
          testID="wallet-backup-consent"
        >
          <View style={styles.consentHandle} />
          <View style={styles.consentIcon}>
            <WalletIcon name="credit-card" size={27} color={P.warning} />
          </View>
          <Text style={styles.consentEyebrow}>
            {t('wallet.backupConsentEyebrow', 'SECURE CARD SETUP')}
          </Text>
          <Text style={styles.consentTitle}>
            {t('wallet.backupConsentTitle', 'Add a backup card')}
          </Text>
          <Text style={styles.consentIntro}>
            {t('wallet.backupConsentMessage', 'No charge is made while you set it up.')}
          </Text>

          <View style={styles.consentSecurityPanel}>
            <View style={styles.consentSecurityRow}>
              <View style={styles.consentSecurityIcon}>
                <WalletIcon name="lock" size={18} color={P.success} />
              </View>
              <View style={styles.consentSecurityCopy}>
                <Text style={styles.consentSecurityTitle}>
                  {t('wallet.backupConsentStripeTitle', 'Card details go directly to Stripe')}
                </Text>
                <Text style={styles.consentSecurityMessage}>
                  {t('wallet.backupConsentStripeMessage', 'GO DELUXE never receives or stores the full card number or security code.')}
                </Text>
              </View>
            </View>
            <View style={styles.consentDivider} />
            <View style={styles.consentSecurityRow}>
              <View style={styles.consentSecurityIcon}>
                <WalletIcon name="verified-user" size={18} color={P.success} />
              </View>
              <View style={styles.consentSecurityCopy}>
                <Text style={styles.consentSecurityTitle}>
                  {t('wallet.backupConsentReferenceTitle', 'We keep only a secure reference')}
                </Text>
                <Text style={styles.consentSecurityMessage}>
                  {t('wallet.backupConsentReferenceMessage', 'GO DELUXE keeps only a Stripe reference and masked card details such as the brand and last four digits.')}
                </Text>
              </View>
            </View>
          </View>

          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={t('wallet.backupConsentAuthorization', 'I authorize Stripe to register this payment method as a backup for GO DELUXE. No automatic charge is enabled in this version; any future use will require notice and authorization under the applicable terms.')}
            accessibilityState={{ checked: accepted }}
            onPress={() => setAccepted(value => !value)}
            style={({ pressed }) => [styles.consentTermsRow, pressed && styles.pressed]}
            testID="wallet-backup-consent-checkbox"
          >
            <View style={[styles.consentCheckbox, accepted && styles.consentCheckboxSelected]}>
              {accepted ? <WalletIcon name="check" size={16} color={P.surface} /> : null}
            </View>
            <Text style={styles.consentTermsText}>
              {t('wallet.backupConsentAuthorization', 'I authorize Stripe to register this payment method as a backup for GO DELUXE. No automatic charge is enabled in this version; any future use will require notice and authorization under the applicable terms.')}
            </Text>
          </Pressable>

          <View style={styles.consentActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.cancel', 'Cancel')}
              accessibilityState={{ disabled: loading }}
              disabled={loading}
              onPress={onCancel}
              style={({ pressed }) => [styles.consentCancelButton, pressed && styles.pressed, loading && styles.disabled]}
              testID="wallet-backup-consent-cancel"
            >
              <Text style={styles.consentCancelText}>{t('common.cancel', 'Cancel')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('wallet.backupConsentAccept', 'Continue securely')}
              accessibilityState={{ busy: loading, disabled: loading || !accepted }}
              disabled={loading || !accepted}
              onPress={onConfirm}
              style={({ pressed }) => [styles.consentConfirmButton, pressed && styles.pressed, (loading || !accepted) && styles.disabled]}
              testID="wallet-backup-consent-confirm"
            >
              {loading
                ? <ActivityIndicator color={P.surface} />
                : <WalletIcon name="lock" size={17} color={P.surface} />}
              <Text style={styles.consentConfirmText}>
                {t('wallet.backupConsentAccept', 'Continue securely')}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

type ListItem = { type: 'header'; key: string; label: string } | { type: 'transaction'; transaction: WalletTransaction };

interface Props {
  onClose: () => void;
  driverToken?: string;
}

export default function WalletScreen({ onClose, driverToken }: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const narrow = width < 360;
  const carId = useDriverStore(state => state.carId);
  const car = useDriverStore(state => state.car);
  const driverAccount = useDriverStore(state => state.driverAccount);
  const resolvedCarId = carId ?? car?.id ?? null;
  const driverName = driverAccount ? `${driverAccount.firstName} ${driverAccount.lastName}`.trim() : '';
  const [actionLoading, setActionLoading] = useState(false);
  const [backupConsentVisible, setBackupConsentVisible] = useState(false);
  const [backupSetupVisible, setBackupSetupVisible] = useState(false);
  const [alertConfig, setAlertConfig] = useState<WalletModalConfig | null>(null);
  const [clabe, setClabe] = useState('');
  const [editingClabe, setEditingClabe] = useState(false);

  const handlePayoutEvent = useCallback((payout: any) => {
    if (!['PAID', 'FAILED', 'CANCELED'].includes(payout.status)) return;
    const paid = payout.status === 'PAID';
    setAlertConfig({
      icon: paid ? 'check-circle' : 'error-outline',
      tone: paid ? 'success' : 'error',
      title: paid ? t('wallet.payoutSuccessTitle', 'Deposit successful') : t('wallet.payoutFailedTitle', 'Deposit failed'),
      message: paid
        ? t('wallet.payoutSuccessMessage', '{{amount}} MXN was deposited into your bank account.', { amount: formatMXN(payout.amountCents) })
        : t('wallet.payoutFailedMessage', '{{amount}} MXN could not be deposited. {{reason}}', {
          amount: formatMXN(payout.amountCents),
          reason: payout.failureReason || t('wallet.contactSupport', 'Contact support.'),
        }),
      primaryLabel: t('auth.understood', 'Got it'),
    });
  }, [t]);

  const wallet = useWalletData({ driverToken, resolvedCarId, onPayoutEvent: handlePayoutEvent });
  const {
    activeTab,
    dateFilter,
    transactions,
    loadHistory,
    refreshBalance,
    refreshStripe,
    startStripeOnboarding,
    confirmBackupMethodSetup,
    startBackupMethodSetupIntent,
    confirmBackupMethodSetupIntent,
    setActiveTab,
    setDateFilter,
    walletBalance,
    stripeAccount,
    backupMethod,
    balanceStatus,
    stripeStatus,
    balanceError,
    stripeError,
    historyError,
    lastUpdatedAt,
    attachBankAccount,
  } = wallet;

  const summaryItems = useMemo<StatItem[]>(() => {
    if (activeTab === 'TRIPS') {
      const settledTransactions = transactions.filter(transaction => transaction.status === 'COMPLETED');
      const earnings = settledTransactions.reduce((sum, transaction) => sum + transaction.net, 0);
      const fees = settledTransactions
        .filter(transaction => transaction.paymentMethod === 'CASH')
        .reduce((sum, transaction) => sum + transaction.fee, 0);
      return [
        { icon: 'trending-up', value: formatMXN(earnings), label: t('wallet.loadedEarnings', 'Loaded earnings') },
        { icon: 'directions-car', value: String(settledTransactions.length), label: t('wallet.loadedTrips', 'Settled trips') },
        { icon: 'receipt-long', value: formatMXN(fees), label: t('wallet.loadedFees', 'Loaded fees') },
      ];
    }

    const total = transactions.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const count = transactions.length;
    return [
      { icon: 'account-balance', value: formatMXN(total), label: t('wallet.loadedDeposited', 'Loaded deposits') },
      { icon: 'swap-horiz', value: String(count), label: t('wallet.loadedDepositCount', 'Deposits loaded') },
      { icon: 'calculate', value: formatMXN(count ? Math.round(total / count) : 0), label: t('wallet.loadedAverage', 'Loaded average') },
    ];
  }, [activeTab, t, transactions]);

  const listData = useMemo<ListItem[]>(() => {
    const groups = new Map<string, WalletTransaction[]>();
    transactions.forEach(transaction => {
      const date = new Date(transaction.createdAt);
      const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      const existing = groups.get(key) ?? [];
      groups.set(key, [...existing, transaction]);
    });

    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

    return Array.from(groups.entries()).flatMap(([key, groupTransactions]) => {
      const date = new Date(groupTransactions[0].createdAt);
      const label = key === dayKey(today)
        ? t('wallet.todayHeader', 'Today')
        : key === dayKey(yesterday)
          ? t('wallet.yesterday', 'Yesterday')
          : date.toLocaleDateString(getAppLocale(), { day: 'numeric', month: 'short' }).toUpperCase();
      return [
        { type: 'header' as const, key, label },
        ...groupTransactions.map(transaction => ({ type: 'transaction' as const, transaction })),
      ];
    });
  }, [t, transactions]);

  const retryHistory = useCallback(() => {
    loadHistory(activeTab, dateFilter, true);
  }, [activeTab, dateFilter, loadHistory]);

  const handleStripeOnboard = useCallback(async () => {
    if (!isValidClabe(clabe)) {
      setAlertConfig({
        icon: 'error-outline',
        tone: 'error',
        title: t('wallet.clabeInvalidTitle', 'CLABE inválida'),
        message: t('wallet.clabeInvalidMessage', 'Escribe una CLABE válida de 18 dígitos.'),
        primaryLabel: t('auth.understood', 'Entendido'),
      });
      return;
    }
    setActionLoading(true);
    try {
      const result = await attachBankAccount(normalizeClabe(clabe));
      await refreshStripe(true);
      await refreshBalance(true);
      setAlertConfig({
        icon: 'check-circle',
        tone: 'success',
        title: t('wallet.accountLinkedTitle', 'Cuenta bancaria vinculada'),
        message: t('wallet.accountLinkedSuccess', 'Tu cuenta bancaria (••{{last4}}) ha sido vinculada con éxito. Recibirás tus depósitos semanales directamente en esta cuenta.', {
          last4: result?.clabeLast4 || clabe.slice(-4),
        }),
        primaryLabel: t('wallet.done', 'Listo'),
      });
      setClabe('');
      setEditingClabe(false);
    } catch (error) {
      setAlertConfig({
        icon: 'error-outline',
        tone: 'error',
        title: t('wallet.linkErrorTitle', 'Error al vincular cuenta'),
        message: error instanceof Error ? error.message : t('wallet.paymentServerError', 'No se pudo conectar con el servidor de pagos.'),
        primaryLabel: t('auth.understood', 'Entendido'),
      });
    } finally {
      setActionLoading(false);
    }
  }, [attachBankAccount, clabe, refreshBalance, refreshStripe, t]);

  const handleBackupMethod = useCallback(() => {
    setBackupConsentVisible(true);
  }, []);

  const handleBackupConsentConfirm = useCallback(() => {
    setBackupConsentVisible(false);
    setBackupSetupVisible(true);
  }, []);

  const handleBackupSetupComplete = useCallback(() => {
    setBackupSetupVisible(false);
    setAlertConfig({
      icon: 'check-circle',
      tone: 'success',
      title: t('wallet.backupConfigured', 'Backup card configured'),
      message: t('wallet.backupSuccess', 'Stripe registered the payment method securely. GO DELUXE did not receive the full card number or security code. No charge was made.'),
      primaryLabel: t('wallet.done', 'Done'),
    });
  }, [t]);

  const handleBackupSetupCancel = useCallback(() => {
    setBackupSetupVisible(false);
  }, []);

  const handleBackupSetupError = useCallback((error: Error) => {
    setBackupSetupVisible(false);
    setAlertConfig({
      icon: 'error-outline',
      tone: 'error',
      title: t('wallet.backupErrorTitle', 'Backup card error'),
      message: error.message || t('wallet.paymentServerError', 'Could not connect to the payment server.'),
      primaryLabel: t('auth.understood', 'Got it'),
    });
  }, [t]);

  const handleOnboardingReturn = useCallback((url: string | null) => {
    if (url === 'godeluxe://wallet/refresh' || url === 'godeluxe://wallet/success') {
      void refreshStripe(true);
      void refreshBalance(true);
    }
  }, [refreshBalance, refreshStripe]);

  const handleBackupReturn = useCallback((url: string | null) => {
    if (!url?.startsWith('godeluxe://wallet/backup/success')) return false;
    let sessionId: string | null = null;
    try {
      const match = url.match(/[?&]session_id=([^&#]+)/);
      sessionId = match?.[1] ? decodeURIComponent(match[1]) : null;
    } catch { sessionId = null; }
    if (!sessionId) {
      setAlertConfig({ icon: 'error-outline', tone: 'error', title: t('wallet.backupErrorTitle', 'Backup card error'), message: t('wallet.backupSessionMissing', 'The backup card session could not be confirmed.'), primaryLabel: t('auth.understood', 'Got it') });
      return true;
    }
    // Legacy hosted Checkout callback kept for sessions started by an older
    // app build. New installs use native PaymentSheet and never reach here.
    confirmBackupMethodSetup(sessionId).then(() => {
        setAlertConfig({ icon: 'check-circle', tone: 'success', title: t('wallet.backupConfigured', 'Backup card configured'), message: t('wallet.backupSuccess', 'Stripe registered the payment method securely. GO DELUXE did not receive the full card number or security code. No charge was made.'), primaryLabel: t('wallet.done', 'Done') });
    }).catch(error => {
      setAlertConfig({ icon: 'error-outline', tone: 'error', title: t('wallet.backupErrorTitle', 'Backup card error'), message: error instanceof Error ? error.message : t('wallet.backupConfirmError', 'The backup card could not be confirmed.'), primaryLabel: t('auth.understood', 'Got it') });
    });
    return true;
  }, [confirmBackupMethodSetup, t]);

  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!handleBackupReturn(url)) handleOnboardingReturn(url);
    };
    const subscription = Linking.addEventListener('url', event => handleUrl(event.url));
    Linking.getInitialURL().then(handleUrl).catch(() => undefined);
    return () => subscription.remove();
  }, [handleBackupReturn, handleOnboardingReturn]);

  const hasLinkedBank = Boolean(stripeAccount?.bankLast4);
  const showConnect = Boolean(
    stripeStatus !== 'loading' &&
    (!hasLinkedBank || editingClabe) &&
    !stripeError,
  );
  const historyLoading = (wallet.historyStatus === 'idle' || wallet.historyStatus === 'loading') && wallet.transactions.length === 0;
  const summaryLoading = historyLoading || (!wallet.hydrated && wallet.transactions.length === 0);

  const header = useMemo(() => (
    <WalletHeaderContent
      activeTab={activeTab}
      dateFilter={dateFilter}
      onTabChange={setActiveTab}
      onFilterChange={setDateFilter}
      walletBalance={walletBalance}
      stripeAccount={stripeAccount}
      balanceStatus={balanceStatus}
      stripeStatus={stripeStatus}
      balanceError={balanceError}
      stripeError={stripeError}
      onRetryBalance={() => { refreshBalance(true); }}
      onRetryStripe={() => { refreshStripe(true); }}
      showConnect={showConnect}
      editingClabe={editingClabe}
      onEditClabe={() => setEditingClabe(true)}
      onCancelEditClabe={() => {
        setEditingClabe(false);
        setClabe('');
      }}
      connectLoading={actionLoading}
      onConnect={handleStripeOnboard}
      clabe={clabe}
      onClabeChange={value => setClabe(value.replace(/\D/g, '').slice(0, 18))}
      backupMethod={backupMethod}
      onBackupMethod={handleBackupMethod}
      summaryItems={summaryItems}
      summaryLoading={summaryLoading}
      lastUpdatedAt={lastUpdatedAt}
      historyError={historyError}
      hasTransactions={transactions.length > 0}
      onRetryHistory={retryHistory}
      narrow={narrow}
    />
  ), [
    actionLoading,
    backupMethod,
    clabe,
    editingClabe,
    handleBackupMethod,
    handleStripeOnboard,
    narrow,
    retryHistory,
    showConnect,
    summaryItems,
    summaryLoading,
    activeTab,
    balanceError,
    balanceStatus,
    dateFilter,
    historyError,
    lastUpdatedAt,
    refreshBalance,
    refreshStripe,
    setActiveTab,
    setDateFilter,
    stripeAccount,
    stripeError,
    stripeStatus,
    transactions.length,
    walletBalance,
  ]);

  const renderItem = useCallback(({ item }: { item: ListItem }) => {
    if (item.type === 'header') {
      return <Text style={styles.groupHeader}>{item.label}</Text>;
    }
    return <TransactionRow item={item.transaction} />;
  }, []);

  const empty = historyLoading ? (
    <WalletHistorySkeleton />
  ) : (
    <View style={styles.emptyCard} testID={wallet.historyError ? 'wallet-history-error' : 'wallet-history-empty'}>
      <WalletIcon
        name={wallet.historyError ? 'wifi-off' : wallet.activeTab === 'TRIPS' ? 'directions-car' : 'account-balance'}
        size={42}
        color={P.outline}
      />
      <Text style={styles.emptyTitle}>
        {wallet.historyError
          ? t('wallet.historyError', 'Could not load history')
          : wallet.activeTab === 'TRIPS'
            ? t('wallet.noTrips', 'No trips in this period')
            : t('wallet.noPayouts', 'No payouts in this period')}
      </Text>
      <Text style={styles.emptyDescription}>
        {wallet.historyError || (wallet.activeTab === 'TRIPS'
          ? t('wallet.changeFilter', 'Change the date filter or complete your first trip.')
          : t('wallet.payoutsHint', 'Your automatic payouts will appear here every week.'))}
      </Text>
      {wallet.historyError ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('wallet.retry', 'Retry')}
          onPress={retryHistory}
          style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
        >
          <WalletIcon name="refresh" size={18} color={P.surface} />
          <Text style={styles.retryButtonText}>{t('wallet.retry', 'Retry')}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  const footer = wallet.loadingMore ? (
    <WalletHistorySkeleton rows={2} testID="wallet-pagination-skeleton" />
  ) : wallet.hasMore ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={wallet.activeTab === 'TRIPS' ? t('wallet.loadMoreTrips', 'Load more trips') : t('wallet.loadMorePayouts', 'Load more deposits')}
      onPress={wallet.loadMoreHistory}
      style={({ pressed }) => [styles.loadMoreButton, pressed && styles.pressedCard]}
      testID="wallet-load-more"
    >
      <WalletIcon name="add-circle-outline" size={20} />
      <Text style={styles.loadMoreText}>
        {wallet.activeTab === 'TRIPS' ? t('wallet.loadMoreTrips', 'Load more trips') : t('wallet.loadMorePayouts', 'Load more deposits')}
      </Text>
    </Pressable>
  ) : null;

  return (
    <View style={styles.screen} testID="wallet-screen">
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('wallet.close', 'Close wallet')}
          onPress={onClose}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
          testID="wallet-close"
        >
          <WalletIcon name="close" size={25} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('wallet.title', 'My Wallet')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('wallet.refresh', 'Refresh wallet')}
          accessibilityState={{ busy: wallet.refreshing, disabled: wallet.refreshing }}
          disabled={wallet.refreshing}
          onPress={wallet.refreshCurrent}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
          testID="wallet-refresh"
        >
          {wallet.refreshing ? <ActivityIndicator color={P.text} /> : <WalletIcon name="refresh" size={23} />}
        </Pressable>
      </View>

      {!wallet.hydrated ? (
        <WalletInitialSkeleton />
      ) : (
        <FlatList
          data={listData}
          renderItem={renderItem}
          keyExtractor={item => item.type === 'header' ? `header-${item.key}` : `${item.transaction.type}-${item.transaction.id}`}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          ListFooterComponent={footer}
          refreshControl={(
            <RefreshControl
              refreshing={wallet.refreshing}
              onRefresh={wallet.refreshCurrent}
              tintColor={P.primary}
              colors={[P.primary]}
              progressBackgroundColor={P.surface}
            />
          )}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 32 }]}
          showsVerticalScrollIndicator={false}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          updateCellsBatchingPeriod={32}
          windowSize={5}
          removeClippedSubviews
        />
      )}



      <BackupCardSetup
        visible={backupSetupVisible}
        publishableKey={APP_CONFIG.REST_API.STRIPE_PUBLISHABLE_KEY}
        primaryButtonLabel={t('wallet.backupPaymentSheetButton', 'Save card securely')}
        createSetupIntent={startBackupMethodSetupIntent}
        confirmSetupIntent={confirmBackupMethodSetupIntent}
        onComplete={handleBackupSetupComplete}
        onCancel={handleBackupSetupCancel}
        onError={handleBackupSetupError}
      />

      <BackupCardConsentModal
        visible={backupConsentVisible}
        loading={actionLoading}
        onCancel={() => setBackupConsentVisible(false)}
        onConfirm={handleBackupConsentConfirm}
      />

      <WalletAlertModal config={alertConfig} onDismiss={() => setAlertConfig(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.background },
  flex: { flex: 1 },
  header: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 4,
    backgroundColor: P.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: P.outlineVariant,
  },
  headerButton: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: P.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  pressed: { opacity: 0.62 },
  pressedCard: { opacity: 0.78, transform: [{ scale: 0.995 }] },
  disabled: { opacity: 0.66 },
  listContent: { flexGrow: 1 },
  initialSkeleton: { flex: 1, paddingBottom: 32 },
  skeletonBlock: { backgroundColor: P.skeleton, overflow: 'hidden' },
  skeletonLabel: { width: 92, height: 13, borderRadius: 7, marginBottom: 12 },
  skeletonBalance: { width: 174, height: 42, borderRadius: 12, marginBottom: 10 },
  skeletonStatus: { width: '76%', height: 14, borderRadius: 7, marginTop: 4 },
  skeletonPayoutInfo: { width: '100%', height: 66, borderRadius: 14, marginTop: 20 },
  connectCardSkeleton: {
    marginHorizontal: 20, marginBottom: 16, padding: 16, borderRadius: 20,
    borderWidth: 1, borderColor: P.outlineVariant, backgroundColor: P.surface,
    flexDirection: 'row', alignItems: 'center', gap: 14,
  },
  skeletonConnectIcon: { width: 48, height: 48, borderRadius: 14 },
  skeletonConnectTitle: { width: '62%', height: 15, borderRadius: 8, marginBottom: 8 },
  skeletonConnectBody: { width: '88%', height: 12, borderRadius: 6 },
  skeletonTabs: { width: '100%', height: 46, borderRadius: 12 },
  skeletonFilterRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  skeletonFilter: { flex: 1, height: 44, borderRadius: 12 },
  skeletonStatCard: { flex: 1, height: 104, borderRadius: 16 },
  balanceCard: {
    marginHorizontal: 20, marginTop: 16, marginBottom: 14, padding: 18,
    backgroundColor: P.surface, borderRadius: 20, borderWidth: 1, borderColor: P.outlineVariant,
  },
  cardNarrow: { marginHorizontal: 12, paddingHorizontal: 14 },
  balanceTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  balanceCopy: { flex: 1, minWidth: 0 },
  balanceLabel: { color: P.textSecondary, fontSize: 12, fontWeight: '700', marginBottom: 7 },
  balanceAmountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 7, flexWrap: 'wrap' },
  balanceAmount: { color: P.text, fontSize: 38, fontWeight: '800', letterSpacing: -1.2 },
  balanceAmountNarrow: { fontSize: 33 },
  balanceCurrency: { color: P.textSecondary, fontSize: 13, fontWeight: '700' },
  balanceIcon: {
    width: 44, height: 44, borderRadius: 14, backgroundColor: P.surfaceVariant,
    borderWidth: 1, borderColor: P.outlineVariant, alignItems: 'center', justifyContent: 'center',
  },
  stripeStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  stripeStatusText: { flex: 1, fontSize: 11, lineHeight: 16, fontWeight: '700' },
  lastUpdatedText: { color: P.textSecondary, fontSize: 10, fontWeight: '600', marginTop: 4 },
  payoutInfo: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16,
    paddingHorizontal: 12, paddingVertical: 12, borderRadius: 14,
    backgroundColor: P.surfaceVariant, borderWidth: 1, borderColor: P.outlineVariant,
  },
  payoutInfoTitle: { color: P.text, fontSize: 13, fontWeight: '700' },
  payoutInfoDescription: { color: P.textSecondary, fontSize: 11, lineHeight: 16, marginTop: 2 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, marginTop: 12 },
  noticeError: { backgroundColor: P.errorContainer },
  noticeWarning: { backgroundColor: P.warningContainer },
  noticeText: { flex: 1, fontSize: 11, lineHeight: 16, fontWeight: '600' },
  noticeErrorText: { color: P.error },
  noticeWarningText: { color: P.warning },
  noticeRetry: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 },
  noticeRetryText: { color: P.primary, fontSize: 11, fontWeight: '800' },
  connectBankCardWrapper: {
    marginHorizontal: 20,
    marginBottom: 18,
    padding: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: P.outlineVariant,
    backgroundColor: P.surface,
    gap: 14,
  },
  clabeFieldHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  clabeFieldLabel: {
    color: P.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  counterText: {
    color: P.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  validBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(0, 200, 83, 0.12)',
  },
  validBadgeText: {
    color: '#00C853',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  clabeInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: P.outlineVariant,
    backgroundColor: P.surfaceVariant,
    paddingHorizontal: 12,
    gap: 10,
  },
  clabeInputBoxValid: {
    borderColor: '#00C853',
    backgroundColor: 'rgba(0, 200, 83, 0.04)',
  },
  clabeBankIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(0, 0, 0, 0.05)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clabeBankIconCircleValid: {
    backgroundColor: 'rgba(0, 200, 83, 0.12)',
  },
  clabeInputFormatted: {
    flex: 1,
    color: P.text,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 1.5,
    fontVariant: ['tabular-nums'],
    paddingVertical: 10,
  },
  clearInputButton: {
    padding: 6,
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  feedbackText: {
    color: P.textSecondary,
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 15,
  },
  actionButtonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  connectActionActive: {
    backgroundColor: '#111215',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 5,
    elevation: 3,
  },
  trustBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 4,
  },
  trustBadgeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  trustBadgeDivider: {
    width: 1,
    height: 12,
    backgroundColor: P.outlineVariant,
  },
  trustBadgeText: {
    color: P.textSecondary,
    fontSize: 10,
    fontWeight: '600',
  },
  paymentMethodsCard: {
    marginHorizontal: 20,
    marginBottom: 16,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: P.outlineVariant,
    backgroundColor: P.surface,
  },
  paymentMethodsSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: P.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  methodIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodDetails: {
    flex: 1,
    minWidth: 0,
  },
  methodTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: P.textSecondary,
  },
  methodValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: P.text,
    marginTop: 1,
  },
  methodValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  methodBankName: {
    flexShrink: 1,
    marginTop: 0,
  },
  methodDigits: {
    flexShrink: 0,
    marginTop: 0,
  },
  methodSubtext: {
    fontSize: 11,
    color: P.textSecondary,
    marginTop: 2,
  },
  methodActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: P.surfaceVariant,
    borderWidth: 1,
    borderColor: P.outlineVariant,
  },
  methodActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: P.text,
  },
  methodSetupBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: P.primary,
  },
  methodSetupBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: P.surface,
  },
  verifiedCheckPill: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0, 200, 83, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodDivider: {
    height: 1,
    backgroundColor: P.outlineVariant,
    marginVertical: 12,
  },
  connectCardColCompact: {
    marginHorizontal: 0,
    marginBottom: 0,
    padding: 0,
    borderRadius: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
  },
  connectCard: {
    marginHorizontal: 20, marginBottom: 16, minHeight: 84, padding: 16, borderRadius: 20,
    borderWidth: 1, borderColor: P.outlineVariant, backgroundColor: P.surface,
    flexDirection: 'row', alignItems: 'center', gap: 14,
  },
  connectCardCol: {
    marginHorizontal: 20, marginBottom: 16, padding: 16, borderRadius: 20,
    borderWidth: 1, borderColor: P.outlineVariant, backgroundColor: P.surface,
    gap: 12,
  },
  connectCardHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
  },
  connectIconSmall: {
    width: 44, height: 44, borderRadius: 14, backgroundColor: P.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  changeBankBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: P.surfaceVariant,
    borderWidth: 1,
    borderColor: P.outlineVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeBankBtnText: {
    color: P.text,
    fontSize: 12,
    fontWeight: '700',
  },
  cancelEditBankBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  cancelEditBankText: {
    color: P.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  backupCard: {
    marginHorizontal: 20, marginBottom: 16, minHeight: 84, padding: 16, borderRadius: 20,
    borderWidth: 1, borderColor: P.outlineVariant, backgroundColor: P.surface,
    flexDirection: 'row', alignItems: 'center', gap: 14,
  },
  backupIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: P.primary, alignItems: 'center', justifyContent: 'center' },
  backupIconActive: { backgroundColor: P.success },
  connectIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: P.primary, alignItems: 'center', justifyContent: 'center' },
  connectCopy: { flex: 1, minWidth: 0 },
  connectTitle: { color: P.text, fontSize: 14, fontWeight: '800', marginBottom: 3 },
  connectDescription: { color: P.textSecondary, fontSize: 12, lineHeight: 17, fontWeight: '500' },
  clabeInput: { marginTop: 12, minHeight: 46, borderWidth: 1, borderColor: P.outlineVariant, borderRadius: 12, paddingHorizontal: 12, color: P.text, fontSize: 15, letterSpacing: 1 },
  connectAction: { marginTop: 10, minHeight: 44, borderRadius: 12, backgroundColor: P.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  connectActionText: { color: P.surface, fontSize: 14, fontWeight: '800' },
  navCard: {
    marginHorizontal: 20, marginBottom: 20, padding: 10, borderRadius: 18,
    borderWidth: 1, borderColor: P.outlineVariant, backgroundColor: P.surface,
  },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: 13, backgroundColor: P.surfaceVariant },
  tab: { flex: 1, minHeight: 44, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  tabSelected: { backgroundColor: P.surface, borderWidth: 1, borderColor: P.outlineVariant },
  tabText: { color: P.textSecondary, fontSize: 13, fontWeight: '700' },
  tabTextSelected: { color: P.text },
  filterRow: { flexDirection: 'row', gap: 7, marginTop: 10 },
  filter: {
    flex: 1, minHeight: 44, paddingHorizontal: 5, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', backgroundColor: P.background,
    borderWidth: 1, borderColor: P.outlineVariant,
  },
  filterSelected: { backgroundColor: P.primary, borderColor: P.primary },
  filterText: { color: P.textSecondary, fontSize: 11, fontWeight: '700' },
  filterTextSelected: { color: P.surface },
  summaryHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 10 },
  sectionTitle: { color: P.textSecondary, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  sectionSupporting: { color: P.textSecondary, fontSize: 10, marginTop: 3 },
  statsRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 24 },
  statsRowNarrow: { paddingHorizontal: 12, gap: 7 },
  statCard: { flex: 1, minHeight: 108, padding: 13, borderRadius: 16, backgroundColor: P.surface, borderWidth: 1, borderColor: P.outlineVariant, gap: 7 },
  statCardNarrow: { paddingHorizontal: 10 },
  statValue: { color: P.text, fontSize: 15, fontWeight: '800' },
  statValueSkeleton: { width: '72%', height: 18, borderRadius: 9 },
  statLabel: { color: P.textSecondary, fontSize: 10, lineHeight: 14, fontWeight: '700' },
  historyTitle: { color: P.textSecondary, fontSize: 11, fontWeight: '800', letterSpacing: 1.3, paddingHorizontal: 20, marginBottom: 10 },
  historyNoticeWrap: { marginHorizontal: 20, marginBottom: 8 },
  groupHeader: { color: P.textSecondary, fontSize: 11, fontWeight: '800', letterSpacing: 1.1, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  transactionRow: {
    flexDirection: 'row', alignItems: 'center', minHeight: 82, marginHorizontal: 20, marginBottom: 10,
    paddingHorizontal: 14, paddingVertical: 13, borderRadius: 16, backgroundColor: P.surface,
    borderWidth: 1, borderColor: P.outlineVariant,
  },
  transactionIcon: { width: 42, height: 42, borderRadius: 13, marginRight: 12, backgroundColor: P.surfaceVariant, alignItems: 'center', justifyContent: 'center' },
  transactionCopy: { flex: 1, minWidth: 0, marginRight: 8 },
  transactionDescription: { color: P.text, fontSize: 13, lineHeight: 17, fontWeight: '700' },
  transactionMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  transactionDate: { color: P.textSecondary, fontSize: 10 },
  methodBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 6, backgroundColor: P.surfaceVariant },
  methodText: { color: P.textSecondary, fontSize: 10, fontWeight: '700' },
  pendingText: { alignSelf: 'flex-start', color: P.warning, fontSize: 9, fontWeight: '800', marginTop: 5, textTransform: 'uppercase' },
  transactionAmountColumn: { width: 94, flexShrink: 0, alignItems: 'flex-end' },
  transactionAmount: { color: P.text, fontSize: 14, fontWeight: '800' },
  transactionAmountPositive: { color: P.success },
  transactionFee: { color: P.textSecondary, fontSize: 9, marginTop: 4, textAlign: 'right' },
  historySkeletonWrap: { paddingTop: 4, paddingBottom: 8 },
  historySkeletonHeader: { width: 92, height: 13, borderRadius: 7, marginHorizontal: 20, marginBottom: 10 },
  historySkeletonRow: {
    flexDirection: 'row', alignItems: 'center', minHeight: 82, marginHorizontal: 20, marginBottom: 10,
    paddingHorizontal: 14, paddingVertical: 13, borderRadius: 16, backgroundColor: P.surface,
    borderWidth: 1, borderColor: P.outlineVariant,
  },
  historySkeletonIcon: { width: 42, height: 42, borderRadius: 13, marginRight: 12 },
  historySkeletonBody: { flex: 1, marginRight: 12 },
  historySkeletonPrimary: { width: '84%', height: 13, borderRadius: 7, marginBottom: 9 },
  historySkeletonSecondary: { width: '58%', height: 10, borderRadius: 5 },
  historySkeletonAmount: { width: 70, height: 16, borderRadius: 8 },
  emptyCard: {
    alignItems: 'center', marginHorizontal: 20, paddingHorizontal: 28, paddingVertical: 42,
    borderRadius: 20, backgroundColor: P.surface, borderWidth: 1, borderColor: P.outlineVariant,
  },
  emptyTitle: { color: P.text, fontSize: 15, fontWeight: '700', textAlign: 'center', marginTop: 12 },
  emptyDescription: { color: P.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 6 },
  retryButton: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44, paddingHorizontal: 18, borderRadius: 12, backgroundColor: P.primary, marginTop: 16 },
  retryButtonText: { color: P.surface, fontSize: 13, fontWeight: '800' },
  loadMoreButton: {
    minHeight: 48, marginHorizontal: 20, marginTop: 6, marginBottom: 16, borderRadius: 14,
    borderWidth: 1, borderColor: P.outline, backgroundColor: P.surface,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  loadMoreText: { color: P.text, fontSize: 13, fontWeight: '800' },
  alertBackdrop: { flex: 1, backgroundColor: 'rgba(28,27,31,0.56)', justifyContent: 'flex-end', padding: 16, paddingBottom: 32 },
  alertCard: { alignItems: 'center', padding: 26, borderRadius: 24, backgroundColor: P.surface },
  alertIcon: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', marginBottom: 15 },
  alertIconSuccess: { backgroundColor: P.successContainer },
  alertIconWarning: { backgroundColor: P.warningContainer },
  alertIconError: { backgroundColor: P.errorContainer },
  alertTitle: { color: P.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  alertMessage: { color: P.textSecondary, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8, marginBottom: 22 },
  alertButton: { width: '100%', minHeight: 48, borderRadius: 14, backgroundColor: P.primary, alignItems: 'center', justifyContent: 'center' },
  alertButtonText: { color: P.surface, fontSize: 14, fontWeight: '800' },
  consentBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: 14,
    paddingBottom: 18,
    backgroundColor: 'rgba(28,27,31,0.62)',
  },
  consentCard: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 20,
    borderRadius: 28,
    backgroundColor: P.surface,
    borderWidth: 1,
    borderColor: P.outlineVariant,
  },
  consentHandle: { width: 38, height: 4, borderRadius: 2, alignSelf: 'center', backgroundColor: P.outline, marginBottom: 14 },
  consentIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    backgroundColor: P.warningContainer,
    marginBottom: 10,
  },
  consentEyebrow: { color: P.warning, fontSize: 10, lineHeight: 14, fontWeight: '900', letterSpacing: 1.2, textAlign: 'center' },
  consentTitle: { color: P.text, fontSize: 21, lineHeight: 27, fontWeight: '800', textAlign: 'center', marginTop: 3 },
  consentIntro: { color: P.textSecondary, fontSize: 13, lineHeight: 19, fontWeight: '500', textAlign: 'center', marginTop: 5 },
  consentSecurityPanel: {
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 18,
    backgroundColor: P.successContainer,
    borderWidth: 1,
    borderColor: '#D5E8D5',
  },
  consentSecurityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingVertical: 11 },
  consentSecurityIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: P.surface },
  consentSecurityCopy: { flex: 1, minWidth: 0 },
  consentSecurityTitle: { color: P.text, fontSize: 12, lineHeight: 17, fontWeight: '800' },
  consentSecurityMessage: { color: P.textSecondary, fontSize: 11, lineHeight: 16, fontWeight: '500', marginTop: 2 },
  consentDivider: { height: StyleSheet.hairlineWidth, backgroundColor: '#C9DFC9', marginLeft: 41 },
  consentTermsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginTop: 14, paddingHorizontal: 4 },
  consentCheckbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: P.outline, alignItems: 'center', justifyContent: 'center', marginTop: 1, backgroundColor: P.surface },
  consentCheckboxSelected: { borderColor: P.primary, backgroundColor: P.primary },
  consentTermsText: { flex: 1, color: P.textSecondary, fontSize: 10.5, lineHeight: 15, fontWeight: '500' },
  consentActions: { flexDirection: 'row', gap: 10, marginTop: 17 },
  consentCancelButton: {
    minHeight: 50,
    minWidth: 104,
    paddingHorizontal: 16,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.surface,
    borderWidth: 1,
    borderColor: P.outline,
  },
  consentCancelText: { color: P.text, fontSize: 13, fontWeight: '800' },
  consentConfirmButton: {
    flex: 1,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: P.primary,
  },
  consentConfirmText: { color: P.surface, fontSize: 13, fontWeight: '800', textAlign: 'center' },
  webViewShell: { flex: 1, backgroundColor: P.background },
  webViewHeader: { minHeight: 56, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: P.outlineVariant, backgroundColor: P.background, paddingHorizontal: 12 },
  webViewTitle: { flex: 1, color: P.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  webViewLoader: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: P.background },
  webViewLoadingText: { color: P.textSecondary, fontSize: 13, fontWeight: '600' },
});
