# Cliente Style System

No existe un theme centralizado en React Native. El estilo actual vive repartido entre componentes y pantallas, principalmente en:

- src/components/HomeSearch/styles.js
- src/components/HomeMap/styles.js
- src/components/Header/styles.js
- src/components/Sidebar/styles.js
- src/screens/HomeScreen/styles.js
- src/screens/DestinationSearch/styles.js
- src/screens/Auth/LoginScreen/styles.js
- src/screens/DriverSearchScreen/styles.ts
- src/screens/ActiveTripScreen/styles.ts

## Visual DNA

- Base visual blanca con superficies gris muy claro.
- Mapas y estados de carga sobre fondo marfil grisaceo `#E8E3DC`.
- CTAs principales negros u off-black con texto blanco.
- Tipografia de sistema estilo iOS, sin `fontFamily` custom en el repo.
- Bottom sheets con esquinas superiores grandes y sombras suaves.
- Chips y badges con radio tipo pill.
- Cards de conductor, estado y feedback con blanco puro, radio 16-18 y sombra ligera.
- Inputs sobrios con borde `1.5px`, fondo `#F9F9F9` y errores en rojo iOS.

## Tokens que mas se repiten

### Colores base

- Fondo app: `#FFFFFF`
- Fondo mapa: `#E8E3DC`
- Surface soft: `#F7F7F7`, `#F2F2F7`, `#F9F9F9`, `#F5F5F5`
- Texto fuerte: `#111111`, `#1C1C1E`
- Texto secundario: `#636366`, `#6E6E73`, `#8E8E93`
- Bordes: `#E5E5EA`, `#E0E0E0`, `#D1D1D6`

### Acentos

- Azul principal: `#007AFF`
- Azul secundario: `#218CFF`
- Amarillo badge/banner: `#FFD84D`, `#F5C04A`
- Verde exito: `#10B981`
- Rojo error/cancelacion: `#FF3B30`, `#EF4444`, `#FF453A`

## Escala visual real

### Tipografia

- Display de marca: `32 / 800 / tracking -1px`
- Titulo de pantalla: `26 / 700`
- Titulo de card o sheet: `18-20 / 700-800`
- Body principal: `15 / 500-600`
- Secundario: `13-14 / 400-500`
- Meta o kicker: `10-12 / 600-700`, uppercase cuando es estado

### Radios

- Small controls: `8-10`
- Inputs y badges: `12`
- Botones: `14`
- Cards: `16-18`
- Top sheet: `20-24`
- Pills: `20-999`

### Espaciado

- Gutter principal: `16`, `18`, `24`, `28`
- Padding interno comun: `12`, `14`, `16`
- Separacion vertical de filas: `12-14`

## Traduccion recomendada a web

- Usa stack del sistema: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", sans-serif`.
- Mantiene CTAs oscuros, no los conviertas a azul por defecto porque en la app el azul es acento, no CTA dominante.
- Mantiene el map shell y los sheets como dos capas distintas: fondo marfil abajo, sheet claro arriba.
- Mantiene sombras sutiles. Si haces sombras muy duras o blur grande, ya no se vera como la app actual.
- Mantiene border radius grandes y consistentes. La app rara vez usa esquinas duras.

## Archivo listo para usar

El stylesheet consolidado para cliente web esta en:

- docs/client-theme.css

Ese archivo ya traduce los patrones del repo a clases CSS reutilizables para layout, sheets, cards, chips, forms, sidebar, banners y botones.