import React, { useCallback, useRef, useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import AnalyticsDashboardScreen from '../screens/AnalyticsDashboardScreen';
import ChatScreen from '../screens/ChatScreen';
import HomeScreen from '../screens/HomeScreen';
import InboxScreen from '../screens/InboxScreen';
import OnboardingScreen from '../screens/OnboardingScreen';
import type { OnboardingExitReason } from '../types';
import ProfileScreen from '../screens/ProfileScreen';
import WalletScreen from '../screens/WalletScreen';
import { DrawerMenu } from '../components/DrawerMenu';
import { DriverAccount } from '../types';
import { AuthSessionUser } from '../types/auth';
import { Order } from '../types/order';
import { DriverRouteId, useDriverNavigationState } from '../hooks/useDriverNavigationState';

interface Props {
  activeOrder: Order | null;
  authUser: AuthSessionUser;
  driverAccount: DriverAccount;
  hasOnboarding: boolean;
  onDeleteAccount: () => void;
  onExitOnboarding: (reason: OnboardingExitReason) => void;
  onSignOut: () => void;
}

export function DriverShell({
  activeOrder,
  authUser,
  driverAccount,
  hasOnboarding,
  onDeleteAccount,
  onExitOnboarding,
  onSignOut,
}: Props) {
  const {
    activeRouteId,
    closeDrawer,
    closeOverlay,
    isDrawerOpen,
    navigate,
    openDrawer,
    overlay,
  } = useDriverNavigationState();
  const [closingOverlayRoute, setClosingOverlayRoute] = useState<DriverRouteId | null>(null);

  const requestCloseOverlay = useCallback(() => {
    if (activeRouteId === 'home') return;
    setClosingOverlayRoute(activeRouteId);
  }, [activeRouteId]);

  const handleOverlayClosed = useCallback(() => {
    setClosingOverlayRoute(null);
    closeOverlay();
  }, [closeOverlay]);

  const handleApprovalGuideExit = useCallback((reason: OnboardingExitReason) => {
    if (reason === 'completed') navigate('wallet');
    onExitOnboarding(reason);
  }, [navigate, onExitOnboarding]);

  if (hasOnboarding) {
    return (
      <OnboardingScreen
        mode="approval"
        driverFirstName={driverAccount.firstName}
        onExit={handleApprovalGuideExit}
      />
    );
  }

  return (
    <View style={styles.container}>
      <HomeScreen onSwitchAccount={onSignOut} onOpenDrawer={openDrawer} onOpenWallet={() => navigate('wallet')} />

      {(overlay.showWallet || closingOverlayRoute === 'wallet') && (
        <ScreenOverlay
          closing={closingOverlayRoute === 'wallet'}
          onClosed={handleOverlayClosed}
        >
          <WalletScreen onClose={requestCloseOverlay} driverToken={authUser.userId} />
        </ScreenOverlay>
      )}

      {(overlay.showAnalytics || closingOverlayRoute === 'analytics') && (
        <ScreenOverlay
          closing={closingOverlayRoute === 'analytics'}
          onClosed={handleOverlayClosed}
        >
          <AnalyticsDashboardScreen onClose={requestCloseOverlay} />
        </ScreenOverlay>
      )}

      {(overlay.showProfile || closingOverlayRoute === 'account') && (
        <ScreenOverlay
          closing={closingOverlayRoute === 'account'}
          onClosed={handleOverlayClosed}
        >
          <ProfileScreen
            onBack={requestCloseOverlay}
            onOpenSupport={() => navigate('support')}
            onDeleteAccount={onDeleteAccount}
          />
        </ScreenOverlay>
      )}

      {(overlay.showInbox || closingOverlayRoute === 'inbox') && (
        <ScreenOverlay
          closing={closingOverlayRoute === 'inbox'}
          onClosed={handleOverlayClosed}
        >
          <InboxScreen activeOrder={activeOrder} onBack={requestCloseOverlay} />
        </ScreenOverlay>
      )}

      {(overlay.showSupport || closingOverlayRoute === 'support') && (
        <ScreenOverlay
          closing={closingOverlayRoute === 'support'}
          onClosed={handleOverlayClosed}
        >
        <ChatScreen
          orderId={`support-${authUser.userId}`}
          driver={driverAccount as any}
          onClose={requestCloseOverlay}
        />
        </ScreenOverlay>
      )}

      {(overlay.showGuide || closingOverlayRoute === 'guide') && (
        <ScreenOverlay
          closing={closingOverlayRoute === 'guide'}
          onClosed={handleOverlayClosed}
        >
          <OnboardingScreen
            mode="replay"
            driverFirstName={driverAccount.firstName}
            onExit={requestCloseOverlay}
          />
        </ScreenOverlay>
      )}

      <DrawerMenu
        isOpen={isDrawerOpen}
        activeRouteId={activeRouteId}
        driverAccount={driverAccount}
        email={authUser.email || authUser.phone || ''}
        hasActiveOrder={Boolean(activeOrder)}
        onClose={closeDrawer}
        onNavigate={navigate}
        onSignOut={onSignOut}
      />
    </View>
  );
}

function ScreenOverlay({
  children,
  closing,
  onClosed,
}: {
  children: React.ReactNode;
  closing: boolean;
  onClosed: () => void;
}) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(18)).current;

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: closing ? 0 : 1,
        duration: closing ? 150 : 180,
        easing: closing ? Easing.in(Easing.cubic) : Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'android',
      }),
      Animated.timing(translateY, {
        toValue: closing ? 16 : 0,
        duration: closing ? 150 : 180,
        easing: closing ? Easing.in(Easing.cubic) : Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'android',
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished && closing) onClosed();
    });
    return () => animation.stop();
  }, [closing, onClosed, opacity, translateY]);

  return (
    <Animated.View
      pointerEvents={closing ? 'none' : 'auto'}
      style={[
        styles.screenOverlay,
        {
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  screenOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFFFFF',
  },
});

export default DriverShell;
