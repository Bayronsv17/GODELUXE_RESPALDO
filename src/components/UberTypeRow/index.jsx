import React from "react";
import { View, Image, Text, TouchableOpacity } from "react-native";
import styles from "./styles";
import { getMarkerIcon } from '../../utils/markerIcons';
import IonIcons from 'react-native-vector-icons/Ionicons';

const UberTypeRow = ({ type, isSelected = false, onPress, dynamicPrice, dynamicDuration }) => {
    const getImage = () => getMarkerIcon(type?.type);

    const arrivalTime = React.useMemo(() => {
        if (!dynamicDuration) return '';
        const eta = new Date(Date.now() + dynamicDuration * 60 * 1000);
        return eta.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    }, [dynamicDuration]);

    return (
    <TouchableOpacity
      style={[styles.container, isSelected && styles.containerSelected]}
      onPress={onPress}
      activeOpacity={0.7}
    >
       {/* imagen  */}
       <Image style={styles.image} source={getImage()} />
    <View style={styles.middleContainer}>
        <Text style={styles.type}>
            {type?.type}{' '}
            <IonIcons name={'person'} size={16} />
             {type?.capacity}
        </Text>
        <Text style={styles.time}>
            {arrivalTime ? `llegada a las ${arrivalTime}` : 'calculando...'}
         </Text>
     </View>

      <View style={styles.rightContainer}>
          <IonIcons name={'pricetag'} size={18} color={'#42d742'} />
        <Text style={styles.price}>
            est. ${dynamicPrice ?? type?.price}
        </Text>
     </View>
    </TouchableOpacity>
 );
};
export default UberTypeRow;