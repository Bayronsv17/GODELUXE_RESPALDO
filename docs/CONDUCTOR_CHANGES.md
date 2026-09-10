# Cambios preparados para `Conductor`

Fecha: 2026-09-10

Este documento resume el conjunto de cambios del DriverApp preparado para la rama `Conductor`. No incluye archivos, configuración ni artefactos de la aplicación del pasajero.

## Aplicación móvil

- Se reforzó la configuración canónica por `.env`, Cognito y AppSync con validación explícita y sin fallback a API key.
- Se reorganizaron las capas de la aplicación: pantallas, hooks, servicios, stores, tipos y configuración tienen fronteras verificables.
- Se consolidó el flujo de sesión, onboarding, aprobación del conductor, recuperación de viajes y sincronización de viaje activo.
- Se actualizaron ofertas, claim, transiciones idempotentes, disponibilidad, ubicación, chat, soporte, SOS y recuperación offline.
- Se ajustaron inicio, navegación, drawer, barra inferior, estados online/offline, registro, resumen, calificaciones, analítica y wallet.
- Se añadieron utilidades y contratos para identidad canónica, métricas del conductor, saldo, mapeo de wallet y API del conductor.
- Se actualizaron pruebas unitarias y de arquitectura para los nuevos flujos.

## Backend y pagos

- Se añadió el backend autoritativo del conductor para viajes, ubicación, ofertas, chat, notificaciones, administración y reconciliación.
- Se añadieron funciones de liquidación Stripe, captura de viajes completados, webhook canónico, Connect y políticas IAM asociadas.
- Se mantuvieron separados CARD/STRIPE y CASH; la app móvil no acredita dinero ni captura PaymentIntents.
- Se incluyeron contratos, pruebas y documentación de despliegue para webhook, settlement, reconciliación e infraestructura AppSync.

## Limpieza aplicada

- Se excluyeron del commit entornos virtuales, `node_modules`, caches, `dist`, artefactos de verificación, paquetes temporales y evidencias generadas.
- En particular, no se sube `DriverApp/backend/.verification`, que contenía evidencia de APK y consultas del pasajero.
- Se actualizaron las reglas de `DriverApp/backend/.gitignore` para evitar que estos artefactos vuelvan a aparecer.

## Validación

- La rama objetivo es `Conductor` y el remoto objetivo es `origin/Conductor`.
- Antes del push se revisará el contenido staged para confirmar que todas las rutas pertenecen a `DriverApp` o a esta documentación del conductor.
- Se ejecutarán las pruebas y comprobaciones disponibles sin desplegar infraestructura ni generar APK.
