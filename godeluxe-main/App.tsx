/**
 * App — Root component.
 *
 * Responsabilidad única: Auth gate.
 *  - isLoading → spinner hasta resolver la sesión
 *  - !isAuthenticated → flujo de autenticación (Login / Register / Confirm)
 *  - isAuthenticated → flujo principal (mapa + reserva + sidebar)
 *
 * architecture.prompt.md: Sin lógica de negocio aquí — todo delegado a
 *   useAuthSession (servicios) y useAuthStore (estado global).
 */

import React from 'react';
import { ActivityIndicator, StatusBar, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuthSession } from './src/hooks/useAuthSession';
import AuthScreen from './src/screens/Auth';
import RideBookingFlow from './src/screens/RideBookingFlow';

function App(): React.JSX.Element {
  const { isAuthenticated, isLoading } = useAuthSession();

  return (
    <GestureHandlerRootView style={appStyles.root}>
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" />

        {isLoading ? (
          /* Resolviendo sesión — spinner centrado, sin parpadeo */
          <View style={appStyles.loadingContainer}>
            <ActivityIndicator size="large" color="#1C1C1E" />
          </View>
        ) : isAuthenticated ? (
          /* Usuario autenticado → flujo completo de reserva */
          <RideBookingFlow />
        ) : (
          /* Sin sesión → flujo de autenticación */
          <AuthScreen />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const appStyles = StyleSheet.create({
  root: { flex: 1 },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
});

export default App;
