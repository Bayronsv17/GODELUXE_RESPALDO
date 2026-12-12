import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#fff',
    },
    mapContainer: {
        width: '100%',
        backgroundColor: '#E8E3DC',
        overflow: 'hidden',
    },
    indicator: {
        backgroundColor: '#ccc',
        width: 40,
    },
    sheetBackground: {
        backgroundColor: '#ffffff',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -2 },
        shadowOpacity: 0.25,
        shadowRadius: 3.84,
        elevation: 5,
    },
});

export default styles;
