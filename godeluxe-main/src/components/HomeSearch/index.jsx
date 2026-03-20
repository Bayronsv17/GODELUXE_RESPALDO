import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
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
const HomeSearch = ({ onPress, onSelectPlace, origin, destination }) => (
    <BottomSheetScrollView
        contentContainerStyle={styles.contentContainer}
        keyboardShouldPersistTaps="handled"
    >
        {/* Buscador — abre DestinationSearch */}
        <TouchableOpacity
            style={styles.searchBox}
            onPress={onPress}
            activeOpacity={0.75}
        >
            <View style={{flexDirection: 'column'}}>
              <Text style={styles.searchText}>{destination?.displayName ?? '¿Dónde quieres ir?'}</Text>
              {origin?.displayName && (
                <Text style={[styles.searchText, {fontSize: 12, color: '#666'}]}>Desde: {origin.displayName}</Text>
              )}
            </View>
            <View style={styles.timeChip}>
                <AntDesign name="clockcircle" size={13} color="#535353" />
                <Text style={styles.timeText}>Ahora</Text>
                <MaterialIcons name="keyboard-arrow-down" size={16} color="#535353" />
            </View>
        </TouchableOpacity>

        {/* Destino reciente */}
        <TouchableOpacity
            style={styles.row}
            activeOpacity={0.7}
            onPress={() => onSelectPlace && onSelectPlace('destination', {
                latitude: 21.5045,
                longitude: -104.8970,
                displayName: 'La Santa Tepic',
                formattedAddress: 'Av. Preparatoria 45-A, Cd. del Valle',
            })}
        >
            <View style={styles.iconContainer}>
                <AntDesign name="clockcircle" size={18} color="#fff" />
            </View>
            <Text style={styles.rowText}>La Santa Tepic</Text>
        </TouchableOpacity>

        {/* Casa */}
        <TouchableOpacity
            style={styles.row}
            activeOpacity={0.7}
            onPress={() => onSelectPlace && onSelectPlace('destination', {
                latitude: 21.5039,
                longitude: -104.8945,
                displayName: 'Casa',
                formattedAddress: 'Tu dirección guardada',
            })}
        >
            <View style={[styles.iconContainer, styles.iconBlue]}>
                <Entypo name="home" size={18} color="#fff" />
            </View>
            <Text style={styles.rowText}>Casa</Text>
        </TouchableOpacity>

        {/* Rating */}
        <View style={styles.row}>
            <View style={[styles.iconContainer, styles.iconYellow]}>
                <AntDesign name="star" size={18} color="#fff" />
            </View>
            <Text style={styles.ratingText}>4.9 · 120 viajes</Text>
        </View>
    </BottomSheetScrollView>
);

export default HomeSearch;
