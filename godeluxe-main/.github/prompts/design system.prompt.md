---
name: design-system-standards
description: Reglas de oro para la interfaz, consistencia visual y componentes atómicos.
argument-hint: "creación de componentes, maquetación de pantallas o refactorización de estilos"
---
# DESIGN SYSTEM RULES

- **Estilos Estructurados:** Prohibido el uso de estilos inline pesados. Utilizar `StyleSheet.create`, Tailwind (NativeWind) o Styled Components según la arquitectura definida.
- **Layout Integrity:** No parchear o forzar layouts existentes con márgenes negativos o hacks. Respetar el flujo de Flexbox y el sistema de espaciado (Spacing Scale).
- **Consistencia Visual:** Mantener coherencia global en colores, tipografía, bordes y sombras. Usar siempre los tokens del Design System (o archivo de constantes).
- **Atomic Design:** Prohibido duplicar componentes base (Buttons, Inputs, Cards). Si un componente ya existe en `shared/components`, se debe extender o parametrizar, no recrear.
- **Flujo de Renderizado:** Evitar el posicionamiento absoluto (`position: absolute`) innecesario. Priorizar composiciones basadas en Flexbox para asegurar adaptabilidad en distintos tamaños de pantalla.
- **Responsive & Safe Areas:** Considerar siempre el `SafeAreaView` y el `KeyboardAvoidingView` en todas las pantallas para dispositivos con "notch" o teclados dinámicos.