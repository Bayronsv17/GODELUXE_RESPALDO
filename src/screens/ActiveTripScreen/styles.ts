import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
  // ── Contenedor principal ───────────────────────────────────────────────────
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },

  // ── Mapa base (absoluteFillObject aplicado en el componente) ──────────────
  mapContainer: {
    backgroundColor: '#E8E3DC',
    overflow: 'hidden',
  },

  emergencyButton: {
    position: 'absolute',
    top: 54,
    right: 18,
    zIndex: 30,
    elevation: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#D92D20',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 12,
    shadowColor: '#7A271A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.24,
    shadowRadius: 16,
  },

  emergencyButtonText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#ffffff',
  },
  emergencyModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  emergencyModalCard: {
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 16,
  },
  emergencyModalHeader: {
    alignItems: 'center',
    marginBottom: 14,
  },
  emergencyModalIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#D92D20',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  emergencyModalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 6,
  },
  emergencyModalSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: '#6e6e73',
    textAlign: 'center',
  },
  emergencyModalAction: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 10,
    backgroundColor: '#FFFFFF',
  },
  emergencyModalActionDanger: {
    backgroundColor: '#D92D20',
    borderColor: '#D92D20',
  },
  emergencyModalActionText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111111',
  },
  emergencyModalActionDangerText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  emergencyModalCancelButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#F4F4F5',
    marginTop: 2,
  },
  emergencyModalCancelText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111111',
  },

  tipModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },

  tipModalCard: {
    borderRadius: 24,
    backgroundColor: '#ffffff',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 16,
  },

  tipModalHeader: {
    alignItems: 'center',
    marginBottom: 12,
  },

  tipModalIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },

  tipModalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 6,
  },

  tipModalSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: '#6e6e73',
    textAlign: 'center',
  },

  tipPresetRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
    marginBottom: 12,
  },

  tipPresetButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },

  tipPresetButtonSelected: {
    borderColor: '#111111',
    backgroundColor: '#111111',
  },

  tipPresetButtonText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111111',
  },

  tipPresetButtonTextSelected: {
    color: '#ffffff',
  },

  tipCustomLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 8,
  },

  tipCustomInput: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
    paddingHorizontal: 14,
    fontSize: 15,
    color: '#111111',
    marginBottom: 12,
  },

  tipConfirmButton: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },

  tipConfirmButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#ffffff',
  },

  tipSkipButton: {
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: '#f4f4f5',
    alignItems: 'center',
    justifyContent: 'center',
  },

  tipSkipButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111111',
  },

  // ── Loader de transición al cerrar el viaje ───────────────────────────────
  closingOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },

  closingCard: {
    borderRadius: 24,
    backgroundColor: '#0f1115',
    paddingHorizontal: 28,
    paddingVertical: 26,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#232833',
  },

  closingText: {
    marginTop: 14,
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
    textAlign: 'center',
  },

  // ── Marcador del conductor ────────────────────────────────────────────────
  driverMarker: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#007aff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 6,
    borderWidth: 2,
    borderColor: '#ffffff',
  },

  // ── BottomSheet ───────────────────────────────────────────────────────────
  bottomSheet: {
    zIndex: 20,
    elevation: 20,
  },

  sheetBackground: {
    backgroundColor: '#f7f7f7',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },

  indicator: {
    backgroundColor: '#d1d1d6',
    width: 40,
    height: 4,
    borderRadius: 2,
  },

  contentContainer: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
  },

  // ── Header de fase ────────────────────────────────────────────────────────
  phaseHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
    gap: 12,
  },

  phaseIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },

  phaseHeaderText: {
    flex: 1,
  },

  phaseKicker: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6e6e73',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 2,
  },

  phaseTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 2,
  },

  phaseSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: '#6e6e73',
  },

  // ── Barra de progreso ─────────────────────────────────────────────────────
  stepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingHorizontal: 4,
  },

  stepItem: {
    alignItems: 'center',
    gap: 4,
  },

  stepDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#e5e5ea',
    alignItems: 'center',
    justifyContent: 'center',
  },

  stepDotDone: {
    backgroundColor: '#10b981',
  },

  stepDotActive: {
    backgroundColor: '#007aff',
  },

  stepDotPulse: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },

  stepLabel: {
    fontSize: 10,
    color: '#aeaeb2',
    fontWeight: '500',
    maxWidth: 64,
    textAlign: 'center',
  },

  stepLabelActive: {
    color: '#111111',
    fontWeight: '700',
  },

  stepLine: {
    flex: 1,
    height: 2,
    backgroundColor: '#e5e5ea',
    marginBottom: 14,
    marginHorizontal: 2,
  },

  stepLineDone: {
    backgroundColor: '#10b981',
  },

  stepLineTrack: {
    flex: 1,
    height: 4,
    backgroundColor: '#e5e5ea',
    marginBottom: 14,
    marginHorizontal: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },

  stepLineFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#007aff',
  },

  stepLineFillDone: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 999,
    backgroundColor: '#007aff',
  },

  stepLineFillIndeterminate: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 56,
    borderRadius: 999,
    backgroundColor: '#007aff',
    opacity: 0.9,
  },

  // ── Card del conductor ────────────────────────────────────────────────────
  driverCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 4,
  },

  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  driverAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#007aff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    overflow: 'hidden',
  },

  driverAvatarImage: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },

  avatarInitial: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '700',
  },

  driverInfo: {
    flex: 1,
  },

  driverName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 3,
  },

  driverVehicle: {
    fontSize: 12,
    color: '#8e8e93',
    marginBottom: 4,
  },

  fareRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f1f1',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  fareLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6e6e73',
  },

  fareValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111111',
  },

  feedbackCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    marginTop: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 4,
  },

  chatCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 14,
    marginTop: 4,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },

  chatLaunchButton: {
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    paddingVertical: 13,
    paddingHorizontal: 16,
    marginTop: 4,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#dbe4f0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },

  chatUnreadBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
  },

  chatUnreadBadgeText: {
    fontSize: 11,
    lineHeight: 12,
    fontWeight: '800',
    color: '#ffffff',
  },

  chatLaunchText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },

  chatModalOverlay: {
    flex: 1,
    backgroundColor: '#0f172a66',
    justifyContent: 'flex-start',
    paddingHorizontal: 0,
    paddingBottom: 0,
    paddingTop: 0,
  },

  chatModalCard: {
    flex: 1,
    backgroundColor: '#f1f5f9',
    borderRadius: 0,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
    maxHeight: '100%',
    borderWidth: 0,
    borderColor: 'transparent',
  },

  chatModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 6,
    paddingTop: 46,
  },

  chatCloseButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dbe4f0',
    alignItems: 'center',
    justifyContent: 'center',
  },

  chatTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
  },

  chatSubtitle: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 3,
    marginBottom: 0,
  },

  chatMessagesWrap: {
    borderRadius: 16,
    backgroundColor: '#e5edf7',
    borderWidth: 1,
    borderColor: '#d4deeb',
    padding: 12,
    flex: 1,
    marginBottom: 10,
  },

  chatLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  chatMutedText: {
    fontSize: 12,
    color: '#64748b',
  },

  chatRetryWrap: {
    alignItems: 'flex-start',
  },

  chatRetryButton: {
    marginTop: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cfd8e6',
    backgroundColor: '#ffffff',
    paddingHorizontal: 13,
    paddingVertical: 8,
  },

  chatRetryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },

  chatCacheBanner: {
    marginBottom: 10,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  chatCacheBannerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
  },

  chatBubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingTop: 9,
    paddingBottom: 7,
    marginBottom: 10,
    maxWidth: '90%',
  },

  chatBubblePassenger: {
    alignSelf: 'flex-end',
    backgroundColor: '#facc15',
    borderTopRightRadius: 6,
  },

  chatBubbleDriver: {
    alignSelf: 'flex-start',
    backgroundColor: '#111111',
    borderWidth: 1,
    borderColor: '#facc15',
    borderTopLeftRadius: 6,
  },

  chatBubbleText: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 5,
  },

  chatRoleText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 4,
    letterSpacing: 0.3,
  },

  chatRoleTextPassenger: {
    color: '#7a5200',
    textAlign: 'right',
  },

  chatRoleTextDriver: {
    color: '#fde68a',
    textAlign: 'left',
  },

  chatBubbleTextPassenger: {
    color: '#111111',
  },

  chatBubbleTextDriver: {
    color: '#fef3c7',
  },

  chatBubbleTime: {
    fontSize: 10,
    fontWeight: '600',
  },

  chatBubbleTimePassenger: {
    color: '#7a5200',
    textAlign: 'right',
  },

  chatBubbleTimeDriver: {
    color: '#fde68a',
    textAlign: 'left',
  },

  chatBubbleMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },

  chatStatusIconWrap: {
    minWidth: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },

  chatRetryMessageButton: {
    marginTop: 6,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-end',
  },

  chatRetryMessageButtonText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FF3B30',
  },

  chatInput: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#cad6e7',
    backgroundColor: '#ffffff',
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0f172a',
    marginBottom: 6,
  },

  chatSendButton: {
    backgroundColor: '#facc15',
    borderRadius: 14,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#facc15',
  },

  chatSendButtonDisabled: {
    opacity: 0.55,
  },

  chatSendButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#111111',
  },

  chatMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },

  feedbackTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
  },

  feedbackSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: '#6e6e73',
    marginTop: 4,
    marginBottom: 14,
  },

  feedbackLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 8,
  },

  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
  },

  starButton: {
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },

  ratingSelectionText: {
    marginTop: 10,
    marginBottom: 14,
    fontSize: 13,
    fontWeight: '600',
    color: '#6e6e73',
    textAlign: 'center',
  },

  ratingSelectionTextActive: {
    color: '#b7791f',
    fontWeight: '800',
  },

  centerText: {
    textAlign: 'center',
  },

  commentInput: {
    minHeight: 104,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    backgroundColor: '#f9fafb',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: '#111111',
  },

  commentInputError: {
    borderColor: '#ef4444',
  },

  commentMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 8,
  },

  commentHint: {
    fontSize: 12,
    color: '#8e8e93',
  },

  commentCounter: {
    fontSize: 12,
    fontWeight: '600',
    color: '#8e8e93',
  },

  feedbackErrorText: {
    fontSize: 12,
    color: '#ef4444',
    marginBottom: 10,
  },

  etaBadge: {
    backgroundColor: '#fef3c7',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    minWidth: 60,
  },

  etaValue: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111111',
    lineHeight: 24,
  },

  etaUnit: {
    fontSize: 10,
    fontWeight: '600',
    color: '#6e6e73',
    marginTop: 1,
  },

  // ── Botones ───────────────────────────────────────────────────────────────
  primaryButton: {
    backgroundColor: '#111111',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },

  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },

  primaryButtonDisabled: {
    opacity: 0.7,
  },

  cancelButton: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#ef4444',
    marginTop: 4,
  },

  cancelButtonText: {
    color: '#ef4444',
    fontSize: 15,
    fontWeight: '600',
  },

  secondaryButton: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    backgroundColor: '#F4F4F5',
    marginTop: 8,
  },

  secondaryButtonIcon: {
    marginRight: 6,
  },

  secondaryButtonText: {
    color: '#1c1c1c',
    fontSize: 15,
    fontWeight: '600',
  },
});

export default styles;
