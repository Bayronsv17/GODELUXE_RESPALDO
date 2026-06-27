import { StyleSheet } from 'react-native';

export const DRAWER_WIDTH = 300;

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
    zIndex: 100,
  },
  drawer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    top: 0,
    width: DRAWER_WIDTH,
    backgroundColor: '#FFFFFF',
    elevation: 20,
    shadowColor: '#000',
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    zIndex: 101,
  },
  scrollArea: {
    flex: 1,
  },
  header: {
    backgroundColor: '#1C1C1E',
    paddingBottom: 28,
    paddingHorizontal: 24,
  },
  avatarRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  avatar: {
    width: 64,
    height: 64,
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(255,255,255,0.15)',
    borderRadius: 32,
    borderWidth: 2,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    height: '100%',
    width: '100%',
  },
  avatarLetter: {
    color: '#1C1C1E',
    fontSize: 28,
    fontWeight: '700',
  },
  tierBadge: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  tierIcon: {
    marginRight: 4,
  },
  tierText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  username: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  email: {
    color: '#AEAEB2',
    fontSize: 13,
  },
  experienceCard: {
    marginTop: 22,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  experienceHeaderRow: {
    alignItems: 'flex-start',
    columnGap: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  experienceEyebrow: {
    color: '#6E6E73',
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    maxWidth: '58%',
    textTransform: 'uppercase',
  },
  experienceRatingValue: {
    color: '#111111',
    flexShrink: 1,
    fontSize: 20,
    fontWeight: '800',
    maxWidth: '42%',
    textAlign: 'right',
  },
  ratingStarsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    marginBottom: 10,
  },
  ratingStarIcon: {
    marginRight: 4,
  },
  experienceSubtitle: {
    color: '#636366',
    fontSize: 13,
    lineHeight: 18,
  },
  errorText: {
    color: '#EF4444',
  },
  experienceStatsRow: {
    columnGap: 10,
    flexDirection: 'row',
    marginTop: 14,
  },
  experienceStatChip: {
    flex: 1,
    backgroundColor: '#F7F7F5',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  experienceStatValue: {
    color: '#111111',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 3,
  },
  experienceStatLabel: {
    color: '#6E6E73',
    fontSize: 12,
  },
  menuList: {
    paddingBottom: 8,
    paddingTop: 8,
  },
  menuItem: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingHorizontal: 24,
    paddingVertical: 18,
  },
  menuItemActive: {
    backgroundColor: '#FAFAF5',
  },
  activeBar: {
    position: 'absolute',
    bottom: 12,
    left: 0,
    top: 12,
    width: 3,
    backgroundColor: '#1C1C1E',
    borderBottomRightRadius: 4,
    borderTopRightRadius: 4,
  },
  menuItemIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    backgroundColor: '#F2F2F7',
    borderRadius: 20,
    justifyContent: 'center',
    marginRight: 16,
  },
  menuItemIconActive: {
    backgroundColor: '#E5E5EA',
  },
  menuItemLabel: {
    color: '#1C1C1E',
    fontSize: 15,
    fontWeight: '500',
  },
  menuItemLabelActive: {
    fontWeight: '700',
  },
  separator: {
    height: 1,
    backgroundColor: '#F2F2F7',
    marginHorizontal: 24,
  },
  footer: {
    borderTopColor: '#F2F2F7',
    borderTopWidth: 1,
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  logoutButton: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  logoutIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    backgroundColor: '#FFF0F0',
    borderRadius: 20,
    justifyContent: 'center',
    marginRight: 16,
  },
  logoutLabel: {
    color: '#FF3B30',
    fontSize: 15,
    fontWeight: '600',
  },
});

export default styles;
