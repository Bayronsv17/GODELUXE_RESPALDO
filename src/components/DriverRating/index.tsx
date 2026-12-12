import React from 'react';
import { Text, View } from 'react-native';
import IonIcons from 'react-native-vector-icons/Ionicons';
import type { DriverRatingStatus } from '../../hooks/useDriverRating';
import styles from './styles';

interface DriverRatingProps {
  status: DriverRatingStatus;
  rating: number | null;
  ratingCount: number;
}

const formatRatingValue = (rating: number): string => Number(rating.toFixed(2)).toString();

const DriverRating: React.FC<DriverRatingProps> = ({ status, rating, ratingCount }) => {
  if (status === 'idle' || status === 'loading') {
    return null;
  }

  if (status === 'error' || (rating == null && ratingCount > 0)) {
    return (
      <View style={styles.row}>
        <IonIcons name="alert-circle-outline" size={12} color="#8e8e93" />
        <Text style={[styles.text, styles.mutedText]}>Calificación no disponible</Text>
      </View>
    );
  }

  if (rating == null) {
    return (
      <View style={styles.row}>
        <IonIcons name="star-outline" size={12} color="#f59e0b" />
        <Text style={styles.text}>Nuevo</Text>
      </View>
    );
  }

  const countLabel = ratingCount === 1 ? 'calificación' : 'calificaciones';

  return (
    <View style={styles.row}>
      <IonIcons name="star" size={12} color="#f59e0b" />
      <Text style={styles.text}>
        {`${formatRatingValue(rating)} · ${ratingCount} ${countLabel}`}
      </Text>
    </View>
  );
};

export default DriverRating;
