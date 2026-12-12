/**
 * useAuthSession — Hook de dominio para la sesión de autenticación.
 *
 * architecture.prompt.md: Hooks separados de UI. Servicios aislados.
 *   Acceso a Amplify delegado a authService. Estado global en useAuthStore.
 *
 * performance.prompt.md: Hub listener montado una sola vez (useEffect con []).
 *   No re-suscribe ni genera renders innecesarios.
 *
 * Estrategia de carga:
 *   - Al arrancar, valida la sesión cacheada (1 round trip a Cognito).
 *   - El spinner SOLO se muestra en el primer arranque (cuando no sabemos
 *     si hay sesión). En visitas subsecuentes, Amplify resuelve la sesión
 *     desde storage sin red.
 *   - En eventos 'signedIn' del Hub, no re-llamamos getAuthenticatedUser:
 *     confíamos en que el LoginScreen / ConfirmScreen ya actualizó el store
 *     con la info del idToken (auth service optimizado).
 */

import { useEffect } from 'react';
import { Hub } from 'aws-amplify/utils';
import { getAuthenticatedUser } from '../services/authService';
import { invalidateUserIdCandidates } from '../services/amplifyDataService';
import { useAuthStore } from '../store/useAuthStore';
import type { AuthUser } from '../store/useAuthStore';
import { getStoredStripeCustomerId } from '../services/stripeCustomerStore';
import { prefetchStripePaymentMethods } from '../services/paymentIntentService';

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
      invalidateUserIdCandidates();
      const currentUser = await getAuthenticatedUser();
      if (!mounted) return;
      if (currentUser) {
        setUser(currentUser);
        // Pre-warm Stripe: precarga métodos en background para modales instantáneos
        void getStoredStripeCustomerId(currentUser.userId)
          .then((cid) => {
            if (cid) prefetchStripePaymentMethods(cid);
          })
          .catch(() => undefined);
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
        case 'tokenRefresh': {
          // Token se refrescó silenciosamente — actualizamos el store en
          // background sin bloquear la UI. Si falla, mantenemos el user
          // actual y dejamos que el siguiente uso de getAuthBearerToken
          // (que NO fuerza refresh) resuelva.
          getAuthenticatedUser()
            .then((currentUser: AuthUser | null) => {
              if (currentUser) setUser(currentUser);
            })
            .catch(() => null);
          break;
        }
        case 'signedIn': {
          invalidateUserIdCandidates();
          const currentUser: AuthUser | null = await getAuthenticatedUser();
          if (currentUser) {
            setUser(currentUser);
            void getStoredStripeCustomerId(currentUser.userId)
              .then((cid) => {
                if (cid) prefetchStripePaymentMethods(cid);
              })
              .catch(() => undefined);
          }
          break;
        }
        case 'signedOut':
          invalidateUserIdCandidates();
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
