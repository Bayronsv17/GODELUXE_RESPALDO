import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sourceRoots = [join(root, 'scripts'), join(root, 'src')];
const forbidden = [
  /\bdynamodb\s+(?:put-item|update-item|delete-item|transact-write-items|batch-write-item)\b/i,
  /\b(?:Put|Update|Delete|TransactWrite|BatchWrite)Command\b/,
  /api\.stripe\.com\/v1\/[\s\S]{0,120}method\s*:\s*['"](?:POST|DELETE|PATCH|PUT)['"]/i,
  /\b(?:capture|refund|payout|transfer)\s*\(/i,
  /--apply\b/i,
];

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)]);
}

const violations = [];
for (const file of sourceRoots.flatMap(files).filter(file => ['.js', '.mjs', '.cjs'].includes(extname(file)))) {
  if (file.endsWith('verify-read-only.mjs')) continue;
  const text = readFileSync(file, 'utf8');
  for (const pattern of forbidden) {
    if (pattern.test(text)) violations.push(`${relative(root, file)}:${pattern}`);
  }
}
if (violations.length) {
  console.error(`READ_ONLY_GUARD_FAILED\n${violations.join('\n')}`);
  process.exitCode = 1;
} else {
  console.log('READ_ONLY_GUARD_OK');
}
