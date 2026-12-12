import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import Header from '../../components/Header';
import { PASSENGER_SETTINGS_STORAGE_KEY } from '../../services/passengerPreferencesService';
import styles from './styles';

const DEFAULT_SETTINGS = {
  notificationsEnabled: true,
  shareTripStatus: true,
  quietRidePreferred: false,
  airConditioningPreferred: true,
};

const SettingsScreen = ({ onBack }) => {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const hydrate = async () => {
      try {
        const raw = await AsyncStorage.getItem(PASSENGER_SETTINGS_STORAGE_KEY);
        if (!mounted || !raw) return;

        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          setSettings((current) => ({ ...current, ...parsed }));
        }
      } catch {
        // no-op: usamos defaults si falla lectura
      } finally {
        if (mounted) setIsLoading(false);
      }
    };

    void hydrate();

    return () => {
      mounted = false;
    };
  }, []);

  const persistSettings = useCallback(async (nextSettings) => {
    setSettings(nextSettings);
    try {
      await AsyncStorage.setItem(PASSENGER_SETTINGS_STORAGE_KEY, JSON.stringify(nextSettings));
    } catch {
      // no-op: evita bloquear UX por almacenamiento local
    }
  }, []);

  const toggleSetting = useCallback(
    (key) => {
      const nextSettings = {
        ...settings,
        [key]: !settings[key],
      };
      void persistSettings(nextSettings);
    },
    [persistSettings, settings],
  );

  const preferencesSummary = useMemo(() => {
    const tags = [];
    if (settings.quietRidePreferred) tags.push('Viaje silencioso');
    if (settings.airConditioningPreferred) tags.push('Aire acondicionado');
    if (!tags.length) return 'Sin preferencias activas';
    return tags.join(' · ');
  }, [settings]);

  return (
    <View style={styles.container}>
      <Header title="Configuración" onBack={onBack} style={styles.header} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Preferencias</Text>
          <Text style={styles.heroTitle}>Personaliza tu experiencia en GoDeluxe</Text>
          <Text style={styles.heroSubtitle}>
            Tus cambios se guardan automáticamente y se aplican en próximos viajes.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Notificaciones</Text>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingTitle}>Avisos de viaje</Text>
              <Text style={styles.settingDescription}>Recibe alertas cuando un conductor acepte y llegue.</Text>
            </View>
            <Switch
              value={settings.notificationsEnabled}
              onValueChange={() => toggleSetting('notificationsEnabled')}
              disabled={isLoading}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingTitle}>Compartir estado del viaje</Text>
              <Text style={styles.settingDescription}>Permite compartir progreso en tiempo real con tus contactos.</Text>
            </View>
            <Switch
              value={settings.shareTripStatus}
              onValueChange={() => toggleSetting('shareTripStatus')}
              disabled={isLoading}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Preferencias de viaje</Text>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingTitle}>Viaje silencioso</Text>
              <Text style={styles.settingDescription}>Prioriza trayectos con baja conversación.</Text>
            </View>
            <Switch
              value={settings.quietRidePreferred}
              onValueChange={() => toggleSetting('quietRidePreferred')}
              disabled={isLoading}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingTitle}>Aire acondicionado</Text>
              <Text style={styles.settingDescription}>Solicita vehículos con AC cuando sea posible.</Text>
            </View>
            <Switch
              value={settings.airConditioningPreferred}
              onValueChange={() => toggleSetting('airConditioningPreferred')}
              disabled={isLoading}
            />
          </View>

          <View style={styles.preferencesCard}>
            <MaterialIcons name="tune" size={18} color="#165DCC" />
            <Text style={styles.preferencesSummary}>{preferencesSummary}</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.primaryButton} activeOpacity={0.85} onPress={onBack}>
          <Text style={styles.primaryButtonText}>Guardar y volver</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

export default SettingsScreen;
