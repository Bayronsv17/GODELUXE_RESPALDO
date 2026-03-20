/**
 * useAuthSession — Hook de dominio para la sesión de autenticación.
 *
 * architecture.prompt.md: Hooks separados de UI. Servicios aislados.
 *   Acceso a Amplify delegado a authService. Estado global en useAuthStore.
 *
 * performance.prompt.md: Hub listener montado una sola vez (useEffect con []).
 *   No re-suscribe ni genera renders innecesarios.
 */

import { useEffect } from 'react';
import { Hub } from 'aws-amplify/utils';
import { getAuthenticatedUser } from '../services/authService';
import { useAuthStore } from '../store/useAuthStore';
import type { AuthUser } from '../store/useAuthStore';

export const useAuthSession = () => {
  const setUser = useAuthStore((s) => s.setUser);
  const clearUser = useAuthStore((s) => s.clearUser);
  const setLoading = useAuthStore((s) => s.setLoading);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);
  const user = useAuthStore((s) => s.user);

  // ── Verificar sesión en el arranque ────────────────────────────────────────
  useEffect(() => {
    let mounted = true;

    const checkSession = async () => {
      setLoading(true);
      const currentUser = await getAuthenticatedUser();
      if (!mounted) return;
      if (currentUser) {
        setUser(currentUser);
      } else {
        clearUser();
      }
    };

    checkSession();

    return () => {
      mounted = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Escuchar eventos de auth de Amplify (login/logout) ────────────────────
  useEffect(() => {
    const unsubscribe = Hub.listen('auth', async ({ payload }) => {
      switch (payload.event) {
        case 'signedIn': {
          const currentUser: AuthUser | null = await getAuthenticatedUser();
          if (currentUser) setUser(currentUser);
          break;
        }
        case 'signedOut':
          clearUser();
          break;
        default:
          break;
      }
    });

    return () => unsubscribe();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { isAuthenticated, isLoading, user };
};
