# Historias de usuario pendientes de subir

## Resumen del alcance detectado

Cambios locales pendientes de subir detectados en 20 archivos.

Agrupación funcional sugerida:

1. Autenticación multicanal con correo y teléfono.
2. Personalización de experiencia en mapa.
3. Mejora de sidebar con resumen y accesos rápidos.
4. Gobierno de despliegue backend con Amplify Gen 2.

---

## Épica sugerida: Auth multicanal

### US-01 Registro con correo y teléfono

Tipo: Historia de usuario

Historia:

Como nuevo usuario de goDeluxe,
quiero registrarme con correo electrónico y número telefónico,
para tener una cuenta más segura y usar cualquiera de los dos medios en los flujos de acceso.

Criterios de aceptación:

1. El formulario de registro solicita username, correo, teléfono, contraseña y confirmación.
2. El teléfono se valida aceptando formato E.164 o número local de 10 dígitos.
3. El correo se normaliza antes del envío.
4. El registro envía a Cognito los atributos `email`, `phone_number` y `preferred_username`.
5. Si el teléfono es inválido, el usuario ve un mensaje claro y el registro no se envía.
6. Al finalizar el registro, el flujo de confirmación continúa con el identificador normalizado.

Archivos relacionados:

- `src/screens/Auth/RegisterScreen/index.tsx`
- `src/services/authService.ts`
- `src/utils/authIdentifier.ts`
- `amplify/auth/resource.ts`

### US-02 Inicio de sesión con correo o teléfono

Tipo: Historia de usuario

Historia:

Como usuario registrado,
quiero iniciar sesión usando mi correo o mi teléfono,
para acceder con el identificador que me resulte más cómodo.

Criterios de aceptación:

1. La pantalla de login acepta un único campo para correo o teléfono.
2. El sistema valida si el identificador ingresado es correo o teléfono antes de intentar autenticación.
3. Los correos se convierten a minúsculas y los teléfonos se normalizan a formato consistente.
4. Si el identificador es inválido, la app muestra un mensaje de error específico.
5. Si el login es exitoso, el estado de sesión conserva `userId`, `username`, `email` y `phoneNumber` cuando existan.

Archivos relacionados:

- `src/screens/Auth/LoginScreen/index.tsx`
- `src/screens/Auth/LoginScreen/styles.js`
- `src/services/authService.ts`
- `src/store/useAuthStore.ts`
- `src/utils/authIdentifier.ts`

### US-03 Recuperación y confirmación de cuenta multicanal

Tipo: Historia de usuario

Historia:

Como usuario con problemas de acceso,
quiero recuperar mi contraseña o confirmar mi cuenta usando el medio de verificación asociado,
para completar el proceso aunque recuerde mi correo o mi teléfono.

Criterios de aceptación:

1. La pantalla de recuperación acepta correo o teléfono en un solo campo.
2. La app solicita y confirma el reseteo usando el identificador normalizado.
3. La pantalla de confirmación comunica que el código puede llegar por SMS o correo.
4. La acción de reenviar código funciona con cualquiera de los dos identificadores válidos.
5. Los textos de UI dejan de asumir que la verificación ocurre solo por correo.

Archivos relacionados:

- `src/screens/Auth/ForgotPasswordScreen/index.tsx`
- `src/screens/Auth/ConfirmScreen/index.tsx`
- `src/services/authService.ts`
- `src/utils/authIdentifier.ts`

### TS-04 Normalización y pruebas de identificadores de autenticación

Tipo: Historia técnica

Historia:

Como equipo de ingeniería,
queremos centralizar la normalización de correos y teléfonos,
para evitar inconsistencias entre registro, login, confirmación y recuperación de contraseña.

Criterios de aceptación:

1. Existe una utilidad compartida para normalizar correos, teléfonos e identificadores genéricos.
2. La utilidad distingue correctamente entre correo, teléfono e identificadores inválidos.
3. Los servicios de autenticación usan esa utilidad en lugar de validaciones dispersas.
4. Existen pruebas automatizadas para normalización de correo, teléfono local, teléfono internacional e inválidos.
5. La configuración de Amplify Auth habilita `phone` además de `email` como método de login.

Archivos relacionados:

- `src/utils/authIdentifier.ts`
- `__tests__/authIdentifier.test.ts`
- `src/services/authService.ts`
- `amplify/auth/resource.ts`
- `amplify/backend.ts`

---

## Épica sugerida: Experiencia de mapa

### US-05 Mi ubicación con marcador de marca

Tipo: Historia de usuario

Historia:

Como usuario en la pantalla principal,
quiero ver mi ubicación con un marcador alineado a la identidad visual de la app,
para reconocer mejor mi posición y recentrar el mapa con facilidad.

Criterios de aceptación:

1. El mapa puede mostrar un marcador personalizado de usuario cuando `showBrandUserMarker` está activo.
2. Cuando el marcador de marca está activo, se ocultan el punto azul nativo y el botón nativo de recentrado.
3. Se muestra un CTA visible para recentrar el mapa en la ubicación del usuario.
4. El CTA usa una etiqueta accesible para lectores de pantalla.
5. La pantalla Home activa esta experiencia personalizada.

Archivos relacionados:

- `src/components/HomeMap/index.jsx`
- `src/components/HomeMap/styles.js`
- `src/screens/HomeScreen/index.jsx`

---

## Épica sugerida: Perfil y navegación lateral

### US-06 Resumen de experiencia del usuario en sidebar

Tipo: Historia de usuario

Historia:

Como usuario autenticado,
quiero ver un resumen rápido de mi experiencia y mis viajes recientes en el menú lateral,
para entender mi historial sin navegar a otra pantalla.

Criterios de aceptación:

1. El sidebar muestra promedio de rating o el estado `Sin rating`.
2. El sidebar muestra cantidad de viajes finalizados y total en historial.
3. Si el resumen está cargando, se muestra un indicador visual.
4. Si falla la carga, se muestra un mensaje de error comprensible.
5. Si no hay viajes calificados, la UI lo comunica sin romper el layout.
6. El resumen se calcula a partir de los pedidos recientes.

Archivos relacionados:

- `src/components/Sidebar/index.tsx`
- `src/components/Sidebar/styles.js`
- `src/hooks/useTripInsights.ts`

### US-07 Accesos rápidos en sidebar

Tipo: Historia de usuario

Historia:

Como usuario autenticado,
quiero ver accesos rápidos a seguridad, soporte y configuración en el sidebar,
para encontrar rutas clave de la app desde un solo lugar.

Criterios de aceptación:

1. El sidebar incluye accesos rápidos para Seguridad, Soporte y Configuración.
2. El sidebar es desplazable y conserva el acceso a logout.
3. Cada acceso rápido responde a la interacción del usuario.
4. En este alcance inicial, cada acceso muestra feedback placeholder mientras se conectan los flujos definitivos.

Archivos relacionados:

- `src/components/Sidebar/index.tsx`
- `src/components/Sidebar/styles.js`

---

## Épica sugerida: DevOps y despliegue backend

### TS-08 Pipeline manual para despliegue de backend Amplify Gen 2

Tipo: Historia técnica

Historia:

Como equipo de desarrollo,
queremos desplegar el backend Amplify Gen 2 desde GitHub Actions con OIDC,
para dejar de depender de despliegues manuales desde consola o credenciales estáticas.

Criterios de aceptación:

1. Existe un workflow manual en GitHub Actions para desplegar backend Amplify.
2. El workflow asume un rol IAM por OIDC usando `AWS_ROLE_ARN`.
3. El workflow usa `AMPLIFY_APP_ID` para apuntar a la aplicación Amplify correcta.
4. El workflow instala dependencias y ejecuta `ampx pipeline-deploy`.
5. El workflow publica `amplify_outputs.json` como artefacto.
6. El proyecto expone scripts npm para sandbox, generación de outputs y despliegue.

Archivos relacionados:

- `.github/workflows/amplify-backend-deploy.yml`
- `package.json`

### TS-09 Documentación de arquitectura AWS y plan de migración

Tipo: Historia técnica

Historia:

Como equipo de producto e ingeniería,
queremos tener documentado el estado real de la infraestructura AWS y la estrategia de migración,
para tomar decisiones de despliegue y priorización con una sola fuente de verdad.

Criterios de aceptación:

1. Existe un documento con el inventario actual de recursos AWS relevantes.
2. El documento identifica qué backend vive en Amplify Gen 2 y qué backend sigue fuera del flujo.
3. El documento define región objetivo sugerida y ambientes recomendados.
4. El documento incluye el orden sugerido de migración de capacidades REST hacia Amplify.
5. El documento deja trazada la configuración ya realizada de OIDC/IAM para GitHub Actions.

Archivos relacionados:

- `docs/aws-deployment-architecture.md`

---

## Recomendación para cargar en Jira

Si quieres un backlog manejable, yo lo subiría así:

1. Cargar `US-01`, `US-02` y `US-03` bajo una sola épica de autenticación.
2. Cargar `US-05`, `US-06` y `US-07` como mejoras de experiencia de usuario.
3. Cargar `TS-08` y `TS-09` como enablers técnicos del release.
4. Mantener `TS-04` como soporte técnico de la épica de autenticación.