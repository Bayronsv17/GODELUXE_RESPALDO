import { StyleSheet, Dimensions } from 'react-native';

const { width, height } = Dimensions.get('window');

const styles = StyleSheet.create({
  // ── Contenedor principal ───────────────────────────────────────────────────
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },

  // ── Contenedor del mapa, igual que en SearchResults/HomeScreen ────────────
  mapContainer: {
    width: '100%',
    backgroundColor: '#E8E3DC',
    overflow: 'hidden',
  },

  // ── Background del BottomSheet ─────────────────────────────────────────────
  sheetBackground: {
    backgroundColor: '#f7f7f7',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },

  bottomSheet: {
    zIndex: 20,
    elevation: 20,
  },

  // ── Handle indicator (barra superior del sheet) ───────────────────────────
  indicator: {
    backgroundColor: '#d1d1d6',
    width: 40,
    height: 4,
    borderRadius: 2,
  },

  // ── Contenedor del contenido del sheet ─────────────────────────────────────
  sheetContent: {
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 18,
    flexGrow: 1,
  },

  contentContainer: {
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 18,
    flexGrow: 1,
    minHeight: '100%',
  },

  sheetHeader: {
    marginBottom: 10,
  },

  sheetKicker: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6e6e73',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: 4,
  },

  sheetTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 4,
  },

  sheetSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: '#6e6e73',
  },

  paymentSummaryCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#ececec',
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 14,
  },

  paymentSummaryLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6e6e73',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 4,
  },

  paymentSummaryAmount: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
  },

  paymentSummaryMeta: {
    fontSize: 12,
    color: '#6e6e73',
    marginTop: 4,
  },

  paymentMethodList: {
    gap: 10,
    marginBottom: 14,
  },

  paymentMethodLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },

  paymentMethodLoadingText: {
    fontSize: 13,
    color: '#6e6e73',
  },

  paymentChoiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#ececec',
    paddingVertical: 14,
    paddingHorizontal: 14,
  },

  paymentChoiceRowSelected: {
    borderColor: '#111111',
    backgroundColor: '#f4f4f5',
  },

  paymentChoiceTextWrap: {
    flex: 1,
    paddingRight: 10,
  },

  paymentChoiceLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 2,
  },

  paymentChoiceSubtitle: {
    fontSize: 12,
    color: '#6e6e73',
    lineHeight: 16,
  },

  paymentChoiceBadge: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#f2f2f7',
  },

  paymentChoiceBadgeSelected: {
    backgroundColor: '#111111',
  },

  paymentChoiceBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#111111',
  },

  paymentChoiceBadgeTextSelected: {
    color: '#ffffff',
  },

  statusCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
    marginBottom: 14,
  },

  statusCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 6,
    textAlign: 'center',
  },

  statusCardText: {
    fontSize: 13,
    lineHeight: 18,
    color: '#6e6e73',
    textAlign: 'center',
    maxWidth: '90%',
  },

  tripReferenceText: {
    marginTop: 12,
    fontSize: 12,
    color: '#6b7280',
  },

  winBanner: {
    backgroundColor: '#FFD84D',
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 6,
  },

  winBannerIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  winBannerTextWrap: {
    flex: 1,
    paddingRight: 10,
  },

  winBannerTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#111111',
    marginBottom: 2,
  },

  winBannerText: {
    fontSize: 13,
    lineHeight: 18,
    color: '#111111',
    opacity: 0.78,
  },

  winBannerPill: {
    backgroundColor: '#111111',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },

  winBannerPillText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 12,
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // ESTADO: BUSCANDO
  // ═══════════════════════════════════════════════════════════════════════════

  searchingContent: {
    alignItems: 'center',
    paddingVertical: 20,
  },

  loaderContainer: {
    alignItems: 'center',
    marginBottom: 16,
  },

  searchingTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1c1c1e',
    marginBottom: 6,
  },

  searchingSubtitle: {
    fontSize: 14,
    color: '#8e8e93',
    textAlign: 'center',
    marginBottom: 20,
    maxWidth: width * 0.7,
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // ESTADO: CONDUCTOR ENCONTRADO
  // ═══════════════════════════════════════════════════════════════════════════

  foundContent: {
    paddingVertical: 8,
  },

  // ── Header con ícono de éxito ─────────────────────────────────────────────
  foundHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#ececec',
  },

  successIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#10b981',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  foundHeaderText: {
    flex: 1,
  },

  foundTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1c1c1e',
  },

  foundSubtitle: {
    fontSize: 12,
    color: '#8e8e93',
    marginTop: 2,
  },

  // ── Card principal del conductor ───────────────────────────────────────────
  driverMainCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#ececec',
  },

  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },

  driverAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#007aff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    overflow: 'hidden',
  },

  driverAvatarImage: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },

  avatarInitial: {
    color: '#ffffff',
    fontSize: 24,
    fontWeight: '700',
  },

  driverHeading: {
    flex: 1,
  },

  driverName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1c1c1e',
    marginBottom: 4,
    flexWrap: 'wrap',
  },

  driverVehicle: {
    fontSize: 12,
    color: '#8e8e93',
    marginBottom: 4,
  },

  // ── ETA badge grande ──────────────────────────────────────────────────────
  etaBadgeContainer: {
    backgroundColor: '#fef3c7',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    minWidth: 70,
  },

  etaTime: {
    fontSize: 20,
    fontWeight: '800',
    color: '#1c1c1e',
    lineHeight: 24,
  },

  etaLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#6e6e73',
    marginTop: 2,
  },

  // ── Detalles secundarios ───────────────────────────────────────────────────
  detailsRow: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#e5e5ea',
  },

  detailItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 8,
  },

  detailLabel: {
    fontSize: 13,
    color: '#8e8e93',
    fontWeight: '500',
    flexShrink: 0,
  },

  detailValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1c1c1e',
    flex: 1,
    textAlign: 'right',
  },

  // ── Botón de acción ───────────────────────────────────────────────────────
  actionButton: {
    backgroundColor: '#111111',
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 12,
    alignItems: 'center',
  },

  actionButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },

  actionRow: {
    marginTop: 4,
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // ESTADO: ERROR
  // ═══════════════════════════════════════════════════════════════════════════

  errorContent: {
    alignItems: 'center',
    paddingVertical: 20,
  },

  errorIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#fee2e2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },

  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1c1c1e',
    marginBottom: 8,
    textAlign: 'center',
  },

  errorMessage: {
    fontSize: 14,
    color: '#6e6e73',
    textAlign: 'center',
    marginBottom: 20,
    maxWidth: width * 0.75,
  },

  // ── Botón cancelar (en todos los estados) ───────────────────────────────
  cancelButton: {
    backgroundColor: '#f2f2f7',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
    width: '100%',
    alignItems: 'center',
    marginTop: 8,
  },

  cancelButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1c1c1e',
  },
});

export default styles;
