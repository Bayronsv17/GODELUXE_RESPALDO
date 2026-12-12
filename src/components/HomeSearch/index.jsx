import React from 'react';
import { View, Text, TouchableOpacity, Animated, Easing } from 'react-native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import AntDesign from 'react-native-vector-icons/AntDesign';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import Entypo from 'react-native-vector-icons/Entypo';
import styles from './styles';

/**
 * Contenido del BottomSheet de la pantalla principal.
 * Patrón idéntico a UberTypes: contenido puro, sin lógica de sheet.
 * HomeScreen es quien monta y gestiona el BottomSheet.
 *
 * @param {{ onPress: () => void }} props
 */
const HomeSearch = ({
    onPress,
    onSelectPlace,
    origin,
    destination,
    recentDestination,
    homeShortcut,
    profileSummary,
}) => {
    const entryAnim = React.useRef(new Animated.Value(0)).current;

    React.useEffect(() => {
        Animated.timing(entryAnim, {
            toValue: 1,
            duration: 380,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [entryAnim]);

    const greetingText = profileSummary?.toLowerCase().includes('hola')
        ? profileSummary
        : `Hola${profileSummary ? `, ${profileSummary}` : ''}`;

    const containerAnimStyle = {
        opacity: entryAnim,
        transform: [
            {
                translateY: entryAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [14, 0],
                }),
            },
        ],
    };

    return (
        <BottomSheetScrollView
            contentContainerStyle={styles.contentContainer}
            keyboardShouldPersistTaps="handled"
        >
            <Animated.View style={containerAnimStyle}>
                <View style={styles.heroCard}>
                    <View style={styles.heroDecorA} />
                    <View style={styles.heroDecorB} />
                    <Text style={styles.heroKicker}>GO DELUXE</Text>
                    <Text style={styles.heroTitle}>Tu ciudad, en movimiento</Text>
                    <Text style={styles.heroSubtitle}>{greetingText}</Text>

                    <View style={styles.liveRow}>
                        <View style={styles.liveDot} />
                        <Text style={styles.liveText}>Conductores activos cerca de ti</Text>
                    </View>
                </View>

                <TouchableOpacity
                    style={styles.searchBox}
                    onPress={onPress}
                    activeOpacity={0.82}
                >
                    <View style={styles.searchMainCopy}>
                        <Text style={styles.searchLabel}>Destino</Text>
                        <Text style={styles.searchText} numberOfLines={1}>
                            {destination?.displayName ?? '¿Dónde quieres ir hoy?'}
                        </Text>
                        <Text style={styles.searchOrigin} numberOfLines={1}>
                            {origin?.displayName ? `Desde: ${origin.displayName}` : 'Usando ubicación actual'}
                        </Text>
                    </View>
                    <View style={styles.timeChip}>
                        <AntDesign name="clockcircle" size={13} color="#5d5d5d" />
                        <Text style={styles.timeText}>Ahora</Text>
                        <MaterialIcons name="keyboard-arrow-down" size={16} color="#5d5d5d" />
                    </View>
                </TouchableOpacity>

                <View style={styles.quickHeaderRow}>
                    <Text style={styles.quickTitle}>Accesos rápidos</Text>
                    <Text style={styles.quickHint}>1 toque</Text>
                </View>

                <View style={styles.quickGrid}>
                    <TouchableOpacity
                        style={[styles.quickCard, !recentDestination && styles.quickCardDisabled]}
                        activeOpacity={0.8}
                        disabled={!recentDestination}
                        onPress={() => {
                            if (!recentDestination || !onSelectPlace) return;
                            onSelectPlace('destination', recentDestination);
                        }}
                    >
                        <View style={[styles.iconContainer, styles.iconGray]}>
                            <AntDesign name="clockcircle" size={16} color="#fff" />
                        </View>
                        <Text style={styles.quickCardTitle}>Último destino</Text>
                        <Text style={styles.quickCardText} numberOfLines={2}>
                            {recentDestination?.displayName ?? 'Sin viajes recientes'}
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.quickCard, !homeShortcut && styles.quickCardDisabled]}
                        activeOpacity={0.8}
                        disabled={!homeShortcut}
                        onPress={() => {
                            if (!homeShortcut || !onSelectPlace) return;
                            onSelectPlace('origin', homeShortcut);
                        }}
                    >
                        <View style={[styles.iconContainer, styles.iconBlue]}>
                            <Entypo name="home" size={16} color="#fff" />
                        </View>
                        <Text style={styles.quickCardTitle}>Mi punto base</Text>
                        <Text style={styles.quickCardText} numberOfLines={2}>
                            {homeShortcut?.displayName ?? 'Ubicación no disponible'}
                        </Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.performanceCard}>
                    <View style={[styles.iconContainer, styles.iconYellow]}>
                        <AntDesign name="star" size={16} color="#fff" />
                    </View>
                    <View style={styles.performanceTextWrap}>
                        <Text style={styles.performanceLabel}>Tu historial</Text>
                        <Text style={styles.performanceValue}>{profileSummary ?? 'Sin datos de viajes'}</Text>
                    </View>
                </View>
            </Animated.View>
        </BottomSheetScrollView>
    );
};

export default HomeSearch;
