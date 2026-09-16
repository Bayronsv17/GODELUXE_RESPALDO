import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/protocol-http';
import { Sha256 } from '@aws-crypto/sha256-js';
import { createHash } from 'node:crypto';

// Scoped CloudFormation change: preserve the deployed template and all parameters.
const mode = process.argv[2];
const connectV2 = process.argv.includes('--connect-v2');
const customRegistration = process.argv.includes('--custom-registration') || connectV2;
const diagnostics = process.argv.includes('--diagnostics') || customRegistration;
const removeDiagnostics = process.argv.includes('--remove-diagnostics');
if (!['prepare', 'review', 'execute', 'status'].includes(mode)) throw new Error('Expected prepare, review, execute or status');
const local = JSON.parse(readFileSync(new URL('../../amplify/.config/local-aws-info.json', import.meta.url), 'utf8')).dev;
const aws = JSON.parse(readFileSync(local.awsConfigFilePath, 'utf8'));
const region = aws.region || 'us-east-1';
const hostname = `cloudformation.${region}.amazonaws.com`;
const signer = new SignatureV4({ credentials: aws.credentials, region, service: 'cloudformation', sha256: Sha256 });
const directory = new URL(connectV2 ? '../.verification/connect-v2/' : customRegistration ? '../.verification/custom-registration/' : diagnostics ? '../.verification/bank-diagnostics/' : '../.verification/bank-account-route/', import.meta.url);
const output = new URL(connectV2 ? '../dist/connect-v2/' : customRegistration ? '../dist/custom-registration/' : diagnostics ? '../dist/bank-diagnostics/' : '../dist/bank-account-route/', import.meta.url);
mkdirSync(directory, { recursive: true });
mkdirSync(output, { recursive: true });
const stack = 'godeluxe-driver-sandbox';
const changeSet = connectV2 ? 'driver-identity-verification-20260915' : customRegistration ? 'driver-custom-registration-20260915' : removeDiagnostics ? 'driver-wallet-remove-diagnostics-20260915' : diagnostics ? 'driver-wallet-bank-diagnostics-20260915' : 'driver-wallet-bank-account-20260915';
async function call(action, input) {
  const body = new URLSearchParams({ Action: action, Version: '2010-05-15', ...input }).toString();
  const signed = await signer.sign(new HttpRequest({ method: 'POST', protocol: 'https:', hostname, path: '/', headers: { host: hostname, 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' }, body }));
  const response = await fetch(`https://${hostname}/`, { method: 'POST', headers: signed.headers, body, signal: AbortSignal.timeout(30000) });
  const xml = await response.text();
  if (!response.ok) throw new Error(`CloudFormation HTTP ${response.status}: ${xml.match(/<Code>(.*?)<\/Code>/)?.[1] || 'error'}`);
  return xml;
}
const common = { StackName: stack, ChangeSetName: changeSet };
if (mode === 'prepare') {
  const baseline = readFileSync(removeDiagnostics ? new URL('baseline.yaml', directory) : new URL(diagnostics ? 'template.yaml' : 'deployed-template.yaml', diagnostics ? output : directory), 'utf8');
  const anchor = '        WalletConnectSession: { Type: HttpApi, Properties: { ApiId: !Ref DriverApi, Path: /driver/wallet/connect-session, Method: POST } }';
  const route = '        WalletBankAccount: { Type: HttpApi, Properties: { ApiId: !Ref DriverApi, Path: /driver/wallet/bank-account, Method: POST } }';
  if (!baseline.includes(anchor) || (!diagnostics && baseline.includes('WalletBankAccount:'))) throw new Error('Unexpected baseline');
  const template = diagnostics ? baseline : baseline.replace(anchor, `${anchor}\n${route}`);
  const identityAnchor = '        WalletBankAccount: { Type: HttpApi, Properties: { ApiId: !Ref DriverApi, Path: /driver/wallet/bank-account, Method: POST } }';
  if (connectV2 && !template.includes('WalletIdentityStatus:')) {
    const identityRoutes = `${identityAnchor}\n        WalletIdentityStatus: { Type: HttpApi, Properties: { ApiId: !Ref DriverApi, Path: /driver/wallet/identity, Method: GET } }\n        WalletIdentitySubmit: { Type: HttpApi, Properties: { ApiId: !Ref DriverApi, Path: /driver/wallet/identity, Method: POST } }`;
    if (!template.includes(identityAnchor)) throw new Error('Bank route anchor missing for identity routes');
    template = template.replace(identityAnchor, identityRoutes);
  }
  if (diagnostics && !removeDiagnostics) {
    const manifest = JSON.parse(readFileSync(new URL('manifest.json', output), 'utf8'));
    const zip = readFileSync(new URL(connectV2 ? 'driver-identity-verification.zip' : customRegistration ? 'driver-custom-registration.zip' : 'driver-bank-diagnostics.zip', output));
    if (createHash('sha256').update(zip).digest('hex') !== manifest.sha256) throw new Error('Artifact checksum mismatch');
    const host = `${manifest.bucket}.s3.${region}.amazonaws.com`;
    const s3Signer = new SignatureV4({ credentials: aws.credentials, region, service: 's3', sha256: Sha256 });
    const signed = await s3Signer.sign(new HttpRequest({ method: 'PUT', protocol: 'https:', hostname: host, path: `/${manifest.key}`, headers: { host, 'content-type': 'application/zip' }, body: zip }));
    const response = await fetch(`https://${host}/${manifest.key}`, { method: 'PUT', headers: signed.headers, body: zip, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`Artifact upload HTTP ${response.status}`);
  }
  writeFileSync(new URL('template.yaml', output), template);
  const parameters = baseline.split(/^Parameters:\s*$/m)[1]?.split(/^\S/m)[0];
  const names = [...parameters.matchAll(/^  ([A-Za-z0-9]+):/gm)].map(match => match[1]);
  if (!names.length) throw new Error('No baseline parameters');
  const input = { ...common, ChangeSetType: 'UPDATE', TemplateBody: template, 'Capabilities.member.1': 'CAPABILITY_IAM', Description: diagnostics ? 'Temporary payload-free bank-link diagnostics in DriverApiFunction only.' : 'Add authenticated driver wallet bank-account route; preserve deployed code and parameters.' };
  names.forEach((name, index) => {
    input[`Parameters.member.${index + 1}.ParameterKey`] = name;
    input[`Parameters.member.${index + 1}.UsePreviousValue`] = 'true';
  });
  writeFileSync(new URL('change-set-created.xml', directory), await call('CreateChangeSet', input));
  console.log(`Change set created: ${changeSet}; preserved ${names.length} parameters.`);
} else if (mode === 'review') {
  const xml = await call('DescribeChangeSet', common);
  writeFileSync(new URL('change-set-review.xml', directory), xml);
  console.log(`Review saved. Status: ${xml.match(/<Status>(.*?)<\/Status>/)?.[1]}`);
} else if (mode === 'execute') {
  // The reviewer must inspect the actual CloudFormation changes before this mode.
  const review = JSON.parse(readFileSync(new URL('approved-resource-scope.json', directory), 'utf8'));
  const xml = await call('DescribeChangeSet', common);
  if (xml !== readFileSync(new URL('change-set-review.xml', directory), 'utf8')) {
    // Request IDs vary. Compare only the changes and execution status.
    const changes = value => JSON.stringify([...value.matchAll(/<ResourceChange>([\s\S]*?)<\/ResourceChange>/g)].map(match => [...match[1].matchAll(/<([A-Za-z]+)>([^<>]*)<\/\1>/g)].map(leaf => `${leaf[1]}=${leaf[2]}`).sort().join('|')).sort());
    if (changes(xml) !== changes(readFileSync(new URL('change-set-review.xml', directory), 'utf8'))) throw new Error('Change set changed since review');
  }
  if (review.changeSet !== changeSet || review.route !== 'POST /driver/wallet/bank-account' || !xml.includes('<ExecutionStatus>AVAILABLE</ExecutionStatus>')) throw new Error('Missing reviewed scope or unavailable change set');
  await call('ExecuteChangeSet', common);
  console.log('CloudFormation change set execution started.');
} else {
  const xml = await call('DescribeStacks', { StackName: stack });
  console.log(`Stack status: ${xml.match(/<StackStatus>(.*?)<\/StackStatus>/)?.[1]}`);
}
