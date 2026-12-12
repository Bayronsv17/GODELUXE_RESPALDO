const DEFAULT_UPDATE_ENDPOINT =
  process.env.DRIVER_LOCATION_UPDATE_ENDPOINT ??
  'https://fpnzev698k.execute-api.us-east-2.amazonaws.com/default/godeluxe-driver-update';
const DEFAULT_NEARBY_ENDPOINT =
  process.env.NEARBY_DRIVERS_API_URL ??
  'https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com/drivers/nearby';

const [latArg, lngArg, radiusArg] = process.argv.slice(2);

const baseLat = latArg ? Number(latArg) : 21.504;
const baseLng = lngArg ? Number(lngArg) : -104.8947;
const radiusKm = radiusArg ? Number(radiusArg) : 5;

if (!Number.isFinite(baseLat) || baseLat < -90 || baseLat > 90) {
  console.error('lat fuera de rango');
  process.exit(1);
}

if (!Number.isFinite(baseLng) || baseLng < -180 || baseLng > 180) {
  console.error('lng fuera de rango');
  process.exit(1);
}

if (!Number.isFinite(radiusKm) || radiusKm <= 0) {
  console.error('radius fuera de rango');
  process.exit(1);
}

const seedDrivers = [
  {
    driverId: '11111111-1111-4111-8111-111111111111',
    lat: baseLat,
    lng: baseLng,
  },
  {
    driverId: '22222222-2222-4222-8222-222222222222',
    lat: baseLat + 0.0012,
    lng: baseLng + 0.0008,
  },
];

const publishResults = await Promise.all(
  seedDrivers.map(async (payload) => {
    const response = await fetch(DEFAULT_UPDATE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    return {
      payload,
      status: response.status,
      body: await response.text(),
    };
  }),
);

const nearbyUrl = new URL(DEFAULT_NEARBY_ENDPOINT);
nearbyUrl.searchParams.set('lat', String(baseLat));
nearbyUrl.searchParams.set('lng', String(baseLng));
nearbyUrl.searchParams.set('radius', String(radiusKm));

const nearbyResponse = await fetch(nearbyUrl.toString());
const nearbyBody = await nearbyResponse.text();

console.log(JSON.stringify({
  updateEndpoint: DEFAULT_UPDATE_ENDPOINT,
  nearbyEndpoint: nearbyUrl.toString(),
  publishResults,
  nearbyStatus: nearbyResponse.status,
  nearbyBody,
}, null, 2));

if (!nearbyResponse.ok) {
  process.exit(1);
}

let parsed;
try {
  parsed = JSON.parse(nearbyBody);
} catch {
  console.error('El endpoint nearby no devolvió JSON válido');
  process.exit(1);
}

if (!parsed.success || !Array.isArray(parsed.drivers) || parsed.drivers.length < 2) {
  console.error('No se detectaron al menos dos conductores cercanos tras la publicación');
  process.exit(1);
}