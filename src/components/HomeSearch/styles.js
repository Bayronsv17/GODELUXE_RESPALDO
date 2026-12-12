import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
    contentContainer: {
        paddingBottom: 34,
        paddingHorizontal: 14,
    },

    heroCard: {
        marginBottom: 14,
        borderRadius: 18,
        paddingVertical: 16,
        paddingHorizontal: 16,
        backgroundColor: '#15161a',
        overflow: 'hidden',
    },
    heroDecorA: {
        position: 'absolute',
        width: 130,
        height: 130,
        borderRadius: 65,
        backgroundColor: '#2478ff33',
        top: -36,
        right: -24,
    },
    heroDecorB: {
        position: 'absolute',
        width: 110,
        height: 110,
        borderRadius: 55,
        backgroundColor: '#10b98126',
        bottom: -34,
        left: -12,
    },
    heroKicker: {
        fontSize: 11,
        letterSpacing: 1.2,
        fontWeight: '700',
        color: '#7dd3fc',
        marginBottom: 6,
    },
    heroTitle: {
        fontSize: 22,
        lineHeight: 26,
        fontWeight: '800',
        color: '#ffffff',
        marginBottom: 4,
    },
    heroSubtitle: {
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: '#d4d4d8',
    },
    liveRow: {
        marginTop: 12,
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#ffffff14',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 999,
    },
    liveDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#10b981',
        marginRight: 8,
    },
    liveText: {
        fontSize: 12,
        fontWeight: '600',
        color: '#fafafa',
    },

    searchBox: {
        backgroundColor: '#f3f4f6',
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 14,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 16,
        borderWidth: 1,
        borderColor: '#e6e6e8',
    },
    searchMainCopy: {
        flex: 1,
        marginRight: 10,
    },
    searchLabel: {
        fontSize: 11,
        letterSpacing: 0.8,
        textTransform: 'uppercase',
        fontWeight: '700',
        color: '#6b7280',
        marginBottom: 4,
    },
    searchText: {
        fontSize: 19,
        fontWeight: '800',
        color: '#1c1c1c',
        marginBottom: 4,
    },
    searchOrigin: {
        fontSize: 13,
        fontWeight: '500',
        color: '#6b7280',
    },
    timeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 2,
        backgroundColor: '#fff',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 100,
    },
    timeText: {
        fontSize: 13,
        color: '#5d5d5d',
        marginHorizontal: 4,
        fontWeight: '600',
    },

    quickHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 10,
    },
    quickTitle: {
        fontSize: 15,
        fontWeight: '800',
        color: '#171717',
    },
    quickHint: {
        fontSize: 12,
        fontWeight: '600',
        color: '#737373',
    },
    quickGrid: {
        flexDirection: 'row',
        gap: 10,
        marginBottom: 12,
    },
    quickCard: {
        flex: 1,
        borderRadius: 16,
        backgroundColor: '#ffffff',
        borderWidth: 1,
        borderColor: '#ececec',
        paddingHorizontal: 12,
        paddingVertical: 12,
        minHeight: 108,
    },
    quickCardDisabled: {
        opacity: 0.55,
    },
    quickCardTitle: {
        marginTop: 10,
        fontSize: 13,
        fontWeight: '700',
        color: '#1f2937',
        marginBottom: 4,
    },
    quickCardText: {
        fontSize: 13,
        lineHeight: 18,
        color: '#6b7280',
    },

    iconContainer: {
        width: 30,
        height: 30,
        borderRadius: 15,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#8c8c8c',
    },
    iconGray: {
        backgroundColor: '#6b7280',
    },
    iconBlue: {
        backgroundColor: '#218CFF',
    },
    iconYellow: {
        backgroundColor: '#f5c04a',
    },

    performanceCard: {
        borderRadius: 16,
        borderWidth: 1,
        borderColor: '#ececec',
        backgroundColor: '#fffdf4',
        paddingHorizontal: 12,
        paddingVertical: 12,
        flexDirection: 'row',
        alignItems: 'center',
    },
    performanceTextWrap: {
        marginLeft: 10,
        flex: 1,
    },
    performanceLabel: {
        fontSize: 12,
        fontWeight: '700',
        color: '#a16207',
        marginBottom: 2,
    },
    performanceValue: {
        fontSize: 15,
        fontWeight: '700',
        color: '#3b3b3b',
    },
});

export default styles;
