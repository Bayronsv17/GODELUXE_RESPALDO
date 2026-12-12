# Fix de historial de servicios

## Estado actual (post Fase 1)

- ✅ `.env` apunta a la `dev` branch que tiene los 217 viajes
- ✅ API key rotada y actualizada en `.env` (la anterior ya no servía)
- ✅ `amplify_outputs.json` regenerada para la `dev` branch (URL y key corregidas manualmente)
- ✅ Cambios de Fase 1 (sort numérico, dedupe, re-sort, bypassCache) en `useRecentTrips.ts` y `amplifyDataService.ts`
- ⚠️ El GSI `byUserIdAndCreatedAt` y el campo `createdAtKey` están en `amplify/data/resource.ts` pero **no deployados** al `dev`
- ⚠️ El cliente (Fase 2) está revertido al `listOrders` con Scan, por lo tanto la app funciona pero con el orden random original

## Para aplicar el fix definitivo (GSI)

### Paso A — Deploy del schema al `dev`

```sh
npm run ampx:pipeline-deploy
```

(o `npx ampx pipeline-deploy --app-id da9f9sk0pug5f --branch dev`)

Esto:
1. Toma el schema de `amplify/data/resource.ts`
2. Lo aplica al stack `amplify-godeluxe-dev-0bce8`
3. Crea el GSI `byUserIdAndCreatedAt` en DynamoDB (puede tardar 5-10 min en provisionar)
4. Agrega el campo `createdAtKey` al modelo `Order`

**Verificación post-deploy** (opcional, en AWS Console):
- DynamoDB → tabla `Order-godeluxe-dev-0bce8-...` → pestaña "Indexes" → debe aparecer `byUserIdAndCreatedAt` con PK `userId` y SK `createdAtKey`
- AppSync → Schema → `type Order { createdAtKey: String }` debe estar presente

### Paso B — Reactivar el código de Fase 2 en el cliente

Una vez deployado el schema, hay que volver a poner el código de Fase 2 que usa el GSI:

1. `amplify/data/resource.ts` ya está actualizado (no tocar)
2. Re-aplicar los cambios de Fase 2 a `amplifyDataService.ts`:
   - `RECENT_TRIP_ORDER_FIELDS`: agregar `createdAtKey`
   - `listOrdersByUserId`: usar `ordersByUserIdAndCreatedAt` con `sortDirection: 'DESC'`
   - `createOrder`: popular `createdAtKey` con `new Date().toISOString()`
   - `Order` type: agregar `createdAtKey?: string | null`
3. Re-aplicar a `useRecentTrips.ts`:
   - `getOrderSortTimestamp`: preferir `createdAtKey` sobre `createdAt`

(Yo puedo aplicar estos cambios cuando me confirmes que el deploy terminó.)

### Paso C — Backfill de los 217 registros existentes

Los 217 registros NO tienen `createdAtKey`, así que el GSI los ignora. Hay que popular el campo:

**Dry-run primero** (muestra qué va a hacer sin escribir):
```sh
npm run backfill:order-created-at-key:dry-run -- --limit=10
```

**Backfill real**:
```sh
npm run backfill:order-created-at-key
```

Notas:
- El script pagina con `listOrders` (sin filtro de userId) usando la API key.
- Para cada item sin `createdAtKey`, hace `updateOrder(id, createdAtKey: createdAt)`.
- Throttle: pausa cada 10 updates para no saturar AppSync.
- Imprime un resumen al final.
- DynamoDB replica al GSI de forma asíncrona, así que después del backfill esperá unos minutos antes de validar.

### Paso D — Validar en la app

1. Metro hace Fast Refresh automático (no rebuild nativo).
2. Abrí "Historial de servicios" en el emulador.
3. Pull-to-refresh varias veces → la lista **no debe cambiar** entre refreshes.
4. El primer item debe ser el más reciente por fecha.
5. "Cargar más viajes" debe seguir el orden cronológico sin "romperlo".
6. La carga debería ser significativamente más rápida (Query vs Scan).

## Troubleshooting

### El script de backfill falla con "Field 'createdAtKey' is undefined"

Significa que el Paso A (deploy) no terminó o falló. Esperá unos minutos y volvé a intentar. Si persiste, revisá los logs de CloudFormation para la stack `amplify-godeluxe-dev-0bce8`.

### El `ampx pipeline-deploy` falla

Posibles causas:
- `amplify_outputs.json` no apunta al stack correcto (ya está corregido)
- Conflictos con la CloudFormation stack (puede ser que haya cambios manuales en la consola que no se pueden aplicar)
- Credenciales de AWS expiradas

### La lista sigue random después del backfill

Causas posibles:
- DynamoDB todavía está replicando al GSI (esperá 5-10 min)
- El código de Fase 2 no se re-aplicó al cliente
- Cache de la app: cerrá y reabrí la app, o reiniciá Metro
