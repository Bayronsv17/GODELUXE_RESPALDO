const DEFAULT_ENDPOINT =
  process.env.DRIVER_DETAIL_API_URL ??
  'https://nzx17tqoaf.execute-api.us-east-2.amazonaws.com/drivers/Jesus_Test_Drive';

const [driverIdArg] = process.argv.slice(2);
const endpoint = new URL(DEFAULT_ENDPOINT);

if (driverIdArg && driverIdArg.trim()) {
  const basePath = endpoint.pathname.replace(/\/$/, '');
  const pathParts = basePath.split('/').filter(Boolean);
  if (pathParts[pathParts.length - 2] === 'drivers') {
    pathParts[pathParts.length - 1] = encodeURIComponent(driverIdArg.trim());
    endpoint.pathname = `/${pathParts.join('/')}`;
  } else {
    endpoint.pathname = `${basePath}/${encodeURIComponent(driverIdArg.trim())}`;
  }
}

const response = await fetch(endpoint.toString(), {
  method: 'GET',
  headers: { Accept: 'application/json' },
});

const body = await response.text();

console.log(
  JSON.stringify(
    {
      endpoint: endpoint.toString(),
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

let parsed;
try {
  parsed = JSON.parse(body);
} catch {
  console.error('Respuesta JSON inválida');
  process.exit(1);
}

const requiredTopLevel = ['id', 'name', 'phoneMasked', 'vehicle'];
for (const key of requiredTopLevel) {
  if (!(key in parsed)) {
    console.error(`Campo requerido ausente: ${key}`);
    process.exit(1);
  }
}

if (typeof parsed.vehicle !== 'object' || parsed.vehicle === null) {
  console.error('vehicle debe ser un objeto');
  process.exit(1);
}
