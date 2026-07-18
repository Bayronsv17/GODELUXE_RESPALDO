import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Animated,
    TextInput,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { T } from '../theme/typography';
import { C } from '../theme/colors';

interface Props {
    riderName?: string;
    onSubmit: (score: number, comment: string) => void;
}

export default function RatingScreen({ riderName, onSubmit }: Props) {
    const { t } = useTranslation();
    const [score, setScore] = useState(0);
    const [comment, setComment] = useState('');
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const slideAnim = useRef(new Animated.Value(40)).current;
    const { width, height } = useWindowDimensions();
    const isNarrowScreen = width < 360;
    const isCompactHeight = height < 700;
    const starSize = isNarrowScreen ? 38 : 44;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(fadeAnim, { toValue: 1, duration: 450, useNativeDriver: false }),
            Animated.spring(slideAnim, { toValue: 0, tension: 60, friction: 10, useNativeDriver: false }),
        ]).start();
    }, [fadeAnim, slideAnim]);

    const starLabel = ['', t('rating.veryBad', '¡Muy malo!'), t('rating.bad', 'Malo'), t('rating.regular', 'Regular'), t('rating.good', 'Bueno'), t('rating.excellent', '¡Excelente!')];
    const activeScore = score;

    return (
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <ScrollView
                testID="rating-scroll"
                contentContainerStyle={[
                    styles.scrollContent,
                    isNarrowScreen && styles.scrollContentNarrow,
                    isCompactHeight && styles.scrollContentCompact,
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
            <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>

                {/* Avatar placeholder */}
                <View style={styles.avatar}>
                    <Icon name="person-outline" size={40} color={C.textPrimary} />
                </View>

                <Text style={styles.title}>{t('rating.title', 'Califica a tu pasajero')}</Text>
                {riderName && <Text style={styles.riderName}>{riderName}</Text>}
                <Text style={styles.subtitle}>{t('rating.subtitle', '¿Cómo fue tu experiencia?')}</Text>

                {/* Stars */}
                <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map(i => (
                        <TouchableOpacity key={i} onPress={() => setScore(i)} activeOpacity={0.8}>
                            <Icon
                                name={i <= activeScore ? 'star' : 'star-outline'}
                                size={starSize}
                                color={i <= activeScore ? C.textPrimary : C.border}
                            />
                        </TouchableOpacity>
                    ))}
                </View>

                {activeScore > 0 && (
                    <Text style={styles.scoreLabel}>{starLabel[activeScore]}</Text>
                )}

                {/* Comment */}
                <TextInput
                    style={styles.commentInput}
                    placeholder={t('rating.commentPlaceholder', 'Comentario opcional...')}
                    placeholderTextColor="#8E8E93"
                    value={comment}
                    onChangeText={setComment}
                    multiline
                    maxLength={200}
                />

                {/* Actions */}
                <TouchableOpacity
                    style={[styles.btnPrimary, score === 0 && styles.btnDisabled]}
                    onPress={() => onSubmit(score, comment)}
                    disabled={score === 0}
                    activeOpacity={0.85}
                >
                    <Icon name="send-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.btnPrimaryText}>{t('rating.sendRating', 'Enviar calificación')}</Text>
                </TouchableOpacity>

            </Animated.View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#FFFFFF',
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: 'center',
        paddingHorizontal: 28,
        paddingVertical: 28,
    },
    scrollContentNarrow: {
        paddingHorizontal: 18,
    },
    scrollContentCompact: {
        justifyContent: 'flex-start',
        paddingVertical: 18,
    },
    content: {
        alignItems: 'center',
    },
    avatar: {
        width: 88,
        height: 88,
        borderRadius: 44,
        backgroundColor: 'rgba(28,28,30,0.05)',
        borderWidth: 1,
        borderColor: 'rgba(28,28,30,0.2)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    title: {
        color: C.textPrimary,
        ...T.h2,
        marginBottom: 6,
    },
    riderName: {
        color: C.textPrimary,
        ...T.h3,
        marginBottom: 6,
    },
    subtitle: {
        color: '#636366',
        fontSize: 14,
        marginBottom: 28,
    },
    starsRow: {
        flexDirection: 'row',
        gap: 6,
        justifyContent: 'center',
        width: '100%',
        marginBottom: 12,
    },
    scoreLabel: {
        color: C.textPrimary,
        ...T.label,
        fontSize: 15,
        marginBottom: 24,
    },
    commentInput: {
        width: '100%',
        backgroundColor: '#F9F9F9',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: '#E5E5EA',
        color: '#1C1C1E',
        fontSize: 14,
        padding: 16,
        minHeight: 80,
        textAlignVertical: 'top',
        marginBottom: 20,
        marginTop: 10,
    },
    btnPrimary: {
        width: '100%',
        backgroundColor: '#1C1C1E',
        borderRadius: 18,
        paddingVertical: 17,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginBottom: 12,
    },
    btnPrimaryText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '900',
    },
    btnDisabled: {
        backgroundColor: '#8E8E93',
    },
});
