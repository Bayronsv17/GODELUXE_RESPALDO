import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'node_modules/@react-native-community/geolocation/android/src/main/java/com/reactnativecommunity/geolocation/PlayServicesLocationManager.java');
const source = fs.readFileSync(file, 'utf8');
const marker = '// GO DELUXE: unregister this request, never a shared mutable callback.';
if (!source.includes(marker)) {
  const target = /mFusedLocationClient\.removeLocationUpdates\(mSingleLocationCallback\);\r?\n\s*mSingleLocationCallback = null;/;
  if (!target.test(source)) throw new Error('Geolocation callback patch target changed; review the native implementation.');
  // Concurrent getCurrentPosition requests overwrite mSingleLocationCallback.
  // The first result used to remove another request and null the shared field;
  // a later result then crashed Android with "Listener must not be null".
  fs.writeFileSync(file, source.replace(target, `${marker}\n                mFusedLocationClient.removeLocationUpdates(this);`));
  console.log('Patched Android geolocation request cleanup');
}
