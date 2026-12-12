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
import { StripeProvider } from '@stripe/stripe-react-native';
import { useAuthSession } from './src/hooks/useAuthSession';
import { TripInsightsProvider } from './src/providers/TripInsightsProvider';
import AuthScreen from './src/screens/Auth';
import RideBookingFlow from './src/screens/RideBookingFlow';
import { config } from './src/config/env';

function App(): React.JSX.Element {
  const { isAuthenticated, isLoading } = useAuthSession();

  return (
    <StripeProvider
      publishableKey={config.STRIPE_PUBLISHABLE_KEY}
      merchantIdentifier="merchant.com.godeluxe"
    >
      <GestureHandlerRootView style={appStyles.root}>
        <SafeAreaProvider>
          <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

        {isLoading ? (
          /* Resolviendo sesión — spinner sin logo (el splash nativo ya lo muestra) */
          <View style={appStyles.loadingContainer}>
            <ActivityIndicator size="large" color="#1C1C1E" />
          </View>
        ) : isAuthenticated ? (
          /* Usuario autenticado → flujo completo de reserva */
          <TripInsightsProvider>
            <RideBookingFlow />
          </TripInsightsProvider>
        ) : (
          /* Sin sesión → flujo de autenticación */
          <AuthScreen />
        )}
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </StripeProvider>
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
