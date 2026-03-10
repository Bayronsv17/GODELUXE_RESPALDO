import React, { useState, useRef, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Animated,
    TextInput,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

interface Props {
    riderName?: string;
    onSubmit: (score: number, comment: string) => void;
    onSkip: () => void;
}

export default function RatingScreen({ riderName, onSubmit, onSkip }: Props) {
    const [score, setScore] = useState(0);
    const [hoveredScore, setHoveredScore] = useState(0);
    const [comment, setComment] = useState('');
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const slideAnim = useRef(new Animated.Value(40)).current;

    useEffect(() => {
        Animated.parallel([
            Animated.timing(fadeAnim, { toValue: 1, duration: 450, useNativeDriver: true }),
            Animated.spring(slideAnim, { toValue: 0, tension: 60, friction: 10, useNativeDriver: true }),
        ]).start();
    }, []);

    const starLabel = ['', '¡Muy malo!', 'Malo', 'Regular', 'Bueno', '¡Excelente!'];
    const activeScore = score;

    return (
        <View style={styles.container}>
            <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>

                {/* Avatar placeholder */}
                <View style={styles.avatar}>
                    <Icon name="account" size={40} color="#F5C518" />
                </View>

                <Text style={styles.title}>Califica a tu pasajero</Text>
                {riderName && <Text style={styles.riderName}>{riderName}</Text>}
                <Text style={styles.subtitle}>¿Cómo fue tu experiencia?</Text>

                {/* Stars */}
                <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map(i => (
                        <TouchableOpacity key={i} onPress={() => setScore(i)} activeOpacity={0.8}>
                            <Icon
                                name={i <= activeScore ? 'star' : 'star-outline'}
                                size={44}
                                color={i <= activeScore ? '#F5C518' : '#2A2A2A'}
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
                    placeholder="Comentario opcional..."
                    placeholderTextColor="#3A3A3A"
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
                    <Icon name="send" size={16} color="#111" />
                    <Text style={styles.btnPrimaryText}>Enviar calificación</Text>
                </TouchableOpacity>

                <TouchableOpacity onPress={onSkip} activeOpacity={0.7} style={styles.skipBtn}>
                    <Text style={styles.skipText}>Saltar por ahora</Text>
                </TouchableOpacity>

            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#0A0A0A',
        justifyContent: 'center',
        paddingHorizontal: 28,
    },
    content: {
        alignItems: 'center',
    },
    avatar: {
        width: 88,
        height: 88,
        borderRadius: 44,
        backgroundColor: 'rgba(245,197,24,0.10)',
        borderWidth: 1,
        borderColor: 'rgba(245,197,24,0.25)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
    title: {
        color: '#FFFFFF',
        fontSize: 24,
        fontWeight: '900',
        letterSpacing: -0.5,
        marginBottom: 6,
    },
    riderName: {
        color: '#F5C518',
        fontSize: 16,
        fontWeight: '700',
        marginBottom: 6,
    },
    subtitle: {
        color: '#6B6B6B',
        fontSize: 14,
        marginBottom: 28,
    },
    starsRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 12,
    },
    scoreLabel: {
        color: '#F5C518',
        fontSize: 15,
        fontWeight: '700',
        marginBottom: 24,
    },
    commentInput: {
        width: '100%',
        backgroundColor: '#111111',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: '#2A2A2A',
        color: '#FFFFFF',
        fontSize: 14,
        padding: 16,
        minHeight: 80,
        textAlignVertical: 'top',
        marginBottom: 20,
        marginTop: 10,
    },
    btnPrimary: {
        width: '100%',
        backgroundColor: '#F5C518',
        borderRadius: 18,
        paddingVertical: 17,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginBottom: 12,
    },
    btnPrimaryText: {
        color: '#111111',
        fontSize: 16,
        fontWeight: '900',
    },
    btnDisabled: {
        opacity: 0.35,
    },
    skipBtn: {
        paddingVertical: 8,
    },
    skipText: {
        color: '#4A4A4A',
        fontSize: 13,
        fontWeight: '500',
    },
});
