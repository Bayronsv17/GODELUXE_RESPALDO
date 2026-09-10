# Compatibilidad Car.user — propuesta pendiente de aplicar

Basada en el esquema completo adjuntado por el usuario en esta conversación.
Los archivos del pasajero se consultaron en lectura; no se modificaron.

## Evidencia

- `Car` no declara `user`; la consulta del pasajero solicita `user { username }`.
- `validateTripAssignment` primero lee un Order activo con carId y luego consulta
  Car. El error `Field 'user' in type 'Car' is undefined` impide completar esa
  validación aunque Order ya esté ACCEPTED.
- Tampoco existen `transitionTrip`, `onTripClaimed` y `onTripTransitioned`.
  Este cambio no los implementa: requieren lógica autoritativa de autorización,
  actualización atómica de Order/Car y liberación de las reservas del conductor.
- `UpdateOrderInput` no declara `updatedAt`. El publicador de Driver se corrige
  por separado para enviarlo solo en la condición, y seleccionar los campos
  de la suscripción onUpdateOrder del pasajero.

## Cambio preparado

`schema.before.graphql` conserva el esquema recibido.
`schema.after.graphql` añade únicamente:

```graphql
type CarUserDisplay @aws_iam @aws_cognito_user_pools {
  username: String!
}
```

Y en Car:

```graphql
user: CarUserDisplay @aws_iam @aws_cognito_user_pools
```

`resolver.js` lee User por `ctx.source.userId` y devuelve solo username.
Car.user es nullable: si no existe el perfil, el pasajero puede continuar con
los datos del Provider, según su código actual. No fabrica nombres ni usuarios.

## Aplicación en AppSync compartido

Pendiente de autorización para este cambio concreto de infraestructura compartida.
No se ha contactado ni modificado AWS desde estos archivos.

1. Confirmar que el esquema actual coincide con `schema.before.graphql`; si
   cambió, incorporar solo el campo y tipo nuevos sobre el esquema actual.
2. Identificar la fuente de datos DynamoDB de User y confirmar que apunta a
   `User-bwznmbq45bblhaljf6leiginbi-NONE` y permite GetItem por id.
3. Guardar la adición de esquema y asociar `Car.user` a esa fuente de datos con
   un resolver UNIT, runtime APPSYNC_JS 1.0.0, código `resolver.js`.
4. Validar como usuario Cognito autenticado, usando el carId del viaje de prueba:

```graphql
query VerifyAssignedCar($id: ID!) {
  getCar(id: $id) {
    id userId orderID isActive
    user { username }
  }
}
```

5. Verificar que el pasajero pueda validar Order/Car; no dar por resuelto el
   ciclo completo hasta implementar y probar también cancelación/transiciones.

## Reversión y límites

Eliminar solo el resolver Car.user y las dos adiciones al esquema. No reemplazar
el esquema completo con una copia antigua si hubo cambios posteriores.
No se escriben registros ni se cancelan viajes al aplicar esta relación.
Este paquete no repara ni certifica cancelaciones, pagos, ubicación o suscripciones
de ciclo de vida ausentes. Un despliegue Amplify posterior debe conservar esta
relación en su fuente de infraestructura; de lo contrario puede sobrescribirla.

Referencias:
- https://docs.aws.amazon.com/appsync/latest/devguide/js-aws-appsync-resolver-reference-dynamodb-getitem.html
- https://docs.aws.amazon.com/appsync/latest/devguide/aws-appsync-real-time-data.html
