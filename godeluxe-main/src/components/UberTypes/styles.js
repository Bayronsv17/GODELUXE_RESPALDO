import {StyleSheet} from 'react-native';

const styles = StyleSheet.create({
    contentContainer: {
        paddingBottom: 100,
        paddingHorizontal: 10,
    },

    infoSection: {
        backgroundColor: '#f5f5f5',
        padding: 15,
        marginHorizontal: 10,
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
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#e0e0e0',
    },

    optionText: {
        fontSize: 14,
        color: '#333',
    },

    confirmButton: {
        backgroundColor: 'black',
        padding: 10,  
        margin: 10,
        marginTop: 20,
        alignItems: 'center',
    },
});
export default styles;