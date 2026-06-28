import React, { memo, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Marker } from 'react-native-maps';
import IonIcons from 'react-native-vector-icons/Ionicons';
import styles from './styles';

type Coordinate = {
  latitude: number;
  longitude: number;
};

type RoutePointKind = 'pickup' | 'destination';

type Props = {
  coordinate: Coordinate;
  identifier: string;
  kind: RoutePointKind;
  label: string;
  title: string;
};

export const RoutePointMarker = memo(({
  coordinate,
  identifier,
  kind,
  label,
  title,
}: Props) => {
  const [tracksView, setTracksView] = useState(true);
  const isPickup = kind === 'pickup';

  useEffect(() => {
    const timer = setTimeout(() => setTracksView(false), 100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Marker
      coordinate={coordinate}
      identifier={identifier}
      title={title}
      anchor={{ x: 0.5, y: 0.92 }}
      tracksViewChanges={tracksView}
      zIndex={isPickup ? 900 : 890}
    >
      <View style={styles.routeMarkerContainer} collapsable={false} renderToHardwareTextureAndroid>
        <View
          style={[
            styles.routeMarkerHalo,
            isPickup ? styles.routeMarkerHaloPickup : styles.routeMarkerHaloDestination,
          ]}
        />

        <View
          style={[
            styles.routeMarkerBadge,
            isPickup ? styles.routeMarkerPickup : styles.routeMarkerDestination,
          ]}
        >
          <Text
            style={[
              styles.routeMarkerLabel,
              isPickup ? styles.routeMarkerPickupLabel : styles.routeMarkerDestinationLabel,
            ]}
          >
            {label}
          </Text>
          <View style={styles.routeMarkerIcon}>
            <IonIcons
              name={isPickup ? 'person' : 'flag'}
              size={10}
              color={isPickup ? '#16A34A' : '#111111'}
            />
          </View>
        </View>

        <View
          style={[
            styles.routeMarkerTail,
            isPickup ? styles.routeMarkerTailPickup : styles.routeMarkerTailDestination,
          ]}
        />
        <View style={styles.routeMarkerShadow} />
      </View>
    </Marker>
  );
}, (prev, next) => (
  prev.identifier === next.identifier &&
  prev.kind === next.kind &&
  prev.label === next.label &&
  prev.title === next.title &&
  prev.coordinate.latitude === next.coordinate.latitude &&
  prev.coordinate.longitude === next.coordinate.longitude
));

export default RoutePointMarker;
