import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
  // ─── Contenedor raíz ───────────────────────────────────────────────
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },

  // ─── Chips ─────────────────────────────────────────────────────────
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: '#d8d8d8',
    borderRadius: 100,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#1c1c1c',
  },
  chipGlass: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 100,
    backgroundColor: 'rgba(255,255,255,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.7)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 4,
    overflow: 'hidden',
  },
  chipGlassText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1c1c1c',
  },

  // ─── Input card ────────────────────────────────────────────────────
  inputCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 4,
    borderWidth: 1.5,
    borderColor: '#1c1c1c',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: '#fff',
  },

  // Conector visual origen ↔ destino
  connector: {
    alignItems: 'center',
    marginRight: 10,
    paddingVertical: 10,
  },
  connectorDotOrigin: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#1c1c1c',
  },
  connectorLine: {
    width: 2,
    flex: 1,
    minHeight: 18,
    backgroundColor: '#d0d0d0',
    marginVertical: 3,
  },
  connectorDotDestination: {
    width: 10,
    height: 10,
    borderRadius: 2,
    backgroundColor: '#1c1c1c',
  },

  inputsCol: {
    flex: 1,
  },
  inputField: {
    height: 44,
    fontSize: 15,
    color: '#1c1c1c',
    paddingHorizontal: 0,
  },
  inputFieldDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  inputFieldActive: {
    color: '#000',
  },
  addStopBtn: {
    marginLeft: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: '#d0d0d0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addStopBtnActive: {
    backgroundColor: '#1c1c1c',
    borderColor: '#1c1c1c',
  },

  // ─── Lista ─────────────────────────────────────────────────────────
  loader: {
    marginTop: 24,
  },
  listContent: {
    paddingTop: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  listIconWrap: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  listIconCircle: {
    borderRadius: 19,
    backgroundColor: '#f0f0f0',
  },
  listTextWrap: {
    flex: 1,
  },
  listTitle: {
    fontSize: 15,
    fontWeight: '500',
    color: '#1c1c1c',
  },
  listSubtitle: {
    fontSize: 12,
    color: '#777',
    marginTop: 2,
  },
  distanceText: {
    fontSize: 12,
    color: '#777',
    marginLeft: 8,
  },
  recentRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  starBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#efefef',
    marginLeft: 66,
  },

  // ─── Footer ────────────────────────────────────────────────────────
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e8e8e8',
  },
  searchBtn: {
    backgroundColor: '#1c1c1c',
    borderRadius: 8,
    paddingVertical: 15,
    alignItems: 'center',
  },
  searchBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  // Mark-on-map banner
  markModeBanner: {
    position: 'absolute',
    top: 12,
    left: 0,
    right: 0,
    zIndex: 50,
    alignItems: 'center',
  },
  markModeInner: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  markModeText: {
    color: '#fff',
    fontSize: 13,
  },
  markModeCancel: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: '#fff',
  },
  markModeCancelText: {
    color: '#000',
    fontSize: 12,
    fontWeight: '600',
  },
  scheduleModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.24)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  scheduleModalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    backgroundColor: '#fff',
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  scheduleModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111111',
  },
  scheduleModalSubtitle: {
    marginTop: 4,
    marginBottom: 14,
    fontSize: 13,
    lineHeight: 18,
    color: '#6B7280',
  },
  scheduleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 10,
    backgroundColor: '#FFFFFF',
  },
  scheduleOptionActive: {
    backgroundColor: '#F3F4F6',
    borderColor: '#111111',
  },
  scheduleOptionText: {
    marginLeft: 10,
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#1C1C1C',
  },
  scheduleOptionTextActive: {
    color: '#111111',
  },
  scheduleCloseButton: {
    marginTop: 6,
    borderRadius: 14,
    backgroundColor: '#1C1C1E',
    paddingVertical: 13,
    alignItems: 'center',
  },
  scheduleCloseButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  customScheduleSection: {
    marginTop: 4,
    marginBottom: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  customScheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  customScheduleRowLabel: {
    marginLeft: 10,
    fontSize: 13,
    color: '#6B7280',
    flex: 1,
  },
  customScheduleRowValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111111',
    marginRight: 4,
  },
  customScheduleApplyButton: {
    marginTop: 10,
    borderRadius: 14,
    backgroundColor: '#111111',
    paddingVertical: 12,
    alignItems: 'center',
  },
  customScheduleApplyText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});

export default styles;
