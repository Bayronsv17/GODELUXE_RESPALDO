import React, { useEffect, useRef, useCallback, memo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Animated,
  TouchableWithoutFeedback,
} from 'react-native';
import { authSignOut } from '../../services/authService';
import { useAuthStore } from '../../store/useAuthStore';
import type { AuthUser } from '../../store/useAuthStore';
import styles, { SIDEBAR_WIDTH } from './styles';

/**
 * Sidebar — Menú lateral estilo Uber.
 *
 * performance.prompt.md:
 *  - Wrapped en memo: no re-renderiza si isOpen/user no cambian.
 *  - Animated.Value instanciada 1 vez con useRef.
 *  - useCallback en todos los handlers.
 *
 * architecture.prompt.md: Estilos en styles.js separado.
 */

// ─── Types ────────────────────────────────────────────────────────────────────

interface MenuItem {
  id: string;
  icon: string;
  label: string;
  onPress: () => void;
}

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  user: AuthUser | null;
}

// ─── Component ────────────────────────────────────────────────────────────────

const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose, user }) => {
  const clearUser = useAuthStore((s) => s.clearUser);

  // ── Animación slide ─────────────────────────────────────────────────────
  const translateX = useRef(new Animated.Value(-SIDEBAR_WIDTH)).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;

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

  // ── Logout ──────────────────────────────────────────────────────────────
  const handleSignOut = useCallback(async () => {
    onClose();
    await authSignOut();
    clearUser();
  }, [onClose, clearUser]);

  // ── Avatar letra ────────────────────────────────────────────────────────
  const avatarLetter = user?.username?.charAt(0).toUpperCase() ?? '?';

  // ── Menu items ───────────────────────────────────────────────────────────
  const menuItems: MenuItem[] = [
    { id: 'home', icon: '🏠', label: 'Inicio', onPress: onClose },
    { id: 'trips', icon: '🚗', label: 'Mis viajes', onPress: onClose },
    { id: 'payments', icon: '💳', label: 'Pagos', onPress: onClose },
    { id: 'profile', icon: '👤', label: 'Perfil', onPress: onClose },
  ];

  // No renderiza nada si está cerrado y la animación ya terminó
  // (el overlay con opacity:0 ya no recibe toques, pero existe en el árbol)

  return (
    <>
      {/* Overlay oscuro — toca fuera para cerrar */}
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View
          style={[
            styles.overlay,
            { opacity: overlayOpacity },
            // No bloquear toques cuando está cerrado
            !isOpen && { pointerEvents: 'none' } as object,
          ]}
          pointerEvents={isOpen ? 'auto' : 'none'}
        />
      </TouchableWithoutFeedback>

      {/* Panel lateral */}
      <Animated.View
        style={[styles.sidebar, { transform: [{ translateX }] }]}
      >
        {/* Header: avatar + nombre + email */}
        <View style={styles.header}>
          <View style={styles.avatar}>
            <Text style={styles.avatarLetter}>{avatarLetter}</Text>
          </View>
          <Text style={styles.username} numberOfLines={1}>
            {user?.username ?? 'Usuario'}
          </Text>
          <Text style={styles.email} numberOfLines={1}>
            {user?.email ?? ''}
          </Text>
        </View>

        {/* Menu items */}
        <View style={styles.menuList}>
          {menuItems.map((item, index) => (
            <View key={item.id}>
              <TouchableOpacity
                style={styles.menuItem}
                onPress={item.onPress}
                activeOpacity={0.7}
              >
                <View style={styles.menuItemIcon}>
                  <Text style={styles.menuItemIconText}>{item.icon}</Text>
                </View>
                <Text style={styles.menuItemLabel}>{item.label}</Text>
              </TouchableOpacity>
              {index < menuItems.length - 1 && (
                <View style={styles.separator} />
              )}
            </View>
          ))}
        </View>

        {/* Footer: cerrar sesión */}
        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={handleSignOut}
            activeOpacity={0.7}
          >
            <View style={styles.logoutIcon}>
              <Text style={styles.menuItemIconText}>🚪</Text>
            </View>
            <Text style={styles.logoutLabel}>Cerrar sesión</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </>
  );
};

export default memo(Sidebar);
