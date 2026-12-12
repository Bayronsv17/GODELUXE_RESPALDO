const DEFAULT_ENDPOINT =
  'https://fpnzev698k.execute-api.us-east-2.amazonaws.com/default/godeluxe-driver-update';

const [driverIdArg, latArg, lngArg] = process.argv.slice(2);

const driverId = typeof driverIdArg === 'undefined' ? 'driver-smoke-test' : driverIdArg;
const lat = latArg ? Number(latArg) : 21.504;
const lng = lngArg ? Number(lngArg) : -104.8947;
const endpoint = process.env.DRIVER_LOCATION_UPDATE_ENDPOINT ?? DEFAULT_ENDPOINT;

if (!driverId.trim()) {
  console.error('driverId es obligatorio');
  process.exit(1);
}

if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
  console.error('lat fuera de rango');
  process.exit(1);
  
}

if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
  console.error('lng fuera de rango');
  process.exit(1);
}

const response = await fetch(endpoint, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ driverId, lat, lng }),
});

const body = await response.text();

console.log(JSON.stringify({
  endpoint,
  status: response.status,
  body,
}, null, 2));

if (!response.ok) {
  process.exit(1);
}