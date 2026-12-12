import React, { memo, useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSavedPlaces } from '../../hooks/useSavedPlaces';
import styles from './styles';

const ICON_MAP = {
  home: 'home',
  work: 'work',
  gym: 'fitness-center',
  school: 'school',
};

const SavedPlaceRow = memo(({ item, onPress }) => {
  const iconName = ICON_MAP[item.icon] || 'place';

  return (
    <TouchableOpacity
      style={styles.row}
      onPress={() => onPress(item)}
      activeOpacity={0.6}
    >
      <View style={styles.iconWrap}>
        <MaterialIcons name={iconName} size={20} color="#555" />
      </View>
      <View style={styles.textWrap}>
        <Text style={styles.rowTitle} numberOfLines={1}>{item.label}</Text>
        <Text style={styles.rowSubtitle} numberOfLines={1}>
          {item.displayName ?? item.address}
        </Text>
      </View>
      <MaterialIcons name="chevron-right" size={20} color="#ccc" />
    </TouchableOpacity>
  );
});

const ListSeparator = () => <View style={styles.separator} />;

const SavedPlacesSheet = ({ visible, onClose, onSelectPlace }) => {
  const insets = useSafeAreaInsets();
  const { items, isLoading, errorMessage, reload } = useSavedPlaces({ enabled: visible });
  const hasError = !!errorMessage;

  const handleSelect = useCallback((place) => {
    onSelectPlace(place);
  }, [onSelectPlace]);

  const renderItem = useCallback(({ item }) => (
    <SavedPlaceRow item={item} onPress={handleSelect} />
  ), [handleSelect]);

  const listData = useMemo(() => items, [items]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          <View style={styles.handleArea}>
            <View style={styles.handle} />
          </View>

          <View style={styles.headerRow}>
            <Text style={styles.title}>Lugares guardados</Text>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <MaterialIcons name="close" size={18} color="#555" />
            </TouchableOpacity>
          </View>

          {isLoading && !hasError && (
            <ActivityIndicator style={styles.loader} color="#1c1c1c" />
          )}

          {hasError && (
            <View style={styles.emptyContainer}>
              <Text style={styles.errorText}>{errorMessage}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={reload} activeOpacity={0.82}>
                <Text style={styles.retryBtnText}>Reintentar</Text>
              </TouchableOpacity>
            </View>
          )}

          {!isLoading && !hasError && listData.length === 0 && (
            <View style={styles.emptyContainer}>
              <MaterialIcons
                name="star-border"
                size={64}
                color="#D1D5DB"
                style={styles.emptyIcon}
              />
              <Text style={styles.emptyTitle}>Aún no tienes lugares guardados</Text>
              <Text style={styles.emptySubtitle}>
                Tus destinos frecuentes aparecerán aquí cuando los guardes desde un viaje.
              </Text>
            </View>
          )}

          {!isLoading && !hasError && listData.length > 0 && (
            <FlatList
              data={listData}
              keyExtractor={(item) => item.id}
              renderItem={renderItem}
              ItemSeparatorComponent={ListSeparator}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.listContent}
            />
          )}
        </View>
      </View>
    </Modal>
  );
};

export default SavedPlacesSheet;
