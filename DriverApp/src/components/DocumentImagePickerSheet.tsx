import React from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  Pressable,
  StyleSheet,
  Platform,
  ScrollView,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DocumentImageSource } from '../hooks/useDriverRegistration';

type Props = {
  visible: boolean;
  title: string;
  uri: string;
  idPrefix: string;
  onClose: () => void;
  onSelect: (source: DocumentImageSource) => Promise<void>;
};

export const isLocalDocumentImage = (uri: string) =>
  /^(file|content):\/\//i.test(uri);

export function DocumentImagePickerSheet({
  visible,
  title,
  uri,
  idPrefix,
  onClose,
  onSelect,
}: Props) {
  const insets = useSafeAreaInsets();
  const pendingSource = React.useRef<DocumentImageSource | null>(null);
  const launchPending = () => {
    const source = pendingSource.current;
    pendingSource.current = null;
    if (source) return onSelect(source);
  };
  const choose = (source: DocumentImageSource) => {
    if (pendingSource.current) return;
    pendingSource.current = source;
    onClose();
    // iOS must finish dismissing this modal before presenting the native picker.
    if (Platform.OS !== 'ios') return launchPending();
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      onDismiss={launchPending}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityLabel="Cerrar selector de fotos"
          onPress={onClose}
        />
        <View
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 20) }]}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />
          <ScrollView bounces={false} contentContainerStyle={styles.content}>
            <View style={styles.heading}>
              <View style={styles.headingText}>
                <Text style={styles.eyebrow}>AGREGAR FOTO</Text>
                <Text style={styles.title}>{title}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cerrar"
                onPress={onClose}
                hitSlop={12}
                style={styles.close}
              >
                <Icon name="close" size={23} color="#333" />
              </Pressable>
            </View>
            {isLocalDocumentImage(uri) && (
              <Image
                testID={`${idPrefix}-preview`}
                source={{ uri }}
                style={styles.preview}
                resizeMode="contain"
                accessibilityLabel={`Vista previa: ${title}`}
              />
            )}
            <View style={styles.actions}>
              <Pressable
                testID={`${idPrefix}-camera`}
                accessibilityRole="button"
                accessibilityLabel={`${title}. Tomar foto`}
                onPress={() => choose('camera')}
                style={[styles.action, styles.camera]}
              >
                <View style={styles.cameraIcon}>
                  <Icon name="camera" size={30} color="#fff" />
                </View>
                <Text style={styles.actionTitle}>Tomar foto</Text>
                <Text style={styles.actionHint}>Usar la cámara</Text>
              </Pressable>
              <Pressable
                testID={`${idPrefix}-gallery`}
                accessibilityRole="button"
                accessibilityLabel={`${title}. Elegir de galería`}
                onPress={() => choose('gallery')}
                style={styles.action}
              >
                <View style={styles.galleryIcon}>
                  <Icon name="images" size={29} color="#252525" />
                </View>
                <Text style={styles.actionTitle}>Galería</Text>
                <Text style={styles.actionHint}>Recientes y álbumes</Text>
              </Pressable>
            </View>
            <Text style={styles.hint}>
              Elige una foto nítida, completa y sin reflejos.
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,.45)',
  },
  sheet: {
    maxHeight: '90%',
    backgroundColor: '#fff',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    padding: 24,
    gap: 22,
  },
  content: { gap: 22 },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#d2d2d6',
    alignSelf: 'center',
    marginTop: -12,
  },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headingText: { flex: 1 },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 1.5,
    color: '#777',
    fontWeight: '700',
    marginBottom: 6,
  },
  title: { fontSize: 22, color: '#161616', fontWeight: '700' },
  close: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f2f2f4',
  },
  preview: {
    height: 144,
    width: '100%',
    borderRadius: 16,
    backgroundColor: '#f4f4f6',
  },
  actions: { flexDirection: 'row', gap: 12 },
  action: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 154,
    borderRadius: 22,
    backgroundColor: '#f4f4f6',
    padding: 12,
    gap: 8,
  },
  camera: { backgroundColor: '#eeeeff' },
  cameraIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: '#5856eb',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: '#e5e5e9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTitle: { fontSize: 16, color: '#171717', fontWeight: '700' },
  actionHint: { fontSize: 12, color: '#6b6b74', textAlign: 'center' },
  hint: { color: '#777', fontSize: 13, lineHeight: 19, textAlign: 'center' },
});
