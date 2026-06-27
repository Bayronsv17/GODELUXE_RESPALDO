import React, { memo, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Marker } from 'react-native-maps';
import IonIcons from 'react-native-vector-icons/Ionicons';
import styles from './styles';

type Coordinate = {
  latitude: number;
  longitude: number;
};

type Props = {
  coordinate: Coordinate;
};

export const UserLocationMarker = memo(({ coordinate }: Props) => {
  const [tracksView, setTracksView] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setTracksView(false), 100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Marker
      coordinate={coordinate}
      identifier="go-deluxe-user-location"
      anchor={{ x: 0.5, y: 0.9 }}
      tracksViewChanges={tracksView}
      zIndex={1000}
      flat
    >
      <View style={styles.userMarkerContainer} collapsable={false} renderToHardwareTextureAndroid>
        <View style={styles.userMarkerAuraOuter} />
        <View style={styles.userMarkerAuraInner} />

        <View style={styles.userMarkerBadge}>
          <View style={styles.userMarkerAccentDot} />
          <Text style={styles.userMarkerMonogram}>GO</Text>
          <View style={styles.userMarkerIconWrap}>
            <IonIcons name="star" size={12} color="#111111" />
          </View>
        </View>

        <View style={styles.userMarkerTail} />
        <View style={styles.userMarkerShadow} />
      </View>
    </Marker>
  );
}, (prev, next) => (
  prev.coordinate.latitude === next.coordinate.latitude &&
  prev.coordinate.longitude === next.coordinate.longitude
));

export default UserLocationMarker;
