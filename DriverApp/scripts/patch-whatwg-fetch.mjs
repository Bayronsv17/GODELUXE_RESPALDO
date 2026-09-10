import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'node_modules/whatwg-fetch/fetch.js',
  'node_modules/whatwg-fetch/dist/fetch.umd.js',
];

for (const relative of files) {
  const file = path.join(root, relative);
  const original = fs.readFileSync(file, 'utf8');
  if (original.includes("if (xhr.status === 0)")) continue;
  const isUmd = relative.includes('/dist/');
  const from = isUmd
    ? /          options\.status = xhr\.status;\n        }\n        options\.url = 'responseURL' in xhr \? xhr\.responseURL : options\.headers\.get\('X-Request-URL'\);\n/
    : /        options\.status = xhr\.status;\n      }\n      options\.url = 'responseURL' in xhr \? xhr\.responseURL : options\.headers\.get\('X-Request-URL'\)\n/;
  const to = isUmd
    ? `          if (xhr.status === 0) {\n            setTimeout(function() {\n              reject(new TypeError('Network request failed'));\n            }, 0);\n            return;\n          }\n          options.status = xhr.status;\n        }\n        options.url = 'responseURL' in xhr ? xhr.responseURL : options.headers.get('X-Request-URL');\n`
    : `        if (xhr.status === 0) {\n          setTimeout(function() {\n            reject(new TypeError('Network request failed'))\n          }, 0)\n          return\n        }\n        options.status = xhr.status;\n      }\n      options.url = 'responseURL' in xhr ? xhr.responseURL : options.headers.get('X-Request-URL')\n`;
  if (!from.test(original)) throw new Error(`whatwg-fetch patch target not found: ${relative}`);
  fs.writeFileSync(file, original.replace(from, to));
  console.log(`Patched ${relative}`);
}
