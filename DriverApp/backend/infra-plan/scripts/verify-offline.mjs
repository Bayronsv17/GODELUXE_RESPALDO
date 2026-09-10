import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sourceRoots = [join(root, 'scripts'), join(root, 'src')];
const forbidden = [
  /from\s+['"]@aws-sdk\//,
  /from\s+['"]node:(?:child_process|http|https|net|tls|dns)['"]/,
  /\bfetch\s*\(/,
  /\bUpdateGraphqlApiCommand\b/,
  /['"]aws['"]\s*,\s*\[[^\]]*['"]appsync['"]/i,
  /\b(?:create|update|delete)GraphqlApi\b/i,
  /--apply\b/i,
];

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)]);
}

const violations = [];
for (const file of sourceRoots.flatMap(files).filter(file => ['.js', '.mjs', '.cjs'].includes(extname(file)))) {
  if (file.endsWith('verify-offline.mjs')) continue;
  const text = readFileSync(file, 'utf8');
  for (const pattern of forbidden) {
    if (pattern.test(text)) violations.push(`${relative(root, file)}:${pattern}`);
  }
}

if (violations.length) {
  console.error(`OFFLINE_GUARD_FAILED\n${violations.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log('OFFLINE_GUARD_OK');
}
