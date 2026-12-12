import {StyleSheet} from 'react-native';

const styles = StyleSheet.create({
    contentContainer: {
        paddingBottom: 100,
        paddingHorizontal: 4,
    },

    quoteSection: {
        borderRadius: 28,
        paddingHorizontal: 24,
        paddingTop: 28,
        paddingBottom: 24,
        marginHorizontal: 4,
        marginTop: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: '#232833',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 24 },
        shadowOpacity: 0.35,
        shadowRadius: 32,
        elevation: 16,
        overflow: 'hidden',
    },

    eyebrowRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 10,
    },

    eyebrowDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#4ADE80',
        marginRight: 8,
    },

    eyebrowText: {
        fontSize: 11,
        fontWeight: '600',
        letterSpacing: 1.4,
        textTransform: 'uppercase',
        color: 'rgba(255,255,255,0.45)',
    },

    sectionTitleDark: {
        fontSize: 24,
        lineHeight: 27,
        fontWeight: '800',
        letterSpacing: -0.7,
        color: '#FFFFFF',
    },

    quoteDescription: {
        marginTop: 10,
        color: 'rgba(255,255,255,0.68)',
        fontSize: 14,
        lineHeight: 21,
    },

    quoteStepsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 20,
        marginBottom: 20,
    },

    quoteStep: {
        minWidth: 68,
        minHeight: 40,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.14)',
    },

    quoteStepActive: {
        backgroundColor: '#ffffff',
        borderColor: '#ffffff',
        shadowColor: '#fff',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.22,
        shadowRadius: 12,
        elevation: 6,
    },

    quoteStepDisabled: {
        opacity: 0.4,
    },

    quoteStepText: {
        color: '#ffffff',
        fontSize: 13,
        fontWeight: '700',
        textAlign: 'center',
    },

    quoteStepTextActive: {
        color: '#0f1115',
    },

    quoteSummary: {
        borderRadius: 20,
        paddingHorizontal: 18,
        paddingTop: 18,
        paddingBottom: 16,
        borderWidth: 1,
        borderColor: 'rgba(138,180,255,0.18)',
        overflow: 'hidden',
    },

    quoteSummaryLabel: {
        color: '#8AB4FF',
        fontSize: 10.5,
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 1.5,
    },

    priceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 8,
        columnGap: 12,
    },

    quoteSummaryValue: {
        color: '#ffffff',
        fontSize: 40,
        lineHeight: 42,
        fontWeight: '800',
        letterSpacing: -1.6,
        fontVariant: ['tabular-nums'],
        flexShrink: 1,
    },

    rangeChip: {
        marginLeft: 'auto',
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(74,222,128,0.14)',
        borderWidth: 1,
        borderColor: 'rgba(74,222,128,0.28)',
        paddingHorizontal: 9,
        paddingVertical: 6,
        borderRadius: 999,
        flexShrink: 0,
    },

    rangeChipText: {
        color: '#86EFAC',
        fontSize: 11.5,
        fontWeight: '700',
        marginLeft: 5,
    },

    quoteSummaryNote: {
        color: 'rgba(255,255,255,0.62)',
        fontSize: 12.5,
        lineHeight: 18,
        marginTop: 10,
    },

    footNote: {
        marginTop: 18,
        flexDirection: 'row',
        alignItems: 'center',
    },

    footIcon: {
        width: 20,
        height: 20,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
        marginRight: 10,
        flexShrink: 0,
    },

    footText: {
        flex: 1,
        color: 'rgba(255,255,255,0.42)',
        fontSize: 11,
        lineHeight: 15,
    },

    infoSection: {
        backgroundColor: '#f5f5f5',
        padding: 15,
        marginHorizontal: 4,
        marginTop: 15,
        borderRadius: 10,
    },

    sectionTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        marginBottom: 10,
        color: '#333',
    },

    infoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#e0e0e0',
    },

    infoLabel: {
        fontSize: 14,
        color: '#666',
    },

    infoValue: {
        fontSize: 14,
        color: '#333',
        fontWeight: '500',
    },

    optionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 6,
        borderRadius: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#e0e0e0',
    },

    optionRowSelected: {
        backgroundColor: '#e6fffa',
    },

    optionText: {
        fontSize: 14,
        color: '#333',
    },

    optionCheck: {
        marginLeft: 'auto',
    },

    confirmButton: {
        backgroundColor: 'black',
        padding: 10,  
        marginHorizontal: 4,
        marginBottom: 10,
        marginTop: 20,
        alignItems: 'center',
    },
});
export default styles;