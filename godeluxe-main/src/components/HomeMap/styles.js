import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
    container: {
        flex: 1,
        width: '100%',
        backgroundColor: '#E8E3DC', // coincide con loadingBackgroundColor del MapView
    },
    map: {
        flex: 1,
    },
    errorBox: {
        backgroundColor: '#ffcccc',
        padding: 10,
        borderRadius: 5,
    },
    errorText: {
        color: '#cc0000',
        fontSize: 12,
    },
    locatingOverlay: {
        position: 'absolute',
        top: 14,
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.93)',
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: 20,
        zIndex: 10,
        gap: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.12,
        shadowRadius: 4,
        elevation: 4,
    },
    locatingText: {
        fontSize: 13,
        color: '#333',
        fontWeight: '500',
    },
    markerImage: {
        width: 50,
        height: 50,
        borderRadius: 0,
        borderWidth: 0,
        borderColor: 'transparent',
        shadowColor: 'transparent',
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0,
        shadowRadius: 0,
        elevation: 0,
    },
    markerImageSelected: {
        width: 55,
        height: 55,
        borderRadius: 0,
        borderWidth: 0,
        borderColor: 'transparent',
    },
});

export default styles;
