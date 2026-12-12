import React, { useEffect, useRef, useCallback, memo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Animated,
  TouchableWithoutFeedback,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import IonIcons from 'react-native-vector-icons/Ionicons';
import { authSignOut } from '../../services/authService';
import { useAuthStore } from '../../store/useAuthStore';
import type { AuthUser } from '../../store/useAuthStore';
import { useTripInsightsContext } from '../../providers/TripInsightsProvider';
import SignOutConfirmModal from '../SignOutConfirmModal';
import styles, { SIDEBAR_WIDTH } from './styles';

interface MenuItem {
  id: string;
  iconName: string;
  label: string;
  onPress: () => void;
}

interface QuickActionItem {
  id: 'security' | 'support' | 'settings';
  iconName: string;
  label: string;
  onPress: () => void;
}

type SidebarDestination =
  | 'home'
  | 'trips'
  | 'payments'
  | 'profile'
  | 'settings'
  | 'security';

const RATING_STARS = [1, 2, 3, 4, 5] as const;

const resolveStarIcon = (rating: number | null, star: number): string => {
  if (rating === null) return 'star-outline';
  if (rating >= star) return 'star';
  if (rating >= star - 0.5) return 'star-half';
  return 'star-outline';
};

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (destination: SidebarDestination) => void;
  user: AuthUser | null;
}

const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose, onNavigate, user }) => {
  const clearUser = useAuthStore((s) => s.clearUser);
  const { insights, isLoading: isLoadingInsights, errorMessage: insightsError } = useTripInsightsContext();
  const insets = useSafeAreaInsets();

  const translateX = useRef(new Animated.Value(-SIDEBAR_WIDTH)).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const [isSignOutConfirmVisible, setIsSignOutConfirmVisible] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    Animated.parallel([
      Animated.spring(translateX, {
        toValue: isOpen ? 0 : -SIDEBAR_WIDTH,
        damping: 22,
        stiffness: 180,
        useNativeDriver: true,
      }),
      Animated.timing(overlayOpacity, {
        toValue: isOpen ? 1 : 0,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();
  }, [isOpen, translateX, overlayOpacity]);

  const handleSignOutPress = useCallback(() => {
    setIsSignOutConfirmVisible(true);
  }, []);

  const handleSignOutCancel = useCallback(() => {
    if (isSigningOut) return;
    setIsSignOutConfirmVisible(false);
  }, [isSigningOut]);

  const handleSignOutConfirm = useCallback(async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      onClose();
      await authSignOut();
      clearUser();
    } finally {
      setIsSigningOut(false);
      setIsSignOutConfirmVisible(false);
    }
  }, [isSigningOut, onClose, clearUser]);

  const handleNavigate = useCallback((destination: SidebarDestination) => {
    onClose();
    onNavigate?.(destination);
  }, [onClose, onNavigate]);

  const avatarLetter = user?.username?.charAt(0).toUpperCase() ?? '?';

  const menuItems: MenuItem[] = [
    { id: 'home', iconName: 'home-outline', label: 'Inicio', onPress: () => handleNavigate('home') },
    { id: 'trips', iconName: 'car-outline', label: 'Mis viajes', onPress: () => handleNavigate('trips') },
    { id: 'payments', iconName: 'card-outline', label: 'Pagos', onPress: () => handleNavigate('payments') },
    { id: 'profile', iconName: 'person-outline', label: 'Perfil', onPress: () => handleNavigate('profile') },
  ];

  const quickActions: QuickActionItem[] = [
    {
      id: 'security',
      iconName: 'shield-checkmark-outline',
      label: 'Seguridad',
      onPress: () => handleNavigate('security'),
    },
    {
      id: 'support',
      iconName: 'headset-outline',
      label: 'Soporte',
      onPress: () => handleNavigate('security'),
    },
    {
      id: 'settings',
      iconName: 'settings-outline',
      label: 'Configuración',
      onPress: () => handleNavigate('settings'),
    },
  ];

  const ratingLabel = insights.averageRating !== null ? insights.averageRating.toFixed(1) : '—';

  const ratingSubtitle = insightsError
    ? insightsError
    : insights.ratedTrips > 0
      ? `Promedio basado en ${insights.ratedTrips} calificaciones de conductores`
      : insights.totalTrips > 0
        ? 'Aún no tienes calificaciones de conductores'
        : 'Completa tus primeros viajes para construir tu historial';

  return (
    <>
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View
          style={[
            styles.overlay,
            { opacity: overlayOpacity },
            !isOpen && { pointerEvents: 'none' } as object,
          ]}
          pointerEvents={isOpen ? 'auto' : 'none'}
        />
      </TouchableWithoutFeedback>

      <Animated.View style={[styles.sidebar, { transform: [{ translateX }] }]}>
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[styles.header, { paddingTop: insets.top + 20 }]}>
            <View style={styles.avatar}>
              <Text style={styles.avatarLetter}>{avatarLetter}</Text>
            </View>
            <Text style={styles.username} numberOfLines={1}>
              {user?.username ?? 'Usuario'}
            </Text>
            <Text style={styles.email} numberOfLines={1}>
              {user?.email ?? ''}
            </Text>

            <View style={styles.experienceCard}>
              <View style={styles.experienceHeaderRow}>
                <Text style={styles.experienceEyebrow}>Tu experiencia</Text>
                {isLoadingInsights ? (
                  <ActivityIndicator size="small" color="#1C1C1E" />
                ) : (
                  <Text style={styles.experienceRatingValue}>{ratingLabel}</Text>
                )}
              </View>

              <View style={styles.ratingStarsRow}>
                {RATING_STARS.map((star) => (
                  <IonIcons
                    key={star}
                    name={resolveStarIcon(insights.averageRating, star)}
                    size={16}
                    color="#A15C00"
                    style={styles.ratingStarIcon}
                  />
                ))}
              </View>

              <Text style={styles.experienceSubtitle}>{ratingSubtitle}</Text>

              <View style={styles.experienceStatsRow}>
                <View style={styles.experienceStatChip}>
                  <Text style={styles.experienceStatValue}>{insights.completedTrips}</Text>
                  <Text style={styles.experienceStatLabel}>finalizados</Text>
                </View>
                <View style={styles.experienceStatChip}>
                  <Text style={styles.experienceStatValue}>{insights.totalTrips}</Text>
                  <Text style={styles.experienceStatLabel}>en historial</Text>
                </View>
              </View>
            </View>
          </View>

          <View style={styles.menuList}>
            {menuItems.map((item, index) => (
              <View key={item.id}>
                <TouchableOpacity style={styles.menuItem} onPress={item.onPress} activeOpacity={0.7}>
                  <View style={styles.menuItemIcon}>
                    <IonIcons name={item.iconName} size={22} color="#333" />
                  </View>
                  <Text style={styles.menuItemLabel}>{item.label}</Text>
                </TouchableOpacity>
                {index < menuItems.length - 1 && <View style={styles.separator} />}
              </View>
            ))}
          </View>

          <View style={styles.quickAccessSection}>
            <View style={styles.separator} />
            <View style={styles.quickAccessList}>
              {quickActions.map((item, index) => (
                <View key={item.id}>
                  <TouchableOpacity style={styles.menuItem} onPress={item.onPress} activeOpacity={0.72}>
                    <View style={styles.menuItemIcon}>
                      <IonIcons name={item.iconName} size={22} color="#333" />
                    </View>
                    <Text style={styles.menuItemLabel}>{item.label}</Text>
                  </TouchableOpacity>
                  {index < quickActions.length - 1 && <View style={styles.separator} />}
                </View>
              ))}
            </View>
          </View>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.logoutButton} onPress={handleSignOutPress} activeOpacity={0.7}>
              <View style={styles.logoutIcon}>
                <IonIcons name="log-out-outline" size={22} color="#e53e3e" />
              </View>
              <Text style={styles.logoutLabel}>Cerrar sesión</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </Animated.View>

      <SignOutConfirmModal
        visible={isSignOutConfirmVisible}
        isSigningOut={isSigningOut}
        username={user?.username ?? null}
        onCancel={handleSignOutCancel}
        onConfirm={handleSignOutConfirm}
      />
    </>
  );
};

export default memo(Sidebar);
