import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const require = createRequire(import.meta.url);
// Reuse installed build dependencies without modifying the reference worktree.
const dependencyRoot = fileURLToPath(new URL('../../../.main-security/node_modules/', import.meta.url));
const esbuild = require(`${dependencyRoot}/esbuild`);
const entries = {
  capture: 'createPaymentIntent/handler.ts', webhook: 'stripeWebhook/handler.ts',
  stale: 'captureStalePayments/handler.ts', settlement: '_shared/capturedTripSettlement.ts',
};
const manifest = [];
for (const [name, source] of Object.entries(entries)) {
  const output = new URL(`dist/${name}/index.mjs`, import.meta.url);
  mkdirSync(new URL(`dist/${name}/`, import.meta.url), { recursive: true });
  await esbuild.build({
    entryPoints: [fileURLToPath(new URL(`src/${source}`, import.meta.url))],
    outfile: fileURLToPath(output), bundle: true, format: 'esm', platform: 'node',
    target: 'node20', sourcemap: true, nodePaths: [dependencyRoot],
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  });
  manifest.push({ name, source, sha256: createHash('sha256').update(readFileSync(output)).digest('hex') });
}
writeFileSync(new URL('dist/build.json', import.meta.url), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest, null, 2));
