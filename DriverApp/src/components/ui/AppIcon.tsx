import React from 'react';
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';

interface AppIconProps {
  name: string;
  size?: number;
  color?: string;
  testID?: string;
}

/** Shared, decorative icon used by the driver surfaces. */
export const AppIcon = React.memo(function AppIcon({
  name,
  size = 20,
  color = '#1C1B1F',
  testID,
}: AppIconProps) {
  return (
    <MaterialIcon
      name={name}
      size={size}
      color={color}
      accessible={false}
      importantForAccessibility="no"
      testID={testID}
    />
  );
});
