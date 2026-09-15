import { AppAlert as Alert } from '../store/useAppDialogStore';
import React, { memo, useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { DriverRouteId } from '../hooks/useDriverNavigationState';
import { useDrawerStats } from '../hooks/useDrawerStats';
import { useDriverStore } from '../store/useDriverStore';
import { DriverAccount } from '../types';
import { normalizeServiceType } from '../constants/driverConstants';
import { S3Image } from './S3Image';
import styles, { DRAWER_WIDTH } from './DrawerMenu/styles';

interface MenuItem {
  id: DriverRouteId;
  iconName: string;
  label: string;
  guarded?: boolean;
}

interface Props {
  isOpen: boolean;
  activeRouteId: DriverRouteId;
  driverAccount: DriverAccount;
  email?: string;
  hasActiveOrder?: boolean;
  onClose: () => void;
  onNavigate: (route: DriverRouteId) => void;
  onSignOut: () => void;
}

const RATING_STARS = [1, 2, 3, 4, 5] as const;

const getInitials = (account: DriverAccount) => {
  const first = account.firstName?.[0]?.toUpperCase() ?? '';
  const last = account.lastName?.[0]?.toUpperCase() ?? '';
  return `${first}${last}` || 'D';
};

const cleanDriverName = (account: DriverAccount): string => {
  const clean = (value?: string) => (value ?? '').replace(/\s+/g, ' ').trim();
  const firstName = clean(account.firstName);
  const lastName = clean(account.lastName);
  if (!lastName || firstName.toLowerCase() === lastName.toLowerCase()) return firstName;
  return `${firstName} ${lastName}`.trim();
};

const getTierBadgeConfig = (tier?: string) => {
  switch (normalizeServiceType(tier)) {
    case 'Go Deluxe':
      return { label: 'GO DELUXE', bg: '#000000', text: '#D4AF37', border: '#D4AF37', icon: 'star' };
    case 'Go Select':
      return { label: 'GO SELECT', bg: '#0284C7', text: '#FFFFFF', border: '#7DF9FF', icon: 'sparkles' };
    case 'Go Crew':
      return { label: 'GO CREW', bg: '#4F46E5', text: '#FFFFFF', border: '#C7D2FE', icon: 'car-sport' };
    case 'Go Taxi':
      return { label: 'GO TAXI', bg: '#D97706', text: '#FFFFFF', border: '#FEF3C7', icon: 'bicycle' };
    case 'Go Green':
      return { label: 'GO GREEN', bg: '#059669', text: '#FFFFFF', border: '#A7F3D0', icon: 'leaf' };
    default:
      return { label: 'SERVICIO', bg: '#D4AF37', text: '#000000', border: '#FFFFFF', icon: 'mail' };
  }
};

const resolveStarIcon = (rating: string | undefined, star: number): string => {
  const value = Number(rating);
  if (!Number.isFinite(value)) return 'star-outline';
  if (value >= star) return 'star';
  if (value >= star - 0.5) return 'star-half';
  return 'star-outline';
};

function DrawerMenuComponent({
  isOpen,
  activeRouteId,
  driverAccount,
  email = '',
  hasActiveOrder = false,
  onClose,
  onNavigate,
  onSignOut,
}: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const carId = useDriverStore((s) => s.carId ?? s.car?.id ?? null);
  const translateX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const { stats, hasError } = useDrawerStats(isOpen, driverAccount.userId, carId);
  const tierConfig = getTierBadgeConfig(driverAccount.vehicleTier);

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.spring(translateX, {
        toValue: isOpen ? 0 : -DRAWER_WIDTH,
        damping: 22,
        stiffness: 180,
        useNativeDriver: Platform.OS !== 'android',
      }),
      Animated.timing(overlayOpacity, {
        toValue: isOpen ? 1 : 0,
        duration: 220,
        useNativeDriver: Platform.OS !== 'android',
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [isOpen, overlayOpacity, translateX]);

  const menuItems: MenuItem[] = [
    { id: 'home', iconName: 'home-outline', label: t('drawer.home', 'Home') },
    { id: 'wallet', iconName: 'wallet-outline', label: t('drawer.wallet', 'My Wallet'), guarded: true },
    { id: 'analytics', iconName: 'stats-chart-outline', label: t('drawer.performance', 'My Performance'), guarded: true },
    { id: 'inbox', iconName: 'mail-outline', label: t('drawer.inbox', 'Inbox'), guarded: true },
    { id: 'account', iconName: 'person-outline', label: t('drawer.profile', 'My Profile'), guarded: true },
    { id: 'guide', iconName: 'compass-outline', label: t('drawer.guide', 'App Guide'), guarded: true },
    { id: 'support', iconName: 'headset-outline', label: t('drawer.support', 'Support') },
  ];

  const handleNavigate = (item: MenuItem) => {
    if (item.guarded && hasActiveOrder) {
      Alert.alert(t('drawer.activeTripTitle', 'Active trip'), t('drawer.activeTripMessage', 'You cannot leave the home screen while you are on a trip.'));
      return;
    }
    onNavigate(item.id);
  };

  return (
    <>
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View
          pointerEvents={isOpen ? 'auto' : 'none'}
          style={[
            styles.overlay,
            { opacity: overlayOpacity },
            !isOpen && { pointerEvents: 'none' } as object,
          ]}
        />
      </TouchableWithoutFeedback>

      <Animated.View style={[styles.drawer, { transform: [{ translateX }] }]}>
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.header, { paddingTop: insets.top + 20 }]}>
            <View style={styles.avatarRow}>
              <View style={styles.avatar}>
                {driverAccount.documents?.profilePhotoUri ? (
                  <S3Image
                    path={driverAccount.documents.profilePhotoUri}
                    style={styles.avatarImage}
                    resizeMode="cover"
                    fallbackInitials={getInitials(driverAccount)}
                  />
                ) : (
                  <Text style={styles.avatarLetter}>{getInitials(driverAccount)}</Text>
                )}
              </View>
              <View style={[styles.tierBadge, { backgroundColor: tierConfig.bg, borderColor: tierConfig.border }]}>
                <Icon name={tierConfig.icon} size={12} color={tierConfig.text} style={styles.tierIcon} />
                <Text style={[styles.tierText, { color: tierConfig.text }]}>{tierConfig.label}</Text>
              </View>
            </View>

            <Text style={styles.username} numberOfLines={2}>{cleanDriverName(driverAccount)}</Text>
            <Text style={styles.email} numberOfLines={1}>{email}</Text>

            <View style={styles.experienceCard}>
              <View style={styles.experienceHeaderRow}>
                <Text style={styles.experienceEyebrow}>{t('drawer.experience', 'YOUR EXPERIENCE')}</Text>
                {!stats && !hasError ? (
                  <ActivityIndicator size="small" color="#1C1C1E" />
                ) : (
                  <Text style={styles.experienceRatingValue}>{hasError ? '--' : stats?.rating ?? '--'}</Text>
                )}
              </View>
              <View style={styles.ratingStarsRow}>
                {RATING_STARS.map((star) => (
                  <Icon
                    key={star}
                    name={resolveStarIcon(stats?.rating, star)}
                    size={16}
                    color={hasError || !stats || stats.rating === '--' ? '#C7C7CC' : '#A15C00'}
                    style={styles.ratingStarIcon}
                  />
                ))}
              </View>
              <Text style={[styles.experienceSubtitle, hasError && styles.errorText]}>
                {hasError ? t('drawer.noData', 'No data available') : t('drawer.basedOnTrips', 'Based on {{count}} rated trips', { count: Number(stats?.ratedTrips ?? 0) })}
              </Text>
              <View style={styles.experienceStatsRow}>
                <View style={styles.experienceStatChip}>
                  <Text style={styles.experienceStatValue}>{hasError ? '--' : stats?.completed ?? '--'}</Text>
                  <Text style={styles.experienceStatLabel}>{t('drawer.completed', 'completed')}</Text>
                </View>
              </View>
            </View>
          </View>

          <View style={styles.menuList}>
            {menuItems.map((item, index) => {
              const isActive = item.id === activeRouteId;
              return (
                <View key={item.id}>
                  <TouchableOpacity
                    style={[styles.menuItem, isActive && styles.menuItemActive]}
                    onPress={() => handleNavigate(item)}
                    activeOpacity={0.7}
                    accessibilityRole="menuitem"
                  >
                    {isActive && <View style={styles.activeBar} />}
                    <View style={[styles.menuItemIcon, isActive && styles.menuItemIconActive]}>
                      <Icon name={item.iconName} size={22} color={isActive ? '#1C1C1E' : '#333333'} />
                    </View>
                    <Text style={[styles.menuItemLabel, isActive && styles.menuItemLabelActive]}>{item.label}</Text>
                  </TouchableOpacity>
                  {index < menuItems.length - 1 && <View style={styles.separator} />}
                </View>
              );
            })}
          </View>

          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.logoutButton}
              onPress={() => {
                if (hasActiveOrder) {
                  Alert.alert(t('drawer.activeTripTitle', 'Active trip'), t('drawer.activeTripLogoutMessage', 'You cannot sign out while you are on a trip.'));
                  return;
                }
                onSignOut();
              }}
              activeOpacity={0.7}
            >
              <View style={styles.logoutIcon}>
                <Icon name="log-out-outline" size={22} color="#FF3B30" />
              </View>
              <Text style={styles.logoutLabel}>{t('drawer.logout', 'Sign out')}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </Animated.View>
    </>
  );
}

export const DrawerMenu = memo(DrawerMenuComponent);
export default DrawerMenu;
