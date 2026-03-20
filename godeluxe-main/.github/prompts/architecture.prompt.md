---
name: architecture-standards
description: Reglas de estructura de carpetas y separación de responsabilidades (Clean Architecture).
---
# ARCHITECTURE RULES

- Estructura basada en features.
- Servicios aislados.
- Hooks separados de UI.
- Tipado estricto en props y API.
- No crear patrones nuevos sin justificar.
- Mantener coherencia con módulos existentes.
- **Estilos siempre en archivo separado:** Cada componente o pantalla que tenga estilos DEBE tenerlos en un archivo `styles.js` dentro de su misma carpeta. Prohibido usar `StyleSheet.create` dentro de `index.jsx` o cualquier archivo de componente/pantalla. El `index.jsx` importa estilos con `import styles from './styles'`.