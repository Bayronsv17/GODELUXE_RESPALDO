import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  ScrollView,
  Share,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import IonIcons from 'react-native-vector-icons/Ionicons';
import Header from '../../components/Header';
import { useAuthStore } from '../../store/useAuthStore';
import { readActiveTripSession } from '../../services/activeTripSessionStore';
import {
  createSupportIncident,
  getTrustedContactsSnapshot,
  listSupportIncidents,
  syncTrustedContactsSnapshot,
} from '../../services/amplifyDataService';
import { fetchUserCoordinates } from '../../services/locationService';
import styles from './styles';

const TRUSTED_CONTACTS_KEY = 'godeluxe.trusted-contacts.v1';
const EMERGENCY_NUMBER = '911';

const normalizePhone = (rawPhone) => rawPhone.replace(/[^0-9+]/g, '');

const isValidTrustedContact = (value) => {
  if (!value || typeof value !== 'object') return false;
  return Boolean(value.name?.trim() && value.phone?.trim());
};

const SecurityScreen = ({ onBack }) => {
  const user = useAuthStore((s) => s.user);
  const [trustedContacts, setTrustedContacts] = useState([]);
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [activeTripSession, setActiveTripSession] = useState(null);
  const [supportIncidents, setSupportIncidents] = useState([]);
  const [isLoadingIncidents, setIsLoadingIncidents] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const hydrateContacts = async () => {
      try {
        const storedContacts = await AsyncStorage.getItem(TRUSTED_CONTACTS_KEY);
        if (storedContacts && isMounted) {
          const parsed = JSON.parse(storedContacts);
          if (Array.isArray(parsed)) {
            setTrustedContacts(parsed.filter(isValidTrustedContact).slice(0, 5));
          }
        }

        const cloudSnapshot = await getTrustedContactsSnapshot().catch(() => null);
        if (!cloudSnapshot || !isMounted) return;

        setTrustedContacts(cloudSnapshot);
        await AsyncStorage.setItem(TRUSTED_CONTACTS_KEY, JSON.stringify(cloudSnapshot));
      } catch {
        // Keep local flow resilient if persistence fails.
      }
    };

    hydrateContacts().catch(() => {
      // Ignore bootstrap errors to keep security screen usable.
    });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    const hydrateSupportIncidents = async () => {
      setIsLoadingIncidents(true);
      try {
        const incidents = await listSupportIncidents();
        if (!isMounted) return;
        setSupportIncidents(incidents);
      } catch {
        if (isMounted) setSupportIncidents([]);
      } finally {
        if (isMounted) setIsLoadingIncidents(false);
      }
    };

    hydrateSupportIncidents().catch(() => {
      if (isMounted) setIsLoadingIncidents(false);
    });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    const hydrateActiveTrip = async () => {
      const session = await readActiveTripSession();
      if (!isMounted) return;
      setActiveTripSession(session);
    };

    hydrateActiveTrip().catch(() => {
      if (isMounted) setActiveTripSession(null);
    });

    return () => {
      isMounted = false;
    };
  }, []);

  const persistTrustedContacts = useCallback(async (contacts) => {
    await AsyncStorage.setItem(TRUSTED_CONTACTS_KEY, JSON.stringify(contacts));
  }, []);

  const syncContactsWithFallback = useCallback(async (contacts) => {
    try {
      await syncTrustedContactsSnapshot(contacts);
    } catch {
      Alert.alert(
        'Sincronizacion pendiente',
        'Se guardo localmente. Cuando haya conectividad se sincronizara en backend.',
      );
    }
  }, []);

  const buildTripShareMessage = useCallback(async () => {
    const session = await readActiveTripSession();
    const liveLocation = await fetchUserCoordinates().catch(() => ({ coords: null }));
    const liveMapsLink = liveLocation?.coords
      ? `https://www.google.com/maps/search/?api=1&query=${liveLocation.coords.latitude},${liveLocation.coords.longitude}`
      : null;

    if (!session) {
      return [
        'Estoy viajando con GoDeluxe. Te comparto mi estado por seguridad.',
        liveMapsLink ? `Mi ubicacion actual: ${liveMapsLink}` : null,
      ].filter(Boolean).join('\n');
    }

    const origin = session.origin.formattedAddress ?? session.origin.displayName ?? 'Origen no disponible';
    const destination =
      session.destination.formattedAddress ?? session.destination.displayName ?? 'Destino no disponible';
    const destinationMapsLink = `https://www.google.com/maps/search/?api=1&query=${session.destination.latitude},${session.destination.longitude}`;

    return [
      'Estoy en un viaje de GoDeluxe.',
      `Conductor: ${session.driver.name} (${session.driver.licensePlate || 'sin placas'})`,
      `De: ${origin}`,
      `A: ${destination}`,
      `Orden: ${session.orderId}`,
      `Ubicacion destino: ${destinationMapsLink}`,
      liveMapsLink ? `Ubicacion actual: ${liveMapsLink}` : null,
    ].filter(Boolean).join('\n');
  }, []);

  const handleShareTrip = useCallback(async () => {
    try {
      const session = await readActiveTripSession();
      if (!session) {
        Alert.alert('Sin viaje activo', 'Cuando tengas un viaje activo, aquí podrás compartirlo.');
        setActiveTripSession(null);
        return;
      }

      setActiveTripSession(session);
      const message = await buildTripShareMessage();
      await Share.share({
        title: 'Compartir estado de viaje',
        message,
      });
    } catch {
      Alert.alert('No se pudo compartir', 'Revisa permisos e intentalo de nuevo.');
    }
  }, [buildTripShareMessage]);

  const handleAddTrustedContact = useCallback(async () => {
    const name = newContactName.trim();
    const phone = normalizePhone(newContactPhone);

    if (!name || phone.length < 8) {
      Alert.alert('Datos incompletos', 'Agrega un nombre y un telefono valido.');
      return;
    }

    if (trustedContacts.some((contact) => contact.phone === phone)) {
      Alert.alert('Contacto existente', 'Ese telefono ya esta registrado.');
      return;
    }

    const nextContacts = [...trustedContacts, { name, phone }].slice(0, 5);
    setTrustedContacts(nextContacts);
    setNewContactName('');
    setNewContactPhone('');

    try {
      await persistTrustedContacts(nextContacts);
      await syncContactsWithFallback(nextContacts);
    } catch {
      Alert.alert('No se pudo guardar', 'Intentalo de nuevo en unos segundos.');
    }
  }, [newContactName, newContactPhone, persistTrustedContacts, syncContactsWithFallback, trustedContacts]);

  const handleRemoveTrustedContact = useCallback(async (phone) => {
    const nextContacts = trustedContacts.filter((contact) => contact.phone !== phone);
    setTrustedContacts(nextContacts);

    try {
      await persistTrustedContacts(nextContacts);
      await syncContactsWithFallback(nextContacts);
    } catch {
      Alert.alert('No se pudo eliminar', 'Intentalo de nuevo en unos segundos.');
    }
  }, [persistTrustedContacts, syncContactsWithFallback, trustedContacts]);

  const handleSendSos = useCallback(async () => {
    const shareMessage = await buildTripShareMessage();
    const emergencyText = `SOS: necesito ayuda inmediata.\n${shareMessage}`;

    const notifyTrustedContacts = async () => {
      if (!trustedContacts.length) return;

      const recipients = trustedContacts.map((contact) => contact.phone).join(',');
      const smsUrl = `sms:${recipients}?body=${encodeURIComponent(emergencyText)}`;

      const canOpenSms = await Linking.canOpenURL(smsUrl).catch(() => false);
      if (canOpenSms) {
        await Linking.openURL(smsUrl).catch(() => {
          Alert.alert('SMS no disponible', 'No se pudo abrir la app de mensajes.');
        });
      }
    };

    Alert.alert(
      'SOS',
      'Activaremos llamada al 911 y avisaremos a tus contactos de confianza.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Activar SOS',
          style: 'destructive',
          onPress: async () => {
            await notifyTrustedContacts();
            const telUrl = `tel:${EMERGENCY_NUMBER}`;
            const canCall = await Linking.canOpenURL(telUrl).catch(() => false);

            if (!canCall) {
              Alert.alert('Llamada no disponible', `Marca manualmente al ${EMERGENCY_NUMBER}.`);
              return;
            }

            await Linking.openURL(telUrl).catch(() => {
              Alert.alert('Llamada no disponible', `Marca manualmente al ${EMERGENCY_NUMBER}.`);
            });
          },
        },
      ],
    );
  }, [buildTripShareMessage, trustedContacts]);

  const handleQuickReport = useCallback(async () => {
    if (isSubmittingReport) return;

    const session = await readActiveTripSession();
    const liveLocation = await fetchUserCoordinates().catch(() => ({ coords: null }));
    const locationSummary = liveLocation?.coords
      ? `${liveLocation.coords.latitude}, ${liveLocation.coords.longitude}`
      : undefined;

    const incidentDetails = reportDetails.trim() || 'Reporte rapido enviado desde modulo de seguridad.';

    setIsSubmittingReport(true);
    try {
      const result = await createSupportIncident({
        title: 'Reporte rapido de seguridad',
        details: [
          `Usuario app: ${user?.username ?? 'Sin usuario'}`,
          session?.orderId ? `Orden: ${session.orderId}` : 'Orden no disponible',
          session?.driver?.name ? `Conductor: ${session.driver.name}` : 'Conductor no disponible',
          `Detalle usuario: ${incidentDetails}`,
        ].join('\n'),
        orderId: session?.orderId,
        locationSummary,
      });

      setReportDetails('');
      setSupportIncidents((current) => [
        {
          id: result.ticketId,
          title: 'Reporte rapido de seguridad',
          status: 'OPEN',
          details: incidentDetails,
          createdAt: new Date().toISOString(),
        },
        ...current,
      ]);
      Alert.alert('Reporte enviado', `Folio: ${result.ticketId}`);
    } catch {
      Alert.alert('No se pudo enviar', 'Intentalo de nuevo en unos segundos.');
    } finally {
      setIsSubmittingReport(false);
    }
  }, [isSubmittingReport, reportDetails, user]);

  const contactsSummary = useMemo(() => {
    if (!trustedContacts.length) return 'No tienes contactos guardados.';
    return `${trustedContacts.length} contacto(s) sincronizados`;
  }, [trustedContacts.length]);

  const activeTripSummary = useMemo(() => {
    if (!activeTripSession) {
      return {
        title: 'No hay viaje activo',
        subtitle: 'Compartir viaje se habilita automáticamente cuando haya un viaje en curso.',
      };
    }

    const destination =
      activeTripSession.destination?.displayName ??
      activeTripSession.destination?.formattedAddress ??
      'Destino';

    return {
      title: 'Viaje activo detectado',
      subtitle: `Orden ${activeTripSession.orderId} · Destino: ${destination}`,
    };
  }, [activeTripSession]);

  return (
    <View style={styles.container}>
      <Header title="Seguridad" onBack={onBack} style={styles.header} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.heroCard}>
          <Text style={styles.heroEyebrow}>Centro de seguridad</Text>
          <Text style={styles.heroTitle}>Acciones de emergencia y soporte en tiempo real</Text>
          <Text style={styles.heroSubtitle}>
            Comparte tu viaje, activa SOS y reporta incidencias con folio en backend.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Viaje activo</Text>
          <View style={styles.tripStatusCard}>
            <IonIcons
              name={activeTripSession ? 'car-outline' : 'information-circle-outline'}
              size={20}
              color={activeTripSession ? '#0F172A' : '#475569'}
            />
            <View style={styles.tripStatusTextWrap}>
              <Text style={styles.tripStatusTitle}>{activeTripSummary.title}</Text>
              <Text style={styles.tripStatusSubtitle}>{activeTripSummary.subtitle}</Text>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.actionButton, !activeTripSession && styles.actionButtonDisabled]}
            activeOpacity={0.84}
            onPress={() => {
              handleShareTrip().catch(() => {
                Alert.alert('No se pudo compartir', 'Intentalo de nuevo en unos segundos.');
              });
            }}
          >
            <IonIcons name="share-social-outline" size={20} color="#0F172A" />
            <Text style={styles.actionButtonLabel}>Compartir viaje activo</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Acciones inmediatas</Text>

          <TouchableOpacity style={styles.sosButton} activeOpacity={0.84} onPress={() => {
            handleSendSos().catch(() => {
              Alert.alert('No se pudo activar SOS', 'Intentalo de nuevo en unos segundos.');
            });
          }}>
            <IonIcons name="warning-outline" size={20} color="#FFFFFF" />
            <Text style={styles.sosButtonLabel}>Activar SOS 911</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Reporte rapido</Text>
          <TextInput
            style={styles.reportInput}
            value={reportDetails}
            onChangeText={setReportDetails}
            placeholder="Describe brevemente el incidente..."
            placeholderTextColor="#8E8E93"
            multiline
            textAlignVertical="top"
            maxLength={320}
          />

          <TouchableOpacity
            style={[styles.primaryButton, isSubmittingReport && styles.primaryButtonDisabled]}
            onPress={() => {
              handleQuickReport().catch(() => {
                Alert.alert('No se pudo enviar', 'Intentalo de nuevo en unos segundos.');
              });
            }}
            disabled={isSubmittingReport}
            activeOpacity={0.85}
          >
            <Text style={styles.primaryButtonText}>
              {isSubmittingReport ? 'Enviando...' : 'Enviar reporte al backend'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Mis reportes</Text>
          <Text style={styles.sectionSubtitle}>Consulta folios recientes y su estado actual.</Text>

          {isLoadingIncidents ? (
            <Text style={styles.reportsMutedText}>Cargando reportes...</Text>
          ) : supportIncidents.length === 0 ? (
            <View style={styles.emptyContactsCard}>
              <IonIcons name="document-text-outline" size={20} color="#64748B" />
              <Text style={styles.emptyContactsText}>Aún no has enviado reportes de seguridad.</Text>
            </View>
          ) : (
            supportIncidents.slice(0, 6).map((incident) => (
              <View key={incident.id} style={styles.reportRow}>
                <View style={styles.reportMeta}>
                  <Text style={styles.reportTitle}>{incident.title}</Text>
                  <Text style={styles.reportSubtitle}>Folio {incident.id.slice(0, 8).toUpperCase()}</Text>
                  <Text style={styles.reportDate}>{incident.createdAt ? new Date(incident.createdAt).toLocaleString('es-MX') : 'Fecha no disponible'}</Text>
                </View>
                <View style={styles.reportStatusPill}>
                  <Text style={styles.reportStatusText}>{incident.status}</Text>
                </View>
              </View>
            ))
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Contactos de confianza</Text>
          <Text style={styles.sectionSubtitle}>{contactsSummary}</Text>

          <View style={styles.contactsInfoRow}>
            <IonIcons name="shield-checkmark-outline" size={18} color="#1D4ED8" />
            <Text style={styles.contactsInfoText}>
              Se usan para avisar por SMS en SOS y se sincronizan con tu cuenta.
            </Text>
          </View>

          <View style={styles.inputsRow}>
            <TextInput
              style={styles.input}
              value={newContactName}
              onChangeText={setNewContactName}
              placeholder="Nombre"
              placeholderTextColor="#8E8E93"
              maxLength={40}
            />
            <TextInput
              style={styles.input}
              value={newContactPhone}
              onChangeText={setNewContactPhone}
              placeholder="Telefono"
              placeholderTextColor="#8E8E93"
              keyboardType="phone-pad"
              maxLength={20}
            />
          </View>

          <TouchableOpacity style={styles.secondaryButton} activeOpacity={0.85} onPress={() => {
            handleAddTrustedContact().catch(() => {
              Alert.alert('No se pudo guardar', 'Intentalo de nuevo en unos segundos.');
            });
          }}>
            <Text style={styles.secondaryButtonText}>Agregar contacto</Text>
          </TouchableOpacity>

          {!trustedContacts.length && (
            <View style={styles.emptyContactsCard}>
              <IonIcons name="people-outline" size={20} color="#64748B" />
              <Text style={styles.emptyContactsText}>
                Aún no agregas contactos de confianza.
              </Text>
            </View>
          )}

          {trustedContacts.map((contact) => (
            <View key={contact.phone} style={styles.contactRow}>
              <View style={styles.contactInfo}>
                <Text style={styles.contactName}>{contact.name}</Text>
                <Text style={styles.contactPhone}>{contact.phone}</Text>
              </View>

              <View style={styles.contactActions}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => {
                    Linking.openURL(`sms:${contact.phone}`).catch(() => {
                      Alert.alert('SMS no disponible', 'No se pudo abrir la app de mensajes.');
                    });
                  }}
                >
                  <IonIcons name="chatbubble-ellipses-outline" size={20} color="#0F172A" />
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.75}
                  style={styles.contactActionSpacing}
                  onPress={() => {
                    Linking.openURL(`tel:${contact.phone}`).catch(() => {
                      Alert.alert('Llamada no disponible', 'No se pudo iniciar la llamada.');
                    });
                  }}
                >
                  <IonIcons name="call-outline" size={20} color="#0F172A" />
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => {
                    handleRemoveTrustedContact(contact.phone).catch(() => {
                      Alert.alert('No se pudo eliminar', 'Intentalo de nuevo en unos segundos.');
                    });
                  }}
                >
                  <IonIcons name="trash-outline" size={20} color="#B42318" />
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
};

export default SecurityScreen;
