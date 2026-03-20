import { StyleSheet, Platform } from 'react-native';

export default StyleSheet.create({
  safeArea: {
    backgroundColor: 'rgba(255,255,255,0.0)', // transparente
    zIndex: 10,
    width: '100%',
    // Sin sombra ni elevación por defecto
  },
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(255,255,255,0.0)', // transparente
  },
  backButton: {
    marginRight: 8,
    padding: 4,
    backgroundColor: 'rgba(255,255,255,0.7)', // leve fondo para contraste
    borderRadius: 20,
  },
  fabBackButton: {
    position: 'absolute',
    top: 44,
    left: 16,
    zIndex: 99,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 24,
    padding: 8,
    // Sombra sutil
    ...Platform.select({
      android: { elevation: 4 },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 4,
      },
    }),
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#222',
    flex: 1,
    textAlign: 'center',
  },
});
