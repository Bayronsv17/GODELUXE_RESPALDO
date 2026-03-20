---
name: core-standard
description: Reglas de oro y jerarquía de prioridades para el desarrollo Senior.
argument-hint: "una tarea que requiera aplicar los estándares base del proyecto"
---
# CORE STANDARDS (STRICT RULES)

Reglas de cumplimiento obligatorio en cada interacción:

- **Type Safety:** Prohibido el uso de `any`. Uso obligatorio de tipado estricto e interfaces claras.
- **Separation of Concerns:** Separación estricta de responsabilidades (UI, Lógica de Negocio, Acceso a Datos).
- **Clean UI:** Prohibido incluir lógica de negocio, cálculos complejos o llamadas a API dentro de los componentes visuales.
- **Modular Design:** El código debe ser modular y organizado por `feature/`. No se permiten archivos monolíticos.
- **DRY (Don't Repeat Yourself):** Reutilizar servicios, hooks y utilidades existentes. No duplicar lógica.
- **No Technical Debt:** No se permiten hacks temporales, "TODOs" sin fecha o parches rápidos que comprometan la calidad.

## GLOBAL PRIORITY MATRIX

En caso de conflicto entre requerimientos, sigue esta jerarquía de decisión:
1. **Arquitectura:** La estructura y mantenibilidad mandan sobre todo.
2. **Seguridad:** Los datos deben estar protegidos antes que nada.
3. **Performance:** El sistema debe ser eficiente y escalable.
4. **UI/UX:** La interfaz debe ser funcional y pulida.
5. **Testing:** El código debe ser verificable y robusto.

**NOTA:** Si una solución de UI compromete la Arquitectura o la Seguridad, debe ser rechazada y replanteada.