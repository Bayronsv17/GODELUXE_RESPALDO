import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
    contentContainer: {
        paddingBottom: 30,
        paddingHorizontal: 12,
    },

    // Botón "Dónde quieres ir"
    searchBox: {
        backgroundColor: '#e7e7e7',
        borderRadius: 8,
        paddingHorizontal: 14,
        paddingVertical: 12,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    searchText: {
        fontSize: 18,
        fontWeight: '600',
        color: '#1c1c1c',
    },
    timeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: '#fff',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 100,
    },
    timeText: {
        fontSize: 13,
        color: '#535353',
        marginHorizontal: 4,
    },

    // Filas de destinos recientes / accesos rápidos
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#e0e0e0',
    },
    iconContainer: {
        backgroundColor: '#dbdbdb',
        width: 40,
        height: 40,
        borderRadius: 20,
        justifyContent: 'center',
        alignItems: 'center',
    },
    iconBlue: {
        backgroundColor: '#218cff',
    },
    iconYellow: {
        backgroundColor: '#f5c04a',
    },
    rowText: {
        marginLeft: 12,
        fontSize: 15,
        fontWeight: '500',
        color: '#1c1c1c',
    },
    ratingText: {
        marginLeft: 12,
        fontSize: 15,
        fontWeight: '600',
        color: '#3b3b3b',
    },
});

export default styles;
