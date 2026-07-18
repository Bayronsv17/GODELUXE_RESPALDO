import { useCallback, useMemo, useState } from 'react';

export type DriverRouteId = 'home' | 'wallet' | 'analytics' | 'inbox' | 'account' | 'earnings' | 'guide' | 'support';

export function useDriverNavigationState() {
  const [activeRouteId, setActiveRouteId] = useState<DriverRouteId>('home');
  const [isDrawerOpen, setDrawerOpen] = useState(false);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const navigate = useCallback((route: DriverRouteId) => {
    setActiveRouteId(route);
    setDrawerOpen(false);
  }, []);

  const closeOverlay = useCallback((route?: DriverRouteId) => {
    setActiveRouteId(route ?? 'home');
  }, []);

  const overlay = useMemo(() => ({
    showWallet: activeRouteId === 'wallet',
    showAnalytics: activeRouteId === 'analytics',
    showInbox: activeRouteId === 'inbox',
    showProfile: activeRouteId === 'account',
    showHistory: activeRouteId === 'earnings',
    showGuide: activeRouteId === 'guide',
    showSupport: activeRouteId === 'support',
  }), [activeRouteId]);

  return {
    activeRouteId,
    closeDrawer,
    closeOverlay,
    isDrawerOpen,
    navigate,
    openDrawer,
    overlay,
  };
}
