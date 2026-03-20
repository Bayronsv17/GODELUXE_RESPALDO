---
name: performance-optimization
description: Reglas críticas para optimizar el renderizado, memoria y fluidez de la aplicación.
argument-hint: "optimización de una lista, refactorización de un componente pesado o mejora de tiempos de respuesta"
---
# PERFORMANCE & OPTIMIZATION RULES

- **Render Control:** Implementar estrategias para evitar renders innecesarios. Uso estricto de `React.memo` en componentes de hojas (leaf components) que reciben props estables.
- **Memoización Estratégica:** Uso obligatorio de `useMemo` para cálculos costosos y `useCallback` para funciones que se pasan como dependencias a otros hooks o componentes optimizados.
- **Pure Renders:** Prohibido realizar cálculos lógicos, filtrados de arrays o transformaciones de datos directamente en el cuerpo del render (JSX). Mover esa lógica a `useMemo` o selectores.
- **FlatList Mastery:** Optimización obligatoria de listas:
    - Uso de `keyExtractor` eficiente.
    - Implementar `getItemLayout` cuando el tamaño de los ítems es fijo.
    - Configurar `windowSize`, `initialNumToRender` y `maxToRenderPerBatch` según el dispositivo.
- **Data Pagination:** Implementar paginación obligatoria (Infinite Scroll o Cursor-based) en todas las listas que manejen más de 20 elementos. No renderizar datasets masivos en memoria.
- **Asset Optimization:** Uso de imágenes con tamaño ajustado al contenedor y formatos modernos (WebP). Implementar Lazy Loading en pantallas o secciones pesadas que no son visibles inicialmente.
- **JS Thread Health:** Evitar bloqueos del hilo de JS. Mover tareas pesadas a Web Workers o usar `InteractionManager.runAfterInteractions` para tareas no críticas.