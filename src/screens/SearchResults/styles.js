import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mapContainer: {
    width: '100%',
    backgroundColor: '#E8E3DC',
    overflow: 'hidden', // Previene que el mapa muestre fuera de sus límites durante redimensionamiento
  },
  indicator: {
    backgroundColor: '#ccc',
    width: 40,
  },
  bottomSheetBackground: {
    backgroundColor: 'white',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: -2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  quoteStrip: {
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 8,
    borderRadius: 16,
    backgroundColor: '#111111',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  quoteStripLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#a5b4fc',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  quoteStripValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff',
  },
  quoteStripSubtext: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 17,
    color: '#e5e7eb',
  },
});

export default styles;
