'use strict';

const { Pool } = require('pg');

const DEFAULT_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
};

let pool;

const getPool = () => {
  if (pool) {
    return pool;
  }

  const {
    RDS_HOST,
    RDS_HOSTNAME,
    RDS_PORT = '5432',
    RDS_USER,
    RDS_USERNAME,
    RDS_PASSWORD,
    RDS_DB = 'postgres',
    RDS_DATABASE,
    PGSSLMODE,
  } = process.env;

  const host = RDS_HOST || RDS_HOSTNAME;
  const user = RDS_USER || RDS_USERNAME;
  const database = RDS_DB || RDS_DATABASE || 'postgres';

  if (!host || !user || !RDS_PASSWORD) {
    throw new Error('Faltan variables de entorno para conexión a PostgreSQL.');
  }

  pool = new Pool({
    host,
    port: Number(RDS_PORT),
    user,
    password: RDS_PASSWORD,
    database,
    ssl: PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false },
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  return pool;
};

const response = (statusCode, body) => ({
  statusCode,
  headers: DEFAULT_HEADERS,
  body: JSON.stringify(body),
});

const getCandidate = (row, candidates) => {
  for (const key of candidates) {
    if (Object.prototype.hasOwnProperty.call(row, key) && row[key] !== null && row[key] !== undefined) {
      return row[key];
    }
  }
  return null;
};

const maskPhone = (value) => {
  if (typeof value !== 'string') {
    return null;
  }

  const digits = value.replace(/\D/g, '');
  if (digits.length <= 4) {
    return value;
  }

  return `******${digits.slice(-4)}`;
};

const normalizeDriverDetail = (row) => {
  const phoneMasked = getCandidate(row, ['phone_masked', 'phoneMasked']);
  const phoneRaw = getCandidate(row, ['phone', 'telefono']);
  const ratingRaw = getCandidate(row, ['rating', 'calificacion']);

  return {
    id: String(getCandidate(row, ['id', 'driver_id']) ?? ''),
    name: String(getCandidate(row, ['name', 'nombre', 'full_name']) ?? ''),
    phoneMasked:
      typeof phoneMasked === 'string' && phoneMasked.trim()
        ? phoneMasked
        : maskPhone(typeof phoneRaw === 'string' ? phoneRaw : ''),
    vehicle: {
      model: getCandidate(row, ['vehicle_model', 'model', 'car_model']),
      color: getCandidate(row, ['vehicle_color', 'color', 'car_color']),
      plate: getCandidate(row, ['vehicle_plate', 'plate', 'placa']),
    },
    rating: Number.isFinite(Number(ratingRaw)) ? Number(ratingRaw) : null,
    photo_url: getCandidate(row, ['photo_url', 'photoUrl', 'avatar_url']),
  };
};

const resolveLookupColumn = async (db) => {
  const result = await db.query(
    `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'drivers_profile'
    `,
  );

  const columns = new Set(result.rows.map((row) => row.column_name));

  if (columns.has('id')) {
    return 'id';
  }

  if (columns.has('driver_id')) {
    return 'driver_id';
  }

  return null;
};

exports.handler = async (event) => {
  const method = event?.requestContext?.http?.method || event?.httpMethod;

  if (method === 'OPTIONS') {
    return response(204, {});
  }

  const driverId = event?.pathParameters?.driverId?.trim();

  if (!driverId) {
    return response(400, {
      error: 'El driverId es obligatorio en la ruta /drivers/{driverId}.',
    });
  }

  try {
    const db = getPool();
    const lookupColumn = await resolveLookupColumn(db);

    if (!lookupColumn) {
      throw new Error('No se encontró una columna de identidad compatible en drivers_profile.');
    }

    const query = `SELECT * FROM drivers_profile WHERE ${lookupColumn}::text = $1 LIMIT 1`;
    const result = await db.query(query, [driverId]);

    if (!result.rows.length) {
      return response(404, {
        error: `Conductor no encontrado para driverId: ${driverId}.`,
      });
    }

    const payload = normalizeDriverDetail(result.rows[0]);

    if (!payload.id) {
      payload.id = driverId;
    }

    return response(200, payload);
  } catch (error) {
    console.error('getDriverDetail error:', error);

    return response(500, {
      error: 'Falla de conexión o procesamiento interno al consultar PostgreSQL.',
    });
  }
};
