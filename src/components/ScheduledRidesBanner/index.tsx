import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import type { ScheduledRide } from '../../hooks/useScheduledRides';
import styles from './styles';

interface ScheduledRidesBannerProps {
  upcomingRides: ScheduledRide[];
  readyRides: ScheduledRide[];
  acceptedRides: ScheduledRide[];
  isLoading: boolean;
  onDismissRide: (orderId: string) => void;
  onConfirmReady: (ride: ScheduledRide) => void;
  onViewAcceptedTrip?: (ride: ScheduledRide) => void;
}

const CountdownTimer = ({ targetDate }: { targetDate: string }) => {
  const [remaining, setRemaining] = useState('');

  useEffect(() => {
    const tick = () => {
      const diff = Date.parse(targetDate) - Date.now();
      if (diff <= 0) {
        setRemaining('Ahora');
        return;
      }
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      if (mins >= 60) {
        const hrs = Math.floor(mins / 60);
        setRemaining(`${hrs}h ${mins % 60}m`);
      } else {
        setRemaining(`${mins}m ${secs}s`);
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [targetDate]);

  return <Text style={styles.countdown}>{remaining}</Text>;
};

const ScheduledRidesBanner: React.FC<ScheduledRidesBannerProps> = ({
  upcomingRides,
  readyRides,
  acceptedRides,
  isLoading,
  onDismissRide,
  onConfirmReady,
  onViewAcceptedTrip,
}) => {
  if (isLoading) return null;

  const firstAccepted = acceptedRides[0];
  const firstReady = readyRides[0];
  const firstUpcoming = upcomingRides[0];

  if (firstAccepted) {
    return (
      <View style={styles.banner}>
        <View style={styles.bannerRow}>
          <View style={styles.bannerIconWrap}>
            <MaterialIcons name="local-taxi" size={18} color="#fff" />
          </View>
          <Text style={styles.bannerTitle}>Conductor asignado</Text>
          <Pressable
            onPress={() => onDismissRide(firstAccepted.orderId)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <MaterialIcons name="close" size={18} color="rgba(255,255,255,0.6)" />
          </Pressable>
        </View>
        <Text style={styles.bannerSubtitle} numberOfLines={1}>
          {firstAccepted.originAddress} → {firstAccepted.destAddress}
        </Text>
        <Pressable
          style={styles.actionButton}
          onPress={() => onViewAcceptedTrip?.(firstAccepted)}
          activeOpacity={0.8}
        >
          <MaterialIcons name="navigation" size={15} color="#111" />
          <Text style={styles.actionButtonText}>Ver viaje en curso</Text>
        </Pressable>
      </View>
    );
  }

  if (firstReady) {
    return (
      <View style={styles.banner}>
        <View style={styles.bannerRow}>
          <View style={styles.bannerIconWrap}>
            <MaterialIcons name="notifications-active" size={18} color="#fff" />
          </View>
          <Text style={styles.bannerTitle}>Tu viaje está listo</Text>
          <Pressable
            onPress={() => onDismissRide(firstReady.orderId)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <MaterialIcons name="close" size={18} color="rgba(255,255,255,0.6)" />
          </Pressable>
        </View>
        <Text style={styles.bannerSubtitle} numberOfLines={1}>
          {firstReady.originAddress} → {firstReady.destAddress}
        </Text>
        <Pressable
          style={styles.actionButton}
          onPress={() => onConfirmReady(firstReady)}
          activeOpacity={0.8}
        >
          <MaterialIcons name="search" size={15} color="#111" />
          <Text style={styles.actionButtonText}>Confirmar para buscar conductor</Text>
        </Pressable>
      </View>
    );
  }

  if (firstUpcoming) {
    return (
      <View style={styles.banner}>
        <View style={styles.bannerRow}>
          <View style={styles.bannerIconWrapLight}>
            <MaterialIcons name="schedule" size={18} color="#111" />
          </View>
          <Text style={styles.bannerUpcomingTitle}>Viaje programado</Text>
          <Pressable
            onPress={() => onDismissRide(firstUpcoming.orderId)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <MaterialIcons name="close" size={18} color="#999" />
          </Pressable>
        </View>
        <View style={styles.bannerUpcomingDetails}>
          <Text style={styles.bannerRoute} numberOfLines={1}>
            {firstUpcoming.originAddress} → {firstUpcoming.destAddress}
          </Text>
          <CountdownTimer targetDate={firstUpcoming.scheduledFor} />
        </View>
      </View>
    );
  }

  return null;
};

export default ScheduledRidesBanner;
