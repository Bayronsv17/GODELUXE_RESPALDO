# Correcciones de la revisión de GO DELUXE

Trabajo local en `Conductor`, 10 de septiembre de 2026. Los tiempos corresponden a la grabación `Call Alex Ortiz_260909_231429.m4a`, salvo indicación. No se modificó la aplicación del pasajero ni se desplegaron servicios.

## Correcciones implementadas

| Tramo aproximado | Observación | Corrección y verificación necesaria |
| --- | --- | --- |
| 00:00–06:50 | Español, tildes, contraseña, correo, año y licencia | Corrección de los recursos españoles; bloque de calificación completo en español; lectura del locale nativo y preferencia del idioma sobre la región en iOS. `es-US` y `es-MX` usan formato `es-MX`; el inglés sigue disponible cuando es el idioma del dispositivo. |
| 06:10–06:50 | Registro bloqueado sin explicar el campo incorrecto | Se indican los campos que faltan o requieren corrección. La licencia conserva lo escrito, acepta letras y números, explica el mínimo existente de cinco caracteres y respeta el máximo de cien del contrato backend. No se inventó una regla exclusivamente numérica. |
| 07:50–08:23 | Burbuja amarilla en revisión de documentos | Se retiró el fondo circular amarillo del icono de revisión. La pantalla puede desplazarse y sus estados se apilan para no recortarse. La correspondencia del elemento se infiere de la secuencia del audio; no hay video. |
| 09:40–12:08 | Panel sobre navegación del sistema y búsqueda duplicada | Los paneles online/offline reservan la altura medida de la cabecera, el inset inferior y 16 px de separación al colapsar. El estado compacto y el detallado se alternan durante la animación y en accesibilidad. Se conserva el estado de error de búsqueda. |
| 12:08–13:12 | Terminología Stripe en billetera | Los estados visibles hablan de depósitos bancarios y cuenta vinculada. La tarjeta de respaldo conserva su identificación separada y no promete cargos automáticos. La referencia al proveedor se mantiene en los consentimientos y formularios. Se conserva la explicación útil del depósito semanal. |
| 16:45–22:30 | Terminar guía en billetera; poder cerrarla; aviso con acción útil al iniciar turno | El último botón dice «Configurar cuenta y tarjeta» y abre Mi Billetera. Se puede cerrar. El error autoritativo `DRIVER_FINANCIAL_SETUP_REQUIRED` abre un diálogo propio con «Registrar» y «Ahora no»; Registrar abre la billetera y no activa el turno por su cuenta. |
| 24:00–28:40; 34:10 | Simplificar Connect sin quitar su lógica | Se conserva el componente oficial integrado. Solo solicita requisitos actuales (`currently_due`) y omite requisitos futuros, en lugar de recopilarlos todos anticipadamente. El backend existente ya crea destinatarios individuales mexicanos; no se migra ninguna cuenta existente. |
| 31:00–32:00 | Soporte accesible desde Mensajes | Se agregó una conversación de soporte ligada al usuario autenticado, con contador de no leídos y acceso sin viaje activo. Los errores de carga del chat tienen una acción de reintento. |
| 34:45–36:40 | Cabecera de viaje grande y «pasajero abordando» repetido | Cabecera e iconos más compactos, mayor margen inferior y una indicación de acción distinta del nombre de fase. |
| 35:15–36:10 | Mensaje que salta/desaparece después de enviarse | Se conserva la burbuja cuando el servidor devuelve el mismo ID; se mantiene una clave de render estable si lo cambia. Una respuesta de historial anterior no elimina mensajes recién confirmados. Dos mensajes pendientes con el mismo texto no se confunden entre sí. |
| 36:40–37:48 | Elegir aplicación al navegar | Selector de Google Maps y Waze; Apple Maps en iOS. Usa el punto correspondiente a la fase del viaje y enlaces HTTPS con alternativa de navegador. Se informa si no se puede abrir el enlace. |
| 38:20–40:08 | Resumen, cobro pendiente y calificación en inglés | La calificación ya tiene traducción completa. El resumen indica «Pago con tarjeta pendiente de confirmación» hasta tener liquidación canónica; no modifica tarifas, cobros ni reglas de captura. |

## Límites y pendientes externos

- Una ruta de audio permite transcribir, pero no identificar con certeza cada elemento señalado como «esto» ni reproducir una falla visual. La transcripción previa de la grabación larga se había detenido alrededor del minuto 14:42; se recuperó el resto para esta revisión. No se interpreta `language_probability=1` como confianza de toda la transcripción: el idioma fue fijado a español.
- No hay evidencia de que sea suficiente registrar únicamente la CLABE. El formulario de Connect sigue mostrando los datos actuales exigidos por Stripe. El nombre comercial del proveedor y el aviso de entorno de prueba se configuran en la plataforma externa; no se ocultó que el entorno es de prueba.
- No se ejecutaron viajes reales, cobros, transferencias, SOS ni cambios en AWS. La solicitud de revisar tarifas no incluye una tarifa aprobada nueva; se mantiene la autoridad financiera del backend.
- La solicitud de mostrar una calificación general durante la demostración no identifica de manera inequívoca si corresponde al conductor o al pasajero. No se inventó un promedio ni se reutilizó la calificación de un viaje como promedio general.
- Drawer, selectores y carga de documentos recibieron comentarios favorables y se conservaron. La conversación sobre respaldos SQL, roles y portafolios corresponde a otro proyecto y queda fuera.
- Falta la comprobación visual en APK de Android con gestos y tres botones, y en iOS; especialmente paneles colapsados, texto grande, teclado, cambio de idioma y retorno de Stripe. El chat debe comprobarse durante un viaje sandbox para certificar recepción y ausencia de salto visual.

## Validación local

Resultado final: **14 suites y 92 pruebas aprobadas**, dirigidas a idioma, registro, guía, navegación, diálogos, billetera, resumen, autenticación y confirmación de mensajes. `tsc --noEmit` y `git diff --check` aprobados. ESLint de los archivos revisados sin errores después de corregir imports y una dependencia del hook de recuperación; conserva advertencias de estilo.

La prueba general de arquitectura detecta un problema previo ajeno a estas correcciones: `AnalyticsDashboardScreen` importa directamente `driverApiService`. No se ocultó ni se eliminó ese control. Una ejecución previa de la suite completa también reportó dos fallos de fixtures en `walletStoreCache`; no se presenta la suite completa como aprobada.

Referencia para la recopilación incremental de requisitos: [documentación oficial de Stripe](https://docs.stripe.com/connect/supported-embedded-components/account-onboarding).
