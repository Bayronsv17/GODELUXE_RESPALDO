import {spawn, spawnSync} from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageName = 'com.godeluxe.driver';
const port = 8081;
const host = `localhost:${port}`;
const preferences = `shared_prefs/${packageName}_preferences.xml`;

function adb(serial, ...args) {
  const result = spawnSync('adb', ['-s', serial, ...args], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || result.stderr?.trim() || `adb ${args.join(' ')} failed`);
  }
  return result.stdout.trim();
}

function connectedEmulator() {
  const result = spawnSync('adb', ['devices'], {encoding: 'utf8', windowsHide: true});
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || result.stderr?.trim() || 'adb devices failed');
  }
  const connected = result.stdout
    .split(/\r?\n/)
    .map(line => line.match(/^(emulator-\d+)\s+device$/)?.[1])
    .filter(Boolean);
  const serial = process.env.ANDROID_SERIAL || (connected.length === 1 ? connected[0] : null);
  if (!serial || !connected.includes(serial)) {
    throw new Error('Conecta un solo emulador Android o define ANDROID_SERIAL.');
  }
  return serial;
}

function metroStatus() {
  return new Promise(resolve => {
    const request = http.get(`http://127.0.0.1:${port}/status`, {timeout: 2000}, response => {
      const root = response.headers['x-react-native-project-root'];
      response.resume();
      resolve({running: response.statusCode === 200, root});
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve({running: false}));
  });
}

function checkMetroRoot(status) {
  if (status.running && path.normalize(status.root || '').toLowerCase() !== appRoot.toLowerCase()) {
    throw new Error(`El puerto ${port} pertenece a otro proyecto: ${status.root || 'desconocido'}.`);
  }
}

async function waitForMetro(child) {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error(`Metro terminó con código ${child.exitCode}.`);
    }
    const status = await metroStatus();
    checkMetroRoot(status);
    if (status.running) return;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error('Metro no inició en 90 segundos.');
}

async function main() {
  const serial = connectedEmulator();
  if (!adb(serial, 'shell', 'pm', 'path', packageName)) {
    throw new Error(`La app ${packageName} no está instalada en ${serial}.`);
  }

  let status = await metroStatus();
  checkMetroRoot(status);
  let metro;
  if (!status.running) {
    console.log(`Iniciando Metro de Conductor en ${port}...`);
    metro = spawn(process.execPath, [path.join(appRoot, 'node_modules/react-native/cli.js'), 'start', '--port', String(port)], {
      cwd: appRoot,
      stdio: 'inherit',
      windowsHide: true,
    });
    await waitForMetro(metro);
  }

  adb(serial, 'reverse', `tcp:${port}`, `tcp:${port}`);
  let currentPreferences = '';
  try {
    currentPreferences = adb(serial, 'shell', 'run-as', packageName, 'cat', preferences);
  } catch (error) {
    if (!error.message.includes('No such file or directory')) throw error;
  }
  if (currentPreferences.includes('debug_http_host')) {
    adb(serial, 'shell', 'run-as', packageName, 'sed', '-i',
      `s#localhost:[0-9][0-9]*#${host}#`, preferences);
  }
  adb(serial, 'shell', 'am', 'force-stop', packageName);
  adb(serial, 'shell', 'am', 'start', '-n', `${packageName}/.MainActivity`);
  console.log(`Conductor abierto en ${serial} con Metro ${host}.`);
  if (metro) console.log('Mantén esta terminal abierta mientras uses la app de depuración.');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
