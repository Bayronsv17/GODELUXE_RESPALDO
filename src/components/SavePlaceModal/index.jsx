import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import styles from './styles';

const SavePlaceModal = ({
  visible,
  defaultLabel,
  address,
  isSaving,
  saveError,
  onConfirm,
  onClose,
}) => {
  const [label, setLabel] = useState(defaultLabel);
  const inputRef = useRef(null);

  useEffect(() => {
    if (visible) {
      setLabel(defaultLabel);
      setTimeout(() => inputRef.current?.focus(), 200);
    }
  }, [visible, defaultLabel]);

  const handleConfirm = useCallback(() => {
    onConfirm(label.trim() || defaultLabel);
  }, [label, defaultLabel, onConfirm]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>Guardar este destino</Text>
          <Text style={styles.subtitle} numberOfLines={2}>{address}</Text>

          <Text style={styles.inputLabel}>Nombre del lugar</Text>
          <TextInput
            ref={inputRef}
            style={styles.input}
            value={label}
            onChangeText={setLabel}
            placeholder="Casa, Trabajo, etc."
            placeholderTextColor="#9CA3AF"
            autoCorrect={false}
            editable={!isSaving}
            returnKeyType="done"
            onSubmitEditing={handleConfirm}
          />

          {!!saveError && (
            <Text style={styles.errorText}>{saveError}</Text>
          )}

          <TouchableOpacity
            style={[styles.btnPrimary, isSaving && styles.btnPrimaryDisabled]}
            onPress={handleConfirm}
            disabled={isSaving}
            activeOpacity={0.82}
          >
            {isSaving ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.btnPrimaryText}>Guardar</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.btnSecondary}
            onPress={onClose}
            disabled={isSaving}
            activeOpacity={0.75}
          >
            <Text style={styles.btnSecondaryText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

export default SavePlaceModal;
