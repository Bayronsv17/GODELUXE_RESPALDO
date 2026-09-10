import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const dependencyRoot = fileURLToPath(new URL('../../../../.main-security/node_modules/', import.meta.url));
const esbuild = require(`${dependencyRoot}/esbuild`);
await esbuild.build({
  entryPoints: [fileURLToPath(new URL('../src/createPaymentIntent/handler.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('../dist/test-only/capture.mjs', import.meta.url)),
  bundle: true, format: 'esm', platform: 'node', target: 'node20', nodePaths: [dependencyRoot],
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  plugins: [{ name: 'test-auth-fixture', setup(build) {
    build.onResolve({ filter: /^aws-jwt-verify$/ }, () => ({ path: 'auth-fixture', namespace: 'fixture' }));
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
      contents: "export const CognitoJwtVerifier = { create: () => ({ verify: async () => ({ sub: 'passenger-fixture' }) }) };",
      loader: 'js',
    }));
  } }],
});
