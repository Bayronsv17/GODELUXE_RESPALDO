import React, { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Modal,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import COUNTRIES, { type CountryPrefix, DEFAULT_COUNTRY, findCountryByPrefix } from '../../utils/countryPrefixes';
import styles from './styles';

const FLAG_SOURCES: Record<string, any> = {
  MX: require('../../assets/flags/MX.png'),
  AR: require('../../assets/flags/AR.png'),
  BO: require('../../assets/flags/BO.png'),
  BR: require('../../assets/flags/BR.png'),
  CL: require('../../assets/flags/CL.png'),
  CO: require('../../assets/flags/CO.png'),
  CR: require('../../assets/flags/CR.png'),
  CU: require('../../assets/flags/CU.png'),
  DO: require('../../assets/flags/DO.png'),
  EC: require('../../assets/flags/EC.png'),
  SV: require('../../assets/flags/SV.png'),
  GT: require('../../assets/flags/GT.png'),
  HN: require('../../assets/flags/HN.png'),
  NI: require('../../assets/flags/NI.png'),
  PA: require('../../assets/flags/PA.png'),
  PY: require('../../assets/flags/PY.png'),
  PE: require('../../assets/flags/PE.png'),
  PR: require('../../assets/flags/PR.png'),
  US: require('../../assets/flags/US.png'),
  UY: require('../../assets/flags/UY.png'),
  VE: require('../../assets/flags/VE.png'),
  ES: require('../../assets/flags/ES.png'),
};

interface CountryPickerProps {
  visible: boolean;
  selected: CountryPrefix;
  onSelect: (country: CountryPrefix) => void;
  onClose: () => void;
}

const CountryPicker: React.FC<CountryPickerProps> = ({
  visible,
  selected,
  onSelect,
  onClose,
}) => {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.prefix.includes(q),
    );
  }, [search]);

  const handleSelect = useCallback(
    (country: CountryPrefix) => {
      onSelect(country);
      onClose();
      setSearch('');
    },
    [onClose, onSelect],
  );

  const handleClose = useCallback(() => {
    onClose();
    setSearch('');
  }, [onClose]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Seleccionar país</Text>
          <TouchableOpacity onPress={handleClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={styles.closeText}>Cerrar</Text>
          </TouchableOpacity>
        </View>

        <TextInput
          style={styles.searchInput}
          placeholder="Buscar..."
          placeholderTextColor="#8E8E93"
          autoCapitalize="none"
          autoCorrect={false}
          value={search}
          onChangeText={setSearch}
        />

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.code}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => {
            const isSelected = item.code === selected.code;
            return (
              <TouchableOpacity
                style={[styles.row, isSelected && styles.rowSelected]}
                onPress={() => handleSelect(item)}
                activeOpacity={0.65}
              >
                <Image source={FLAG_SOURCES[item.code]} style={styles.flag} />
                <Text style={styles.countryName}>{item.name}</Text>
                <Text style={styles.prefix}>+{item.prefix}</Text>
                {isSelected && <Text style={styles.checkmark}>✓</Text>}
              </TouchableOpacity>
            );
          }}
        />
      </View>
    </Modal>
  );
};

export default CountryPicker;
