import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
    // Contenedor raíz — da dimensiones a los hijos con absoluteFillObject
    container: {
        flex: 1,
    },
    // Capa base: HomeScreen — ocupa todo el espacio, siempre visible
    baseScreen: {
        flex: 1,
    },
    // Pantallas overlay (DestinationSearch, SearchResults) —
    // se apilan encima de la capa base con posición absoluta
    overlayScreen: {
        ...StyleSheet.absoluteFillObject,
    },
    /**
     * Oculta overlays SIN desmontar sus vistas nativas.
     *
     * REGLA: HomeScreen/MapView NUNCA recibe este estilo.
     * El mapa es la capa base permanente — siempre renderizado,
     * siempre visible. Las pantallas superiores se apilan encima
     * y se ocultan con opacity:0 cuando no están activas.
     *
     * NO usar display:'none': desacopla la vista del window nativo
     * y destruye el contexto OpenGL del MapView (mismo efecto que desmontar).
     */
    hidden: {
        opacity: 0,
    },

    // ── Botón hamburger (☰) — abre el Sidebar ─────────────────────────────
    // top se aplica como inline style dinámico usando useSafeAreaInsets().top
    hamburgerButton: {
        position: 'absolute',
        left: 16,
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        // Sombra iOS
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 6,
        // Elevation Android
        elevation: 6,
        zIndex: 50,
    },
    hamburgerIcon: {
        fontSize: 18,
        color: '#1C1C1E',
        lineHeight: 22,
    },
    // ── Mark-mode banner ──────────────────────────────────────────────────
    markBanner: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 200,
        justifyContent: 'flex-start',
        paddingTop: 20,
        alignItems: 'center',
    },
    markBannerInner: {
        backgroundColor: '#1C1C1E',
        borderRadius: 14,
        paddingVertical: 14,
        paddingHorizontal: 20,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.3,
        shadowRadius: 6,
        elevation: 8,
    },
    markBannerText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '500',
        flex: 1,
    },
    markBannerCancel: {
        paddingVertical: 6,
        paddingHorizontal: 12,
        backgroundColor: '#3A3A3C',
        borderRadius: 8,
    },
    markBannerCancelText: {
        color: '#FF453A',
        fontSize: 13,
        fontWeight: '600',
    },
});

export default styles;

