/**
 * ActiveTripScreen — Seguimiento en tiempo real del viaje activo.
 *
 * Patrón visual estándar del proyecto:
 *   - Mapa con absoluteFillObject (capa base)
 *   - BottomSheet flotando encima
 *   - Sin contenedores intermedios
 *
 * Estados: driver_coming → driver_arrived → in_progress → completed | cancelled
 */
import React, { useRef, useMemo, useCallback, useEffect, useState } from 'react';
import {
  Animated,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Modal,
  TextInput,
  Alert,
  Share,
  Linking,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import BottomSheet, { BottomSheetScrollView, BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import IonIcons from 'react-native-vector-icons/Ionicons';
import HomeMap from '../../components/HomeMap';
import S3Image from '../../components/S3Image';
import DriverRating from '../../components/DriverRating';
import { useActiveTrip } from '../../hooks/useActiveTrip';
import { useDriverRating } from '../../hooks/useDriverRating';
import { invalidateFirstPageCache } from '../../hooks/useRecentTrips';
import {
  listDecryptedOrderMessages,
  submitPassengerFeedback,
  subscribeToOrderMessages,
  createSupportIncident,
  submitTip,
  createSavedPlace,
  type GqlSubscription,
  type Message,
  type MessageSenderRole,
} from '../../services/amplifyDataService';
import { decryptMessage, deriveKey } from '../../services/chatCryptoService';
import { getCurrentUser } from 'aws-amplify/auth';
import {
  enqueuePassengerMessage,
  retryFailedMessage,
  subscribeChatQueueEvents,
} from '../../services/chatMessagingService';
import { useRefreshStore } from '../../store/useRefreshStore';
import {
  chatStore,
  setActiveChatId,
  incrementUnread,
  incrementUnreadBy,
  resetUnread,
  setOrderMessages,
  upsertChatMessage,
  hydrateChatMessagesCache,
  type ChatMessage,
} from '../../store/useChatStore';
import type { DriverInfo } from '../../types/driver';
import activeStyles from './styles';
import { fetchUserCoordinates } from '../../services/locationService';
import { invalidateSavedPlacesCache } from '../../hooks/useSavedPlaces';
import SavePlaceModal from '../../components/SavePlaceModal';

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface Coords {
  latitude: number;
  longitude: number;
}

interface ActiveTripScreenProps {
  orderId: string;
  driver: DriverInfo;
  origin: Coords;

  destination: Coords;
  tripPrice?: number;
  onTripFinished: () => void;
  paymentIntentId?: string | null;
}

const providerFeedbackSchema = z.object({
  rating: z.number().int().min(1, 'Selecciona una calificación para continuar').max(5),
  comment: z.string().trim().max(280, 'El comentario no puede exceder 280 caracteres'),
});

type ProviderFeedbackFormData = z.infer<typeof providerFeedbackSchema>;

const FEEDBACK_STARS = [1, 2, 3, 4, 5] as const;
const TIP_PRESET_AMOUNTS = [10, 20, 50] as const;
const ACTIVE_PHASE_SEQUENCE = ['driver_coming', 'driver_arrived', 'in_progress', 'completed'] as const;
const TRUSTED_CONTACTS_KEY = 'godeluxe.trusted-contacts.v1';
const EMERGENCY_NUMBER = '911';

interface TrustedContact {
  name: string;
  phone: string;
}

const formatChatTime = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--:--';

  const hours = `${date.getHours()}`.padStart(2, '0');
  const minutes = `${date.getMinutes()}`.padStart(2, '0');
  return `${hours}:${minutes}`;
};

// ─── Config visual por fase ───────────────────────────────────────────────────

const PHASE_CONFIG = {
  driver_coming: {
    kicker: 'Conductor en camino',
    title: 'Tu conductor se acerca',
    subtitle: 'El conductor va en camino hacia tu ubicación.',
    iconName: 'car-outline',
    iconColor: '#007aff',
    iconBackgroundColor: '#007aff18',
    iconSize: 22,
    snapPoint: '42%',
  },
  driver_arrived: {
    kicker: 'Conductor llegó',
    title: '¡Tu conductor está aquí!',
    subtitle: 'Dirígete al punto de recogida.',
    iconName: 'checkmark-circle',
    iconColor: '#10b981',
    iconBackgroundColor: '#10b98118',
    iconSize: 22,
    snapPoint: '42%',
  },
  in_progress: {
    kicker: 'Viaje en curso',
    title: 'En camino al destino',
    subtitle: 'Estás viajando hacia tu destino.',
    iconName: 'navigate',
    iconColor: '#f59e0b',
    iconBackgroundColor: '#f59e0b18',
    iconSize: 22,
    snapPoint: '42%',
  },
  completed: {
    kicker: '¡Llegaste!',
    title: 'Viaje completado',
    subtitle: 'Antes de cerrar, califica al proveedor de este viaje.',
    iconName: 'star',
    iconColor: '#f59e0b',
    iconBackgroundColor: 'transparent',
    iconSize: 30,
    snapPoint: '55%',
  },
  cancelled: {
    kicker: 'Viaje cancelado',
    title: 'El viaje fue cancelado',
    subtitle: 'Puedes solicitar un nuevo viaje cuando quieras.',
    iconName: 'close-circle',
    iconColor: '#ef4444',
    iconBackgroundColor: '#ef444418',
    iconSize: 22,
    snapPoint: '42%',
  },
  error: {
    kicker: 'Error',
    title: 'Ocurrió un problema',
    subtitle: 'Intenta de nuevo en un momento.',
    iconName: 'alert-circle',
    iconColor: '#ef4444',
    iconBackgroundColor: '#ef444418',
    iconSize: 22,
    snapPoint: '42%',
  },
} as const;

// ─── Estrella de calificación (feedback del proveedor) ────────────────────────

interface RatingStarProps {
  star: number;
  filled: boolean;
  onPress: () => void;
}

const RatingStar: React.FC<RatingStarProps> = ({ star, filled, onPress }) => {
  const scaleAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.spring(scaleAnim, {
      toValue: filled ? 1.12 : 1,
      damping: 12,
      stiffness: 220,
      mass: 0.7,
      useNativeDriver: true,
    }).start();
  }, [filled, scaleAnim]);

  return (
    <TouchableOpacity
      style={activeStyles.starButton}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`Calificar con ${star} ${star === 1 ? 'estrella' : 'estrellas'}`}
    >
      <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
        <IonIcons
          name={filled ? 'star' : 'star-outline'}
          size={40}
          color={filled ? '#f59e0b' : '#c9c9ce'}
        />
      </Animated.View>
    </TouchableOpacity>
  );
};

// ─── Componente ───────────────────────────────────────────────────────────────

const ActiveTripScreen: React.FC<ActiveTripScreenProps> = ({
  orderId,
  driver,
  origin,
  destination,
  tripPrice,
  onTripFinished,
  paymentIntentId,
}) => {
  const bottomSheetRef = useRef<BottomSheet>(null);
  const chatScrollRef = useRef<ScrollView>(null);
  const progressLoopAnim = useRef(new Animated.Value(0)).current;
  const triggerRefresh = useRefreshStore((s) => s.triggerRefresh);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(
    () => chatStore.getState().messagesByOrderId[orderId] ?? [],
  );
  const [chatDraft, setChatDraft] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [chatLoadError, setChatLoadError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [passengerSenderId, setPassengerSenderId] = useState<string>('passenger');
  const [isChatWindowOpen, setIsChatWindowOpen] = useState(false);
  const [chatUnreadCount, setChatUnreadCount] = useState<number>(
    () => chatStore.getState().unreadByOrderId[orderId] ?? 0,
  );
  const [isEmergencyModalOpen, setIsEmergencyModalOpen] = useState(false);
  const [isTipModalOpen, setIsTipModalOpen] = useState(false);
  // Mensaje del loader de transición al cerrar el viaje (cobro en curso).
  // null = sin cierre en proceso. Evita la "ventana pegada" sin feedback
  // entre propina/calificación y el regreso al inicio.
  const [closingStatus, setClosingStatus] = useState<string | null>(null);
  const [selectedTipAmount, setSelectedTipAmount] = useState<number | null>(null);
  const [customTipAmount, setCustomTipAmount] = useState('');
  const [savePlaceModalVisible, setSavePlaceModalVisible] = useState(false);
  const [isSavingPlace, setIsSavingPlace] = useState(false);
  const [savePlaceError, setSavePlaceError] = useState<string | null>(null);
  const isChatWindowOpenRef = useRef(false);
  const hasInitializedMessageIdsRef = useRef(false);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const currentUserRole: MessageSenderRole = passengerSenderId === driver.id ? 'DRIVER' : 'PASSENGER';

  useEffect(() => {
    hydrateChatMessagesCache().catch(() => {
      // Continue with in-memory state if cache hydration fails.
    });

    setChatUnreadCount(chatStore.getState().unreadByOrderId[orderId] ?? 0);
    setChatMessages(chatStore.getState().messagesByOrderId[orderId] ?? []);

    const unsubscribe = chatStore.subscribe((state) => {
      setChatUnreadCount(state.unreadByOrderId[orderId] ?? 0);
      setChatMessages(state.messagesByOrderId[orderId] ?? []);
    });

    return unsubscribe;
  }, [orderId]);

  useEffect(() => {
    getCurrentUser()
      .then((user) => {
        if (user.userId) {
          setPassengerSenderId(user.userId);
        }
      })
      .catch(() => {
        // Fallback value already set in state.
      });
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeChatQueueEvents((event) => {
      if (event.orderId !== orderId) return;

      if (event.type === 'FORBIDDEN') {
        Alert.alert('Acceso denegado', 'No tienes permisos para enviar mensajes en este viaje');
        return;
      }

      if (event.type === 'NETWORK_FAILED') {
        Alert.alert('Error de red', 'No pudimos enviar tu mensaje. Intenta nuevamente');
      }
    });

    return unsubscribe;
  }, [orderId]);

  const { phase, driverPosition, cancelTrip, isCancelling, capturePayment } = useActiveTrip({
    orderId,
    driver,
    origin,
    destination,
    paymentIntentId,
  });
  const driverRating = useDriverRating(orderId);

  const config = PHASE_CONFIG[phase];
  const snapPoints = useMemo(() => [config.snapPoint], [config.snapPoint]);
  const vehicleLabel = driver.vehicleType?.trim() || 'Tu categoría seleccionada';
  const plateLabel = driver.licensePlate?.trim() || 'Placa pendiente';
  const isChatEnabled = phase === 'driver_coming' || phase === 'driver_arrived' || phase === 'in_progress';
  // Red de seguridad: el store ya ordena por createdAt, pero reordenamos aquí
  // para que PENDING/optimistas y entrantes siempre respeten hora de envío.
  const sortedChatMessages = useMemo(
    () =>
      [...chatMessages].sort((a, b) => {
        const timeA = new Date(a.createdAt).getTime();
        const timeB = new Date(b.createdAt).getTime();
        const safeA = Number.isNaN(timeA) ? Number.POSITIVE_INFINITY : timeA;
        const safeB = Number.isNaN(timeB) ? Number.POSITIVE_INFINITY : timeB;
        if (safeA !== safeB) return safeA - safeB;
        return a.id.localeCompare(b.id);
      }),
    [chatMessages],
  );

  // Re-snap whenever the phase (and thus snap point) changes
  useEffect(() => {
    requestAnimationFrame(() => {
      bottomSheetRef.current?.snapToIndex(0);
    });
  }, [phase]);

  const refreshChatMessages = useCallback(async (options?: { showLoading?: boolean }) => {
    const showLoading = options?.showLoading ?? false;

    try {
      if (showLoading) {
        setIsChatLoading(true);
      }
      setChatLoadError(null);
      const messages = await listDecryptedOrderMessages(orderId);
      const visibleMessages: ChatMessage[] = messages.slice(-50).map((message) => ({
        id: message.id,
        senderId: message.senderId ?? 'unknown-sender',
        senderRole: message.senderRole,
        plainText: message.plaintext,
        createdAt: message.createdAt,
        status: message.senderRole === currentUserRole ? 'SENT' : undefined,
        retryCount: 0,
      }));
      const previouslySeenIds = seenMessageIdsRef.current;
      const currentIds = new Set(visibleMessages.map((message) => message.id));

      const newDriverMessagesCount = visibleMessages.filter(
        (message) =>
          !previouslySeenIds.has(message.id) &&
          message.senderRole !== currentUserRole,
      ).length;

      // Evita crecer indefinidamente y mantiene solo ids visibles recientes.
      seenMessageIdsRef.current = currentIds;
      const localQueuedMessages = (chatStore.getState().messagesByOrderId[orderId] ?? []).filter(
        (message) => message.status === 'PENDING' || message.status === 'FAILED',
      );
      const mergedById = new Map<string, ChatMessage>();
      visibleMessages.forEach((message) => {
        mergedById.set(message.id, message);
      });
      localQueuedMessages.forEach((message) => {
        mergedById.set(message.id, message);
      });
      setOrderMessages(orderId, Array.from(mergedById.values()).slice(-80));

      // La primera carga también cuenta: si el conductor ya escribió antes de
      // entrar al viaje y el chat está cerrado, debe verse el badge +n.
      if (!isChatWindowOpenRef.current && newDriverMessagesCount > 0) {
        incrementUnreadBy(orderId, newDriverMessagesCount);
      }
      hasInitializedMessageIdsRef.current = true;

      if (isChatWindowOpenRef.current) {
        resetUnread(orderId);
      }
    } catch (error) {
      console.log('[ActiveTripScreen][chat][load] error', {
        orderId,
        error,
      });
      setChatLoadError('No pudimos cargar el chat por ahora.');
    } finally {
      if (showLoading) {
        setIsChatLoading(false);
      }
    }
  }, [currentUserRole, orderId]);

  const appendIncomingMessage = useCallback((incomingMessage: Message) => {
    const key = deriveKey(orderId);
    const decryptedIncomingMessage: ChatMessage = {
      id: incomingMessage.id,
      senderId: incomingMessage.senderId ?? 'unknown-sender',
      senderRole: incomingMessage.senderRole,
      plainText: decryptMessage(incomingMessage.content, incomingMessage.iv, key),
      createdAt: incomingMessage.createdAt,
      status: incomingMessage.senderRole === currentUserRole ? 'SENT' : undefined,
      retryCount: incomingMessage.senderRole === currentUserRole ? 0 : undefined,
    };

    const wasSeen = seenMessageIdsRef.current.has(decryptedIncomingMessage.id);
    seenMessageIdsRef.current.add(decryptedIncomingMessage.id);

    upsertChatMessage(orderId, decryptedIncomingMessage);

    if (isChatWindowOpenRef.current) {
      resetUnread(orderId);
      return;
    }

    if (!wasSeen && incomingMessage.senderRole !== currentUserRole) {
      incrementUnread(orderId);
    }
  }, [currentUserRole, orderId]);

  useEffect(() => {
    isChatWindowOpenRef.current = isChatWindowOpen;

    if (!isChatEnabled) {
      setActiveChatId(null);
      return;
    }

    if (isChatWindowOpen) {
      setActiveChatId(orderId);
      resetUnread(orderId);
      return;
    }

    setActiveChatId(null);
  }, [isChatEnabled, isChatWindowOpen, orderId]);

  useEffect(() => {
    if (!isChatEnabled) return;

    refreshChatMessages({ showLoading: false }).catch(() => {
      // La sincronización inicial en background no debe interrumpir la UI.
    });

    const subscription: GqlSubscription = subscribeToOrderMessages(orderId, (incomingMessage) => {
      if (!incomingMessage) {
        refreshChatMessages({ showLoading: false }).catch(() => {
          // Fallback silencioso si el evento llegó sin payload util.
        });
        return;
      }

      appendIncomingMessage(incomingMessage);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [appendIncomingMessage, isChatEnabled, orderId, refreshChatMessages]);

  useEffect(() => {
    if (!isChatEnabled || !isChatWindowOpen) return;

    resetUnread(orderId);
    refreshChatMessages({ showLoading: chatMessages.length === 0 }).catch(() => {
      // El error de carga ya se maneja dentro de refreshChatMessages.
    });
  }, [chatMessages.length, isChatEnabled, isChatWindowOpen, orderId, refreshChatMessages]);

  useEffect(() => {
    if (isChatEnabled) return;
    setIsChatWindowOpen(false);
  }, [isChatEnabled]);

  const avatarInitial = driver.name.charAt(0).toUpperCase();
  const {
    control,
    handleSubmit,
    watch,
    setValue,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<ProviderFeedbackFormData>({
    resolver: zodResolver(providerFeedbackSchema),
    defaultValues: {
      rating: 0,
      comment: '',
    },
  });
  const selectedRating = watch('rating');
  const commentValue = watch('comment');

  const executeCancel = useCallback(async () => {
    const result = await cancelTrip();
    if (!result.success) {
      Alert.alert('No se pudo cancelar', 'No pudimos confirmar la cancelacion. Verifica tu conexion e intenta de nuevo.');
      return;
    }

    if (result.paymentOutcome === 'penalized') {
      Alert.alert(
        'Cancelación con penalidad',
        'El viaje ya había iniciado, así que se aplicó la penalidad correspondiente sobre el cobro.',
        [{ text: 'Entendido', onPress: onTripFinished }],
      );
      return;
    }

    if (result.paymentOutcome === 'pending') {
      Alert.alert(
        'Cancelación registrada',
        'El viaje ya quedó cancelado, pero la confirmación financiera todavía puede tardar unos minutos. Si no se refleja pronto, revisa el estado del pago.',
        [{ text: 'Entendido', onPress: onTripFinished }],
      );
      return;
    }

    onTripFinished();
  }, [cancelTrip, onTripFinished]);

  const handleCancel = useCallback(() => {
    Alert.alert(
      'Confirmar cancelación',
      'Si cancelas ahora, el viaje se cerrará y puede aplicar una penalidad según el avance del viaje. ¿Deseas continuar?',
      [
        { text: 'No, volver', style: 'cancel' },
        { text: 'Sí, cancelar', style: 'destructive', onPress: () => { executeCancel(); } },
      ],
    );
  }, [executeCancel]);

  const handleSelectRating = useCallback((rating: number) => {
    setValue('rating', rating, { shouldDirty: true, shouldValidate: true });
    clearErrors('rating');
    clearErrors('root');
  }, [clearErrors, setValue]);

  const handleSubmitFeedback = useCallback(async (formData: ProviderFeedbackFormData) => {
    try {
      await submitPassengerFeedback({
        orderId,
        rating: formData.rating,
        comment: formData.comment,
      });
      if (__DEV__) console.log('[feedback] saved');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      if (__DEV__) console.warn('[feedback] best-effort failed, continuing:', message);
    }
    // Feedback es best-effort — siempre abre el tip modal para no bloquear
    triggerRefresh();
    setIsTipModalOpen(true);
  }, [orderId, triggerRefresh]);

  const handleSelectTipPreset = useCallback((amount: number) => {
    setSelectedTipAmount(amount);
    setCustomTipAmount('');
  }, []);

  const handleChangeCustomTip = useCallback((value: string) => {
    const normalized = value.replace(/[^0-9]/g, '').slice(0, 4);
    setCustomTipAmount(normalized);
    setSelectedTipAmount(null);
  }, []);

  const handleConfirmTip = useCallback(async () => {
    const parsedCustomTip = Number(customTipAmount);
    const finalTipAmount = selectedTipAmount ?? (Number.isFinite(parsedCustomTip) ? parsedCustomTip : 0);

    if (!Number.isFinite(finalTipAmount) || finalTipAmount <= 0) {
      Alert.alert('Propina invalida', 'Selecciona una propina o captura un monto mayor a 0.');
      return;
    }

    setIsTipModalOpen(false);
    setClosingStatus('Procesando tu propina…');

    try {
    // 1. Save tip in DB (best-effort — may fail if schema missing tipAmount)
    try {
      await submitTip(orderId, finalTipAmount);
      triggerRefresh();
      if (__DEV__) console.log('[tip] saved:', finalTipAmount);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.warn('[tip] failed to save:', { orderId, tipAmount: finalTipAmount, error: message });
    }

    // 2. Capture payment with tip included
    const tripCents = Math.round((tripPrice ?? 0) * 100);
    const tipCents = finalTipAmount * 100;
    const totalCents = tripCents + tipCents;

    if (__DEV__) console.log('[tip] capturing payment:', { tripCents, tipCents, totalCents });

    const captureResult = await capturePayment(totalCents, tipCents);

    if (captureResult === 'success') {
      if (tipCents > 0) {
        Alert.alert('¡Gracias!', `Tu propina de $${finalTipAmount} fue añadida y cobrada.`);
      }
    } else if (captureResult === 'no_pi') {
      Alert.alert('Propina registrada', 'Tu propina se guardó pero no se pudo cobrar automáticamente. Se procesará en breve.');
    } else if (captureResult === 'already_captured') {
      if (tipCents > 0) {
        Alert.alert('Propina registrada', 'Tu propina se guardó. El cobro del viaje ya se procesó.');
      }
    } else {
      console.warn('[tip] capture failed:', captureResult);
      Alert.alert('Propina registrada', 'Tu propina se guardó pero el cobro tardará unos minutos.');
    }
    } finally {
      setClosingStatus(null);
    }

    onTripFinished();
  }, [capturePayment, customTipAmount, onTripFinished, orderId, selectedTipAmount, tripPrice, triggerRefresh]);

  const handleSkipTip = useCallback(async () => {
    setIsTipModalOpen(false);
    setClosingStatus('Cerrando tu viaje…');

    try {
    const tripCents = Math.round((tripPrice ?? 0) * 100);
    if (__DEV__) console.log('[tip] skipping tip, capturing fare:', { tripCents });

    const captureResult = await capturePayment(tripCents);

    if (captureResult !== 'success' && __DEV__) {
      console.warn('[tip] skip capture result:', captureResult);
    }
    } finally {
      setClosingStatus(null);
    }

    onTripFinished();
  }, [capturePayment, onTripFinished, tripPrice]);

  const handleConfirmSavePlace = useCallback(async (label: string) => {
    setIsSavingPlace(true);
    setSavePlaceError(null);
    try {
      const displayName = (destination as any).displayName;
      const formattedAddress = (destination as any).formattedAddress;
      await createSavedPlace({
        label: label.trim(),
        address: formattedAddress ?? displayName ?? `${destination.latitude.toFixed(5)}, ${destination.longitude.toFixed(5)}`,
        displayName: displayName ?? `${destination.latitude.toFixed(5)}, ${destination.longitude.toFixed(5)}`,
        latitude: destination.latitude,
        longitude: destination.longitude,
      });
      invalidateSavedPlacesCache();
      setSavePlaceModalVisible(false);
    } catch {
      setSavePlaceError('No se pudo guardar el lugar. Intenta de nuevo.');
    } finally {
      setIsSavingPlace(false);
    }
  }, [destination]);

  const handleSendChat = useCallback(async () => {
    const normalizedText = chatDraft.trim();
    if (!normalizedText || isSendingChat) return;

    const optimisticId = `temp-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const optimisticMessage: ChatMessage = {
      id: optimisticId,
      senderId: passengerSenderId,
      senderRole: currentUserRole,
      plainText: normalizedText,
      createdAt: new Date().toISOString(),
      status: 'PENDING',
      retryCount: 0,
    };

    upsertChatMessage(orderId, optimisticMessage);
    seenMessageIdsRef.current.add(optimisticId);
    setChatDraft('');
    setIsSendingChat(true);
    setChatError(null);

    try {
      await enqueuePassengerMessage({
        orderId,
        senderId: passengerSenderId,
        senderRole: currentUserRole,
        text: normalizedText,
        messageId: optimisticId,
      });
    } catch {
      setChatError('No pudimos enviar tu mensaje. Intenta nuevamente.');
      Alert.alert('Error de red', 'No pudimos enviar tu mensaje. Intenta nuevamente');
    } finally {
      setIsSendingChat(false);
    }
  }, [chatDraft, currentUserRole, isSendingChat, orderId, passengerSenderId]);

  const handleRetryMessage = useCallback(async (message: ChatMessage) => {
    if (message.status !== 'FAILED') return;

    try {
      await retryFailedMessage(orderId, message.id, passengerSenderId, message.plainText, currentUserRole);
    } catch {
      Alert.alert('Error de red', 'No pudimos enviar tu mensaje. Intenta nuevamente');
    }
  }, [currentUserRole, orderId, passengerSenderId]);

  const handleRetryChatLoad = useCallback(() => {
    refreshChatMessages({ showLoading: true }).catch(() => {
      // El error de carga ya se maneja dentro de refreshChatMessages.
    });
  }, [refreshChatMessages]);

  const shouldShowEmergencyButton =
    phase === 'driver_coming' || phase === 'driver_arrived' || phase === 'in_progress';

  const activePhaseIndex = useMemo(() => {
    const stepIndex = ACTIVE_PHASE_SEQUENCE.indexOf(phase as typeof ACTIVE_PHASE_SEQUENCE[number]);
    return stepIndex >= 0 ? stepIndex : 0;
  }, [phase]);

  useEffect(() => {
    progressLoopAnim.setValue(0);

    if (phase === 'completed' || phase === 'cancelled' || phase === 'error') {
      return undefined;
    }

    const loop = Animated.loop(
      Animated.timing(progressLoopAnim, {
        toValue: 1,
        duration: 1800,
        useNativeDriver: true,
      }),
    );

    loop.start();

    return () => {
      loop.stop();
      progressLoopAnim.stopAnimation();
    };
  }, [phase, progressLoopAnim]);

  useEffect(() => {
    if (phase === 'completed') {
      invalidateFirstPageCache();
      triggerRefresh();
    }
  }, [phase, triggerRefresh]);

  const getTrustedContacts = useCallback(async (): Promise<TrustedContact[]> => {
    try {
      const stored = await AsyncStorage.getItem(TRUSTED_CONTACTS_KEY);
      if (!stored) return [];

      const parsed = JSON.parse(stored) as unknown;
      if (!Array.isArray(parsed)) return [];

      return parsed
        .map((contact) => ({
          name: typeof contact?.name === 'string' ? contact.name.trim() : '',
          phone: typeof contact?.phone === 'string' ? contact.phone.trim() : '',
        }))
        .filter((contact) => contact.name && contact.phone)
        .slice(0, 5);
    } catch {
      return [];
    }
  }, []);

  const buildEmergencyMessage = useCallback(async (): Promise<string> => {
    const location = await fetchUserCoordinates().catch(() => ({ coords: null }));
    const locationLink = location?.coords
      ? `https://www.google.com/maps/search/?api=1&query=${location.coords.latitude},${location.coords.longitude}`
      : null;

    const destinationLink = `https://www.google.com/maps/search/?api=1&query=${destination.latitude},${destination.longitude}`;

    return [
      'SOS: necesito ayuda inmediata.',
      `Orden: ${orderId}`,
      `Conductor: ${driver.name} (${driver.licensePlate || 'sin placas'})`,
      `Destino: ${destinationLink}`,
      locationLink ? `Ubicación actual: ${locationLink}` : null,
    ].filter(Boolean).join('\n');
  }, [destination.latitude, destination.longitude, driver.licensePlate, driver.name, orderId]);

  const handleShareEmergency = useCallback(async () => {
    const message = await buildEmergencyMessage();
    await Share.share({
      title: 'Compartir estado de emergencia',
      message,
    });
  }, [buildEmergencyMessage]);

  const handleReportEmergency = useCallback(async () => {
    const location = await fetchUserCoordinates().catch(() => ({ coords: null }));
    const locationSummary = location?.coords
      ? `${location.coords.latitude}, ${location.coords.longitude}`
      : undefined;

    const result = await createSupportIncident({
      title: 'Emergencia durante viaje activo',
      details: [
        `Orden: ${orderId}`,
        `Conductor: ${driver.name}`,
        `Vehículo: ${driver.vehicleType} ${driver.licensePlate || ''}`.trim(),
        'Evento generado desde botón de emergencia en viaje activo.',
      ].join('\n'),
      orderId,
      locationSummary,
    });

    setIsEmergencyModalOpen(false);
    Alert.alert('Reporte enviado', `Folio: ${result.ticketId}`);
  }, [driver.licensePlate, driver.name, driver.vehicleType, orderId]);

  const handleSosCall = useCallback(async () => {
    const trustedContacts = await getTrustedContacts();
    const message = await buildEmergencyMessage();

    if (trustedContacts.length) {
      const recipients = trustedContacts.map((contact) => contact.phone).join(',');
      const smsUrl = `sms:${recipients}?body=${encodeURIComponent(message)}`;
      const canOpenSms = await Linking.canOpenURL(smsUrl).catch(() => false);
      if (canOpenSms) {
        await Linking.openURL(smsUrl).catch(() => {
          Alert.alert('SMS no disponible', 'No se pudo abrir la app de mensajes.');
        });
      }
    }

    const phoneUrl = `tel:${EMERGENCY_NUMBER}`;
    const canCall = await Linking.canOpenURL(phoneUrl).catch(() => false);
    if (!canCall) {
      Alert.alert('Llamada no disponible', `Marca manualmente al ${EMERGENCY_NUMBER}.`);
      return;
    }

    setIsEmergencyModalOpen(false);
    await Linking.openURL(phoneUrl).catch(() => {
      Alert.alert('Llamada no disponible', `Marca manualmente al ${EMERGENCY_NUMBER}.`);
    });
  }, [buildEmergencyMessage, getTrustedContacts]);

  const handleEmergencyPress = useCallback(() => {
    setIsEmergencyModalOpen(true);
  }, []);

  // ── Pasos del progreso visual ─────────────────────────────────────────────
  const steps: Array<{ label: string; active: boolean; done: boolean }> = [
    {
      label: 'Conductor asignado',
      active: phase === 'driver_coming',
      done: ['driver_arrived', 'in_progress', 'completed'].includes(phase),
    },
    {
      label: 'Conductor llegó',
      active: phase === 'driver_arrived',
      done: ['in_progress', 'completed'].includes(phase),
    },
    {
      label: 'En camino',
      active: phase === 'in_progress',
      done: phase === 'completed',
    },
    {
      label: 'Completado',
      active: phase === 'completed',
      done: false,
    },
  ];

  return (
<View style={activeStyles.container}>
      {/* ── Mapa base (absoluteFillObject — patrón estándar del proyecto) ── */}
      <View style={[activeStyles.mapContainer, StyleSheet.absoluteFillObject]}>
        <HomeMap
          origin={origin as any}
          destination={destination as any}
          showRoute={phase === 'in_progress' || phase === 'completed'}
          routeStrokeColor="#007aff"
          routeStrokeWidth={5}
          routeBottomPadding={300}
          cars={[]}
          driverMarker={
            (driverPosition && phase !== 'completed' && phase !== 'cancelled'
              ? {
                  latitude: driverPosition.latitude,
                  longitude: driverPosition.longitude,
                  name: driver.name,
                  description: `${driver.vehicleType} • ${driver.licensePlate}`,
                  vehicleType: driver.vehicleType,
                  licensePlate: driver.licensePlate,
                }
              : null) as any
          }
        />
      </View>

      {shouldShowEmergencyButton && (
        <TouchableOpacity
          style={activeStyles.emergencyButton}
          onPress={handleEmergencyPress}
          activeOpacity={0.88}
        >
          <IonIcons name="warning-outline" size={18} color="#ffffff" />
          <Text style={activeStyles.emergencyButtonText}>Emergencia</Text>
        </TouchableOpacity>
      )}

      <Modal
        visible={isEmergencyModalOpen}
        animationType="fade"
        transparent
        onRequestClose={() => setIsEmergencyModalOpen(false)}
      >
        <View style={activeStyles.emergencyModalOverlay}>
          <View style={activeStyles.emergencyModalCard}>
            <View style={activeStyles.emergencyModalHeader}>
              <View style={activeStyles.emergencyModalIconWrap}>
                <IonIcons name="warning-outline" size={22} color="#ffffff" />
              </View>
              <Text style={activeStyles.emergencyModalTitle}>Centro de emergencia</Text>
              <Text style={activeStyles.emergencyModalSubtitle}>
                Elige una acción inmediata para este viaje activo.
              </Text>
            </View>

            <TouchableOpacity
              style={[activeStyles.emergencyModalAction, activeStyles.emergencyModalActionDanger]}
              activeOpacity={0.86}
              onPress={() => {
                handleSosCall().catch(() => {
                  Alert.alert('No se pudo activar SOS', 'Inténtalo de nuevo en unos segundos.');
                });
              }}
            >
              <IonIcons name="call-outline" size={20} color="#ffffff" />
              <Text style={activeStyles.emergencyModalActionDangerText}>Activar SOS 911</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={activeStyles.emergencyModalAction}
              activeOpacity={0.86}
              onPress={() => {
                handleShareEmergency().catch(() => {
                  Alert.alert('No se pudo compartir', 'Inténtalo de nuevo en unos segundos.');
                });
              }}
            >
              <IonIcons name="share-social-outline" size={20} color="#111111" />
              <Text style={activeStyles.emergencyModalActionText}>Compartir viaje</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={activeStyles.emergencyModalAction}
              activeOpacity={0.86}
              onPress={() => {
                handleReportEmergency().catch(() => {
                  Alert.alert('No se pudo reportar', 'Inténtalo de nuevo en unos segundos.');
                });
              }}
            >
              <IonIcons name="flag-outline" size={20} color="#111111" />
              <Text style={activeStyles.emergencyModalActionText}>Reportar incidente</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={activeStyles.emergencyModalCancelButton}
              activeOpacity={0.86}
              onPress={() => setIsEmergencyModalOpen(false)}
            >
              <Text style={activeStyles.emergencyModalCancelText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ── BottomSheet flotando sobre el mapa ─────────────────────────── */}
      <BottomSheet
        ref={bottomSheetRef}
        snapPoints={snapPoints}
        index={0}
        enablePanDownToClose={false}
        style={activeStyles.bottomSheet}
        handleIndicatorStyle={activeStyles.indicator}
        backgroundStyle={activeStyles.sheetBackground}
        animateOnMount
      >
        <BottomSheetScrollView contentContainerStyle={activeStyles.contentContainer}>
          {/* ── Header de fase ─────────────────────────────────────────── */}
          <View style={activeStyles.phaseHeader}>
            <View style={[activeStyles.phaseIconWrap, { backgroundColor: config.iconBackgroundColor }]}>
              <IonIcons name={config.iconName} size={config.iconSize} color={config.iconColor} />
            </View>
            <View style={activeStyles.phaseHeaderText}>
              <Text style={activeStyles.phaseKicker}>{config.kicker}</Text>
              <Text style={activeStyles.phaseTitle}>{config.title}</Text>
              <Text style={activeStyles.phaseSubtitle}>{config.subtitle}</Text>
            </View>
          </View>

          {/* ── Barra de progreso por fases ───────────────────────────── */}
          {phase !== 'cancelled' && phase !== 'error' && (
            <View style={activeStyles.stepsRow}>
              {steps.map((step, i) => (
                <React.Fragment key={step.label}>
                  <View style={activeStyles.stepItem}>
                    <View
                      style={[
                        activeStyles.stepDot,
                        step.done  && activeStyles.stepDotDone,
                        step.active  && activeStyles.stepDotActive,
                      ]}
                    >
                      {step.done && (
                        <IonIcons name="checkmark" size={10} color="#fff" />
                      )}
                      {step.active && !step.done && (
                        <View style={activeStyles.stepDotPulse} />
                      )}
                    </View>
                    <Text
                      style={[
                        activeStyles.stepLabel,
                        (step.active || step.done)  && activeStyles.stepLabelActive,
                      ]}
                      numberOfLines={1}
                    >
                      {step.label}
                    </Text>
                  </View>
                  {i < steps.length - 1 && (
                    <View style={activeStyles.stepLineTrack}>
                      {i < activePhaseIndex && <View style={activeStyles.stepLineFillDone} />}
                      {i === activePhaseIndex && phase !== 'completed' && (
                        <Animated.View
                          style={[
                            activeStyles.stepLineFillIndeterminate,
                            {
                              transform: [
                                {
                                  translateX: progressLoopAnim.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [-56, 132],
                                  }),
                                },
                              ],
                            },
                          ]}
                        />
                      )}
                    </View>
                  )}
                </React.Fragment>
              ))}
            </View>
          )}

          {/* ── Card del conductor ────────────────────────────────────── */}
          <View style={activeStyles.driverCard}>
            <View style={activeStyles.driverRow}>
              <View style={activeStyles.driverAvatar}>
                <S3Image
                  path={driver.profilePhotoUri}
                  style={activeStyles.driverAvatarImage}
                  accessibilityLabel={`Foto de ${driver.name}`}
                  fallback={<Text style={activeStyles.avatarInitial}>{avatarInitial}</Text>}
                />
              </View>
              <View style={activeStyles.driverInfo}>
                <Text style={activeStyles.driverName}>{driver.name}</Text>
                <Text style={activeStyles.driverVehicle}>
                  Llegando en {vehicleLabel}
                </Text>
                <Text style={activeStyles.driverVehicle}>
                  {vehicleLabel} · {plateLabel}
                </Text>
                <DriverRating
                  status={driverRating.status}
                  rating={driverRating.rating}
                  ratingCount={driverRating.ratingCount}
                />
              </View>
              {(phase === 'driver_coming' || phase === 'driver_arrived') && driver.eta != null && (
                <View style={activeStyles.etaBadge}>
                  <Text style={activeStyles.etaValue}>{driver.eta}</Text>
                  <Text style={activeStyles.etaUnit}>MIN</Text>
                </View>
              )}
            </View>

            {tripPrice != null && (
              <View style={activeStyles.fareRow}>
                <Text style={activeStyles.fareLabel}>Tarifa acordada</Text>
                <Text style={activeStyles.fareValue}>${tripPrice}</Text>
              </View>
            )}
          </View>

          {isChatEnabled && (
            <TouchableOpacity
              style={activeStyles.chatLaunchButton}
              onPress={() => setIsChatWindowOpen(true)}
              activeOpacity={0.85}
            >
              <IonIcons name="chatbubble-ellipses-outline" size={18} color="#111111" />
              <Text style={activeStyles.chatLaunchText}>Abrir chat seguro</Text>
              {chatUnreadCount > 0 && (
                <View style={activeStyles.chatUnreadBadge}>
                  <Text style={activeStyles.chatUnreadBadgeText}>{chatUnreadCount > 99 ? '99+' : `+${chatUnreadCount}`}</Text>
                </View>
              )}
            </TouchableOpacity>
          )}

          {/* ── Acciones ─────────────────────────────────────────────── */}
          {phase === 'completed' ? (
            <>
              <View style={activeStyles.feedbackCard}>
                <Text style={[activeStyles.feedbackTitle, activeStyles.centerText]}>
                  Califica a tu proveedor
                </Text>
                <Text style={[activeStyles.feedbackSubtitle, activeStyles.centerText]}>
                  La calificación es obligatoria. El comentario es opcional.
                </Text>

                <Text style={[activeStyles.feedbackLabel, activeStyles.centerText]}>
                  Tu calificación
                </Text>
                <View style={activeStyles.starsRow}>
                  {FEEDBACK_STARS.map((star) => (
                    <RatingStar
                      key={star}
                      star={star}
                      filled={star <= selectedRating}
                      onPress={() => handleSelectRating(star)}
                    />
                  ))}
                </View>
                <Text
                  style={[
                    activeStyles.ratingSelectionText,
                    selectedRating > 0 && activeStyles.ratingSelectionTextActive,
                  ]}
                >
                  {selectedRating > 0
                    ? `${selectedRating} de 5 estrellas`
                    : 'Selecciona una cantidad de estrellas'}
                </Text>
                {errors.rating && (
                  <Text style={[activeStyles.feedbackErrorText, activeStyles.centerText]}>
                    {errors.rating.message}
                  </Text>
                )}

                <Text style={activeStyles.feedbackLabel}>Comentario</Text>
                <Controller
                  control={control}
                  name="comment"
                  render={({ field: { onBlur, onChange, value } }) => (
                    <BottomSheetTextInput
                      style={[activeStyles.commentInput, errors.comment && activeStyles.commentInputError]}
                      placeholder="Cuéntanos cómo fue tu experiencia"
                      placeholderTextColor="#8e8e93"
                      multiline
                      maxLength={280}
                      textAlignVertical="top"
                      onBlur={onBlur}
                      onChangeText={(text) => {
                        clearErrors('root');
                        onChange(text);
                      }}
                      value={value}
                    />
                  )}
                />
                <View style={activeStyles.commentMetaRow}>
                  <Text style={activeStyles.commentHint}>Opcional</Text>
                  <Text style={activeStyles.commentCounter}>{commentValue.length}/280</Text>
                </View>
                {errors.comment && (
                  <Text style={activeStyles.feedbackErrorText}>{errors.comment.message}</Text>
                )}
                {errors.root && (
                  <Text style={activeStyles.feedbackErrorText}>{errors.root.message}</Text>
                )}

                <TouchableOpacity
                  style={[activeStyles.primaryButton, isSubmitting && activeStyles.primaryButtonDisabled]}
                  onPress={handleSubmit(handleSubmitFeedback)}
                  disabled={isSubmitting}
                  activeOpacity={0.8}
                >
                  {isSubmitting ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={activeStyles.primaryButtonText}>Enviar calificación</Text>
                  )}
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={activeStyles.secondaryButton}
                onPress={() => setSavePlaceModalVisible(true)}
                activeOpacity={0.8}
              >
                <IonIcons name="bookmark-outline" size={18} color="#1c1c1c" style={activeStyles.secondaryButtonIcon} />
                <Text style={activeStyles.secondaryButtonText}>Guardar destino</Text>
              </TouchableOpacity>
            </>
          ) : phase === 'cancelled' ? (
            <TouchableOpacity
              style={activeStyles.primaryButton}
              onPress={onTripFinished}
              activeOpacity={0.8}
            >
              <Text style={activeStyles.primaryButtonText}>Solicitar otro viaje</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={activeStyles.cancelButton}
              onPress={handleCancel}
              disabled={isCancelling}
              activeOpacity={0.8}
            >
              {isCancelling ? (
                <ActivityIndicator size="small" color="#ef4444" />
              ) : (
                <Text style={activeStyles.cancelButtonText}>Cancelar viaje</Text>
              )}
            </TouchableOpacity>
          )}
        </BottomSheetScrollView>
      </BottomSheet>

      <Modal
        visible={isChatWindowOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setIsChatWindowOpen(false)}
      >
        <View style={activeStyles.chatModalOverlay}>
          <View style={activeStyles.chatModalCard}>
            <View style={activeStyles.chatModalHeader}>
              <View>
                <Text style={activeStyles.chatTitle}>Chat seguro del viaje</Text>
                <Text style={activeStyles.chatSubtitle}>Los mensajes se cifran entre pasajero y conductor.</Text>
              </View>
              <TouchableOpacity
                style={activeStyles.chatCloseButton}
                onPress={() => setIsChatWindowOpen(false)}
                activeOpacity={0.8}
              >
                <IonIcons name="close" size={20} color="#111111" />
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={chatScrollRef}
              style={activeStyles.chatMessagesWrap}
              showsVerticalScrollIndicator={false}
              onContentSizeChange={() => {
                chatScrollRef.current?.scrollToEnd({ animated: true });
              }}
            >
              {isChatLoading ? (
                <View style={activeStyles.chatLoadingRow}>
                  <ActivityIndicator size="small" color="#6e6e73" />
                  <Text style={activeStyles.chatMutedText}>Cargando mensajes...</Text>
                </View>
              ) : chatLoadError && chatMessages.length === 0 ? (
                <View style={activeStyles.chatRetryWrap}>
                  <Text style={activeStyles.feedbackErrorText}>{chatLoadError}</Text>
                  <TouchableOpacity
                    style={activeStyles.chatRetryButton}
                    onPress={handleRetryChatLoad}
                    activeOpacity={0.85}
                  >
                    <Text style={activeStyles.chatRetryButtonText}>Reintentar</Text>
                  </TouchableOpacity>
                </View>
              ) : chatMessages.length === 0 ? (
                <Text style={activeStyles.chatMutedText}>Aun no hay mensajes en este viaje.</Text>
              ) : (
                <>
                  {chatLoadError ? (
                    <View style={activeStyles.chatCacheBanner}>
                      <IonIcons name="cloud-offline-outline" size={14} color="#92400E" />
                      <Text style={activeStyles.chatCacheBannerText}>Mostrando mensajes en cache</Text>
                    </View>
                  ) : null}
                  {sortedChatMessages.map((message) => {
                  const isMyMessage = message.senderRole === currentUserRole;
                  const roleLabel = isMyMessage ? 'Tú' : message.senderRole === 'DRIVER' ? 'Conductor' : 'Pasajero';
                  return (
                    <View
                      key={message.id}
                      style={[
                        activeStyles.chatBubble,
                        isMyMessage ? activeStyles.chatBubblePassenger : activeStyles.chatBubbleDriver,
                      ]}
                    >
                      <Text
                        style={[
                          activeStyles.chatRoleText,
                          isMyMessage ? activeStyles.chatRoleTextPassenger : activeStyles.chatRoleTextDriver,
                        ]}
                      >
                        {roleLabel}
                      </Text>
                      <Text
                        style={[
                          activeStyles.chatBubbleText,
                          isMyMessage ? activeStyles.chatBubbleTextPassenger : activeStyles.chatBubbleTextDriver,
                        ]}
                      >
                        {message.plainText || '[Mensaje no legible]'}
                      </Text>
                      <View style={activeStyles.chatBubbleMetaRow}>
                        <Text
                          style={[
                            activeStyles.chatBubbleTime,
                            isMyMessage ? activeStyles.chatBubbleTimePassenger : activeStyles.chatBubbleTimeDriver,
                          ]}
                        >
                          {formatChatTime(message.createdAt)}
                        </Text>
                        {isMyMessage && (
                          <View style={activeStyles.chatStatusIconWrap}>
                            {message.status === 'PENDING' && (
                              <IonIcons name="time-outline" size={12} color="#A0A0A0" />
                            )}
                            {(message.status === 'SENT' || !message.status) && (
                              <IonIcons name="checkmark-done" size={14} color="#34C759" />
                            )}
                            {message.status === 'FAILED' && (
                              <IonIcons name="alert-circle" size={14} color="#FF3B30" />
                            )}
                          </View>
                        )}
                      </View>
                      {isMyMessage && message.status === 'FAILED' && (
                        <TouchableOpacity
                          style={activeStyles.chatRetryMessageButton}
                          onPress={() => {
                            handleRetryMessage(message).catch(() => {
                              // Handled by alert in retry handler.
                            });
                          }}
                          activeOpacity={0.85}
                        >
                          <IonIcons name="refresh-outline" size={14} color="#FF3B30" />
                          <Text style={activeStyles.chatRetryMessageButtonText}>Reintentar envio</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                  })}
                </>
              )}
            </ScrollView>

            <TextInput
              style={activeStyles.chatInput}
              placeholder="Escribe un mensaje"
              placeholderTextColor="#8e8e93"
              value={chatDraft}
              onChangeText={(text) => {
                if (chatError) setChatError(null);
                setChatDraft(text);
              }}
              maxLength={240}
            />
            <View style={activeStyles.chatMetaRow}>
              <Text style={activeStyles.chatMutedText}>{chatDraft.trim().length}/240</Text>
              {chatError ? <Text style={activeStyles.feedbackErrorText}>{chatError}</Text> : null}
            </View>

            <TouchableOpacity
              style={[activeStyles.primaryButton, isSendingChat && activeStyles.primaryButtonDisabled]}
              onPress={handleSendChat}
              disabled={isSendingChat || !chatDraft.trim()}
              activeOpacity={0.8}
            >
              {isSendingChat ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={activeStyles.primaryButtonText}>Enviar mensaje</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={isTipModalOpen}
        animationType="fade"
        transparent
        onRequestClose={handleSkipTip}
      >
        <View style={activeStyles.tipModalOverlay}>
          <View style={activeStyles.tipModalCard}>
            <View style={activeStyles.tipModalHeader}>
              <View style={activeStyles.tipModalIconWrap}>
                <IonIcons name="cash-outline" size={22} color="#ffffff" />
              </View>
              <Text style={activeStyles.tipModalTitle}>Propina post-viaje</Text>
              <Text style={activeStyles.tipModalSubtitle}>
                Reconoce el servicio de tu conductor con una propina.
              </Text>
            </View>

            <View style={activeStyles.tipPresetRow}>
              {TIP_PRESET_AMOUNTS.map((amount) => {
                const isSelected = selectedTipAmount === amount;

                return (
                  <TouchableOpacity
                    key={amount}
                    style={[activeStyles.tipPresetButton, isSelected && activeStyles.tipPresetButtonSelected]}
                    activeOpacity={0.86}
                    onPress={() => handleSelectTipPreset(amount)}
                  >
                    <Text
                      style={[
                        activeStyles.tipPresetButtonText,
                        isSelected && activeStyles.tipPresetButtonTextSelected,
                      ]}
                    >
                      ${amount}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={activeStyles.tipCustomLabel}>Otro monto</Text>
            <TextInput
              style={activeStyles.tipCustomInput}
              keyboardType="number-pad"
              placeholder="Ej. 35"
              placeholderTextColor="#9ca3af"
              value={customTipAmount}
              onChangeText={handleChangeCustomTip}
              maxLength={4}
            />

            <TouchableOpacity
              style={activeStyles.tipConfirmButton}
              activeOpacity={0.86}
              onPress={handleConfirmTip}
            >
              <Text style={activeStyles.tipConfirmButtonText}>Confirmar propina</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={activeStyles.tipSkipButton}
              activeOpacity={0.86}
              onPress={handleSkipTip}
            >
              <Text style={activeStyles.tipSkipButtonText}>Omitir por ahora</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <SavePlaceModal
        visible={savePlaceModalVisible}
        defaultLabel={
          ((destination as any).displayName as string)
            ?? `${destination.latitude.toFixed(5)}, ${destination.longitude.toFixed(5)}`
        }
        address={
          ((destination as any).formattedAddress as string)
            ?? `${destination.latitude.toFixed(5)}, ${destination.longitude.toFixed(5)}`
        }
        isSaving={isSavingPlace}
        saveError={savePlaceError}
        onConfirm={handleConfirmSavePlace}
        onClose={() => { setSavePlaceModalVisible(false); setSavePlaceError(null); }}
      />

      {/* Loader de transición: cubre el cobro final hasta volver al inicio */}
      <Modal
        visible={closingStatus != null}
        animationType="fade"
        transparent
      >
        <View style={activeStyles.closingOverlay}>
          <View style={activeStyles.closingCard}>
            <ActivityIndicator size="large" color="#ffffff" />
            <Text style={activeStyles.closingText}>{closingStatus ?? 'Cerrando tu viaje…'}</Text>
          </View>
        </View>
      </Modal>
    </View>
  );
};

export default ActiveTripScreen;
