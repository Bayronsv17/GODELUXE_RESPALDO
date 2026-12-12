import { StyleSheet } from 'react-native';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E4E4E8',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1C1C1E',
  },
  closeText: {
    fontSize: 14,
    color: '#165DCC',
    fontWeight: '600',
  },
  searchInput: {
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: '#D1D1D6',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 14,
    color: '#1C1C1E',
    backgroundColor: '#F9F9FB',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F0F0F0',
  },
  rowSelected: {
    backgroundColor: '#F4F8FF',
  },
  flag: {
    width: 28,
    height: 21,
    borderRadius: 3,
    marginRight: 10,
  },
  countryName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: '#1C1C1E',
  },
  prefix: {
    fontSize: 14,
    color: '#8E8E93',
    fontWeight: '500',
    marginRight: 6,
  },
  checkmark: {
    fontSize: 14,
    color: '#165DCC',
    fontWeight: '700',
  },
});

export default styles;
