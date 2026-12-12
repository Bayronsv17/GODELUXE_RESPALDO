# godeluxe-get-driver-detail

Lambda para `GET /drivers/{driverId}`.

## Variables de entorno requeridas

- `RDS_HOST`
- `RDS_PORT` (opcional, default: `5432`)
- `RDS_USER`
- `RDS_PASSWORD`
- `RDS_DB` (opcional, default: `postgres`)
- `PGSSLMODE` (opcional, usa `disable` para desactivar SSL)

## Contrato de respuesta

### 200

```json
{
  "id": "Jesus_Test_Drive",
  "name": "Jesús Ramírez",
  "phoneMasked": "******1234",
  "vehicle": {
    "model": "Tesla Model 3",
    "color": "Gris Platino",
    "plate": "NY-GO-777"
  },
  "rating": 4.9,
  "photo_url": "https://go-deluxe.s3.amazonaws.com/profiles/driver_01.jpg"
}
```

### 400

```json
{
  "error": "El driverId es obligatorio en la ruta /drivers/{driverId}."
}
```

### 404

```json
{
  "error": "Conductor no encontrado para driverId: <id>."
}
```

### 500

```json
{
  "error": "Falla de conexión o procesamiento interno al consultar PostgreSQL."
}
```
