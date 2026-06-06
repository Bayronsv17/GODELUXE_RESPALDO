# Registro Detallado de Actualizaciones - Rama `bayron_driver`

Este documento contiene el desglose técnico y funcional de todos los cambios, refactorizaciones y nuevas características integradas en la aplicación de conductor (DriverApp) y el backend desde el último commit en la rama `bayron_driver`. 

El objetivo principal de esta actualización fue **integrar la billetera de pagos con Stripe Connect**, **optimizar el rendimiento y costos de infraestructura en AWS**, y **sentar las bases para notificaciones Push en tiempo real**.

---

## 1. Integración de la Pasarela de Pagos (Stripe Connect)
Se construyó desde cero el sistema de "Billetera" (Wallet) que le permite a los conductores administrar sus ganancias de manera nativa.

### Archivos Modificados / Creados:
*   `src/screens/WalletScreen.tsx` (Nuevo)
*   `src/services/walletService.ts` (Nuevo)
*   `backend-lambdas/stripe-wallet/index.js` (Modificado)
*   `src/App.tsx` & `src/components/DrawerMenu.tsx` (Actualizados)

### Detalles Técnicos Implementados:
*   **UI/UX Premium:** Se diseñó una interfaz de Billetera con estilo oscuro y elegante, alineado con la marca "Go Deluxe". Incluye tarjetas de resumen financiero que separan el saldo **Disponible** (para retiro) del saldo **En camino** (pendiente de liquidación por Stripe).
*   **Flujo de Onboarding Nativo:** Se integró el llamado seguro a la API para generar enlaces dinámicos de `account_links` de Stripe, lo que permite al conductor completar su KYC (Conoce a tu cliente) y vincular su tarjeta de débito o cuenta bancaria sin salir del ecosistema de la app.
*   **Historial Híbrido Unificado:** Se creó una función de mapeo (`orderToWalletTransaction`) que combina las órdenes completadas de **AWS AppSync** (ingresos) con los `payouts` de **Stripe** (retiros). Todo se ordena cronológicamente (del más reciente al más antiguo) en una única lista (`FlatList`) sin fricción.
*   **Cálculo de Comisiones:** La UI ahora muestra las métricas de negocio reales, calculando en tiempo real las ganancias netas del conductor (80%) contra la tarifa de la plataforma (20% por viaje), evitando porcentajes estáticos (hardcodeados).
*   **Backend Seguro (DynamoDB):** Se actualizó el proxy lambda de Stripe (`backend-lambdas/stripe-wallet/index.js`) para que al conectar la cuenta, el `stripeAccountId` se guarde como atributo en la tabla principal de **`Provider`** de DynamoDB, vinculándose mediante el GSI `byUserId`.
*   **Limpieza de Menú Lateral (Drawer):** Se removió la opción redundante de "Ganancias" en el DrawerMenu ya que su funcionalidad está 100% cubierta por el historial de la Billetera. También se renombró la opción "Analítica" a **"Mi Rendimiento"** para alinearla mejor con el lenguaje del conductor.

---

## 2. Optimización de Costos AWS y Sistema de Caché Inteligente (Zustand)
Para evitar picos de facturación en AWS (Lambda y AppSync) debido a peticiones repetitivas al abrir y cerrar la billetera, se diseñó un motor de almacenamiento en caché de estado.

### Archivos Modificados / Creados:
*   `src/store/useWalletStore.ts` (Nuevo)
*   `src/store/useOrderStore.ts` (Modificado)
*   `src/services/amplifyDataService.ts` (Modificado)
*   `src/screens/WalletScreen.tsx` (Actualizado)

### Detalles Técnicos Implementados:
*   **Caché Financiero (`useWalletStore`):** Se creó un estado global con Zustand para retener: la información de la cuenta conectada (`stripeAccount`), los saldos (`stripeBalance`), el historial de retiros (`stripeTransactions`), y un sello de tiempo (`lastStripeFetchTime`).
*   **Reutilización del Historial de AWS (`useOrderStore`):** Se refactorizaron las funciones de `fetchAllOrdersByCar` para centralizar todos los viajes del vehículo en la memoria de la aplicación.
*   **Zero-Delay Load (Carga instantánea):** En la función `load()` de la pantalla de la Billetera, si el `Date.now()` indica que han pasado **menos de 5 minutos** desde el último "fetch" exitoso, la aplicación bypassa (omite) completamente cualquier llamada a la red (Internet). La interfaz de usuario muestra los datos combinados al instante.
*   **Refresh Forzado Segregado:** Si el conductor desplaza el dedo hacia abajo explícitamente (*Pull-to-Refresh*), el parámetro `silent = true` sobreescribe la regla de la caché local y obliga a la aplicación a sincronizarse de nuevo con AWS y Stripe en segundo plano, evitando "parpadeos" gráficos de estados de carga (`ActivityIndicator`) molestos.

---

## 3. Estructura Core para Notificaciones Push Nativas (Firebase + Notifee)
Se establecieron todos los servicios para poder recibir viajes y alertas de negocio en tiempo real, inclusive con el teléfono bloqueado o la aplicación cerrada.

### Archivos Modificados / Creados:
*   `src/services/pushNotificationService.ts` (Modificado)
*   `PUSH_NOTIFICATIONS_SETUP.md` (Nuevo documento técnico de DevOps)

### Detalles Técnicos Implementados:
*   **Integración Segura (Dynamic Imports):** Se utilizó un patrón de inicialización condicional para que la aplicación no sufra un fallo total (crash) en caso de que los módulos nativos de `@react-native-firebase/messaging` o `@notifee/react-native` no estén presentes en el build activo.
*   **Canales Sonoros Nativos de Alta Prioridad:** Se configuró un Android Notification Channel dedicado (`godeluxe_orders_channel`) con modo `AndroidImportance.HIGH`, lo cual garantiza que los avisos de "Nuevo Viaje" activen la pantalla del conductor (Heads-up notification) y emitan el sonido de alerta del sistema.
*   **Intercepción Background:** Se implementó `setBackgroundMessageHandler` para notificaciones en segundo plano e inyección de eventos interactivos (botones "Ver viaje" en la alerta de Notifee).
*   **Token Refresh Automático:** Configuración del listener para rotar automáticamente el `FCM Token` del conductor y prepararlo para ser guardado en la tabla de DynamoDB próximamente.

---

## 4. Limpieza de Archivos Legacy y Tareas de Mantenimiento
Para mantener un entorno de trabajo pulcro, se eliminaron del directorio base los siguientes archivos de código temporal, pruebas aisladas o paquetes viejos:

*   Se eliminó el código "basura" o scripts de pruebas HTTP aisladas que quedaron en la raíz del proyecto (`scratch_test_api.js`).
*   Se borraron las copias residuales en `.zip` de las implementaciones antiguas de lambdas de AWS Amplify (`temp_stripe_lambda` y el zip residual de `createPaymentIntent`).
*   La rama ahora se encuentra optimizada para fusionarse directamente al entorno principal sin arrastrar deuda técnica del desarrollo de este sprint.
