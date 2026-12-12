const DEFAULT_ENDPOINT =
  'https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com/trips';

const [priceArg, originLatArg, originLngArg, destinationLatArg, destinationLngArg] =
  process.argv.slice(2);

const endpoint = process.env.TRIPS_API_URL ?? DEFAULT_ENDPOINT;
const price = priceArg ? Number(priceArg) : 128.5;
const origin = {
  lat: originLatArg ? Number(originLatArg) : 21.504,
  lng: originLngArg ? Number(originLngArg) : -104.8947,
};
const destination = {
  lat: destinationLatArg ? Number(destinationLatArg) : 21.51,
  lng: destinationLngArg ? Number(destinationLngArg) : -104.88,
};

const points = [
  ['origin.lat', origin.lat, -90, 90],
  ['origin.lng', origin.lng, -180, 180],
  ['destination.lat', destination.lat, -90, 90],
  ['destination.lng', destination.lng, -180, 180],
];

if (!Number.isFinite(price) || price <= 0) {
  console.error('price debe ser mayor a 0');
  process.exit(1);
}

for (const [label, value, min, max] of points) {
  if (!Number.isFinite(value) || value < min || value > max) {
    console.error(`${label} fuera de rango`);
    process.exit(1);
  }
}

const response = await fetch(endpoint, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ origin, destination, price }),
});

const body = await response.text();

console.log(
  JSON.stringify(
    {
      endpoint,
      status: response.status,
      body,
    },
    null,
    2,
  ),
);

if (!response.ok) {
  process.exit(1);
}