import { StyleSheet } from 'react-native';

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
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
  },

  // ── Header con avatar y datos ────────────────────────────────────────────
  header: {
    backgroundColor: '#1C1C1E',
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
  experienceCard: {
    marginTop: 22,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  experienceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
    columnGap: 10,
  },
  experienceEyebrow: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6E6E73',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    flexShrink: 1,
    maxWidth: '58%',
  },
  experienceRatingValue: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111111',
    textAlign: 'right',
    flexShrink: 1,
    maxWidth: '42%',
  },
  ratingStarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  ratingStarIcon: {
    marginRight: 4,
  },
  experienceSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: '#636366',
  },
  experienceStatsRow: {
    flexDirection: 'row',
    marginTop: 14,
    columnGap: 10,
  },
  experienceStatChip: {
    flex: 1,
    borderRadius: 16,
    backgroundColor: '#F7F7F5',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  experienceStatValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 3,
  },
  experienceStatLabel: {
    fontSize: 12,
    color: '#6E6E73',
  },

  // ── Lista de items ───────────────────────────────────────────────────────
  menuList: {
    paddingTop: 8,
    paddingBottom: 8,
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
  quickAccessSection: {
    paddingHorizontal: 0,
    paddingTop: 0,
    paddingBottom: 8,
  },
  quickAccessList: {
    paddingBottom: 2,
  },

  // ── Footer con logout ────────────────────────────────────────────────────
  footer: {
    borderTopWidth: 1,
    borderTopColor: '#F2F2F7',
    paddingHorizontal: 24,
    paddingVertical: 20,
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
