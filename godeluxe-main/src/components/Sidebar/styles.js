import { StyleSheet, Dimensions } from 'react-native';

const { height } = Dimensions.get('window');

const SIDEBAR_WIDTH = 300;

const styles = StyleSheet.create({
  // ── Overlay oscuro detrás del sidebar ───────────────────────────────────
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
    zIndex: 100,
  },

  // ── Panel lateral ────────────────────────────────────────────────────────
  sidebar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: SIDEBAR_WIDTH,
    height,
    backgroundColor: '#FFFFFF',
    zIndex: 101,
    // Sombra iOS
    shadowColor: '#000',
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    // Elevation Android
    elevation: 20,
  },

  // ── Header con avatar y datos ────────────────────────────────────────────
  header: {
    backgroundColor: '#1C1C1E',
    paddingTop: 64,
    paddingBottom: 28,
    paddingHorizontal: 24,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  avatarLetter: {
    fontSize: 28,
    fontWeight: '700',
    color: '#1C1C1E',
  },
  username: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  email: {
    fontSize: 13,
    color: '#AEAEB2',
  },

  // ── Lista de items ───────────────────────────────────────────────────────
  menuList: {
    flex: 1,
    paddingTop: 8,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 18,
  },
  menuItemIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F2F2F7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  menuItemIconText: {
    fontSize: 18,
  },
  menuItemLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: '#1C1C1E',
  },
  separator: {
    height: 1,
    backgroundColor: '#F2F2F7',
    marginHorizontal: 24,
  },

  // ── Footer con logout ────────────────────────────────────────────────────
  footer: {
    borderTopWidth: 1,
    borderTopColor: '#F2F2F7',
    paddingHorizontal: 24,
    paddingVertical: 20,
    paddingBottom: 40,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoutIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFF0F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  logoutLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FF3B30',
  },
});

export { SIDEBAR_WIDTH };
export default styles;
