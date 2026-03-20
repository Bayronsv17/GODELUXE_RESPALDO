---
name: backend-security-standards
description: Reglas críticas de seguridad para APIs de producción (Node.js/NestJS).
---
# BACKEND SECURITY RULES

- **Validación Estricta:** Implementar siempre esquemas de validación (Zod o Joi) para cada input (Body, Params, Query).
- **Zero Trust:** Nunca confiar en los datos provenientes del cliente; tratarlos como potencialmente maliciosos.
- **Rate Limiting:** Aplicar límites de peticiones por IP y usuario para prevenir ataques de fuerza bruta y DoS.
- **Middleware de Auth:** Proteger todos los endpoints sensibles con un middleware de autenticación (JWT/OAuth2).
- **RBAC (Roles):** Implementar control de acceso basado en roles para cada recurso antes de procesar la lógica.
- **Sanitización de Datos:** Limpiar y sanitizar inputs antes de realizar consultas a la base de datos (prevención de SQL/NoSQL Injection).
- **Error Handling:** No exponer stack traces ni errores internos detallados al cliente; usar mensajes genéricos y códigos HTTP correctos.
- **Secretos:** Nunca quemar (hardcode) credenciales; usar variables de entorno validadas en el arranque.