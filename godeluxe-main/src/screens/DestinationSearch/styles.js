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
});

export default styles;
