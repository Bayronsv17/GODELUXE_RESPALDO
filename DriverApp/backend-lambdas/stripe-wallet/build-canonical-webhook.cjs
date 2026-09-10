'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const dependencyRoot = path.resolve(__dirname, '../../../.main-security/node_modules');
const esbuild = require(path.join(dependencyRoot, 'esbuild'));

(async () => {
    const source = fs.readFileSync(path.resolve(__dirname,
        '../../backend/payment-settlement/src/_shared/capturedTripSettlement.ts'), 'utf8');
    const compiled = await esbuild.transform(source, { loader: 'ts', format: 'cjs', target: 'node20' });
    fs.writeFileSync(path.join(__dirname, 'captured-trip-settlement.cjs'), compiled.code);
    // Run the existing settlement contract tests against the same current source.
    const settlementTestDir = path.resolve(__dirname, '../../backend/payment-settlement/dist/settlement');
    fs.mkdirSync(settlementTestDir, { recursive: true });
    const esm = await esbuild.transform(source, { loader: 'ts', format: 'esm', target: 'node20' });
    fs.writeFileSync(path.join(settlementTestDir, 'index.mjs'), esm.code);
    const stage = path.join(__dirname, 'dist/canonical-webhook');
    fs.mkdirSync(stage, { recursive: true });
    const files = ['index.js', 'canonical-webhook.js', 'captured-trip-settlement.cjs', 'security.js', 'performance-helpers.js'];
    const manifest = files.map(name => {
        const contents = fs.readFileSync(path.join(__dirname, name));
        fs.writeFileSync(path.join(stage, name), contents);
        return { name, sha256: crypto.createHash('sha256').update(contents).digest('hex') };
    });
    fs.writeFileSync(path.join(__dirname, 'dist/canonical-webhook-manifest.json'), JSON.stringify(manifest, null, 2));
    console.log('Canonical webhook staged: ' + stage);
})().catch(error => { console.error(error); process.exitCode = 1; });
