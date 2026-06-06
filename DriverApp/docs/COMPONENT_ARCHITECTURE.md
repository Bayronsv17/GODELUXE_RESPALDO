# 🏛️ Guía de Arquitectura y Control de Componentes — GO DELUXE

Esta guía establece los estándares de arquitectura, organización y control de componentes para la aplicación **GO DELUXE DriverApp**. Su objetivo es mantener un código limpio, modular, escalable y con un alto nivel de reusabilidad, garantizando consistencia visual con la aplicación del cliente.

---

## 📂 1. Estructura y Organización de Carpetas

Para facilitar la búsqueda y el mantenimiento, los componentes se dividen en tres niveles jerárquicos según su responsabilidad:

```mermaid
graph TD
    A[src/screens] -->|Orquesta y maneja estado| B[src/components/home]
    B -->|Usa componentes atómicos| C[src/components/ui]
    C -->|Obtiene tokens de estilo| D[src/theme]
```

### Jerarquía de Carpetas:
1. **`src/screens/` (Pantallas Completas)**:
   * Contienen la lógica de negocio principal, conexiones a los almacenes de estado (Stores de Zustand o Contextos), llamadas a APIs de GraphQL y navegación.
   * *Ejemplo*: `HomeScreen.tsx`, `EarningsHistoryScreen.tsx`.
2. **`src/components/home/` (Componentes de Estado Específico)**:
   * Sub-pantallas o paneles flotantes específicos que se montan según la máquina de estados del conductor (`OFFLINE`, `ONLINE`, `REQUEST`, `TRIP`).
   * *Ejemplo*: `HomeStateOnline.tsx`, `HomeStateOffline.tsx`.
3. **`src/components/ui/` (Componentes Atómicos Reutilizables)**:
   * Componentes puros de interfaz de usuario sin lógica de negocio. Reciben datos y funciones de callback mediante propiedades (`props`).
   * *Ejemplo*: `Button.tsx`, `Card.tsx`, `Badge.tsx`, `Input.tsx`.

---

## 🎛️ 2. Patrones de Control y Propiedades (Props)

Para que los componentes sean altamente reutilizables y fáciles de controlar, debemos seguir el patrón de **Componente Presentacional Puro** (Controlled Components):

### Reglas de Oro para dar Control:
> [!IMPORTANT]
> 1. **Sin Estado Interno de Negocio**: Un componente atómico no debe realizar peticiones a bases de datos ni consultar stores globales directamente. Toda la información debe entrar a través de props.
> 2. **Tipado Estricto**: Cada componente debe definir una interfaz TypeScript clara para sus propiedades (`Props`).
> 3. **Funciones de Retorno (Callbacks)**: Utiliza manejadores del tipo `onPress`, `onAction` para devolver el control al contenedor padre.

### Ejemplo de Componente Controlado (`src/components/ui/Button.tsx`):
```tsx
import React from 'react';
import { TouchableOpacity, Text, StyleSheet, ActivityIndicator, ViewStyle } from 'react-native';
import { C } from '../../theme/colors';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle; // Permite sobreescribir estilos desde fuera
}

export const Button: React.FC<ButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
}) => {
  const getBgColor = () => {
    if (disabled) return '#cbd5e1';
    if (variant === 'secondary') return '#f8fafc';
    if (variant === 'danger') return '#fef2f2';
    return '#0f172a'; // Default slate-900 (Noir)
  };

  const getTextColor = () => {
    if (disabled) return '#94a3b8';
    if (variant === 'secondary') return '#0f172a';
    if (variant === 'danger') return '#ef4444';
    return '#ffffff';
  };

  const getBorderColor = () => {
    if (variant === 'secondary') return '#e2e8f0';
    if (variant === 'danger') return '#fee2e2';
    return 'transparent';
  };

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
      style={[
        styles.btn,
        { backgroundColor: getBgColor(), borderColor: getBorderColor() },
        style
      ]}
    >
      {loading ? (
        <ActivityIndicator color={getTextColor()} size="small" />
      ) : (
        <Text style={[styles.text, { color: getTextColor() }]}>
          {label.toUpperCase()}
        </Text>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  btn: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  text: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
});
```

---

## 🎨 3. Integración con el Sistema de Diseño (Theme)

Para mantener la misma paleta de colores sofisticada, **está estrictamente prohibido usar colores hexadecimales quemados (`hardcoded`)** dentro de los estilos específicos de un componente.

> [!TIP]
> Importa siempre los tokens desde `../../theme/colors`, `../../theme/typography` y `../../theme/layout`.

### Tokens Clave de Estilo:
* **Paleta Noir**:
  * Fondo Oscuro Principal: `#0f172a` (Slate-900).
  * Acento Amarillo Oro: `#fbbf24` (Amber-400).
  * Bordes Finos: `#e2e8f0` (Slate-200) o `#1e293b` (Slate-800) en modo oscuro.
* **Tipografía**:
  * Grosor de Títulos: `fontWeight: '800'` con `letterSpacing: -0.3`.
  * Grosor de Acciones: `fontWeight: '700'` con `letterSpacing: 1.2`.

---

## ⚡ 4. Rendimiento y Buenas Prácticas

Dado que la pantalla de inicio renderiza un mapa dinámico con coordenadas en tiempo real, el rendimiento es crítico para evitar tirones y lag:

1. **Uso de `React.memo`**:
   * Todos los componentes de estado de la pantalla de inicio (`HomeStateOnline`, `HomeStateOffline`, `HomeStateTrip`) deben envolverse en `React.memo` para evitar re-renders cuando el marcador de ubicación del conductor se actualice en el mapa del padre.
2. **Estabilidad de Funciones Callback**:
   * Pasa funciones estables desde la pantalla padre usando `useCallback` para evitar romper la optimización de `React.memo`.
3. **Leyes de Hooks de React**:
   * **NUNCA** declares hooks de manera condicional (dentro de bloques `if` o ciclos).
   * Al agregar nuevos hooks durante el desarrollo, reinicia el emulador o la consola de Metro (`r`) para evitar desincronización de memoria del Fast Refresh.
