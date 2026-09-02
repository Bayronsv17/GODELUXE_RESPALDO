import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));

const getLocalAmplifyCredentials = () => {
  const localEnvInfoPath = path.join(projectRoot, 'amplify', '.config', 'local-env-info.json');
  const localAwsInfoPath = path.join(projectRoot, 'amplify', '.config', 'local-aws-info.json');
  if (!fs.existsSync(localEnvInfoPath) || !fs.existsSync(localAwsInfoPath)) return undefined;
  const environment = readJson(localEnvInfoPath).envName;
  const awsConfigPath = readJson(localAwsInfoPath)[environment]?.awsConfigFilePath;
  if (!awsConfigPath || !fs.existsSync(awsConfigPath)) return undefined;
  return readJson(awsConfigPath).credentials;
};

const creds = getLocalAmplifyCredentials();
if (!creds) {
  console.error('No AWS credentials found');
  process.exit(1);
}

function hmac(key, str) {
  return crypto.createHmac('sha256', key).update(str, 'utf8').digest();
}

function hash(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function getSignatureKey(key, dateStamp, regionName, serviceName) {
  const kDate = hmac('AWS4' + key, dateStamp);
  const kRegion = hmac(kDate, regionName);
  const kService = hmac(kRegion, serviceName);
  const kSigning = hmac(kService, 'aws4_request');
  return kSigning;
}

async function signedAwsRequest({ service, region, host, path: reqPath, method, queryParams = {}, body = '', headers = {} }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = hash(body);

  const canonicalQuery = Object.keys(queryParams).sort().map(k => `${encodeURIComponent(k)}=${encodeURIComponent(queryParams[k])}`).join('&');

  const allHeaders = {
    host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    ...(creds.sessionToken ? { 'x-amz-security-token': creds.sessionToken } : {}),
    ...headers,
  };

  const sortedHeaderKeys = Object.keys(allHeaders).map(k => k.toLowerCase()).sort();
  const canonicalHeaders = sortedHeaderKeys.map(k => `${k}:${allHeaders[k].trim()}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = `${method}\n${reqPath}\n${canonicalQuery}\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const algorithm = 'AWS4-HMAC-SHA256';
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = `${algorithm}\n${amzDate}\n${credentialScope}\n${hash(canonicalRequest)}`;

  const signingKey = getSignatureKey(creds.secretAccessKey, dateStamp, region, service);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  const authHeader = `${algorithm} Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(`https://${host}${reqPath}${canonicalQuery ? '?' + canonicalQuery : ''}`, {
    method,
    headers: {
      ...allHeaders,
      Authorization: authHeader,
    },
    body: method !== 'GET' && method !== 'HEAD' ? body : undefined,
  });

  const text = await res.text();
  return { status: res.status, text };
}

async function main() {
  console.log('Listing S3 buckets...');
  const s3Res = await signedAwsRequest({
    service: 's3',
    region: 'us-east-1',
    host: 's3.us-east-1.amazonaws.com',
    path: '/',
    method: 'GET',
  });
  console.log('S3 Buckets:');
  const bucketMatches = [...s3Res.text.matchAll(/<Name>(.*?)<\/Name>/g)].map(m => m[1]);
  console.log(bucketMatches);

  const roleName = 'amplify-goDeluxe-christia-amplifyAuthauthenticatedU-YJK839xcllyM';
  console.log('\nChecking IAM Inline Policies for', roleName);
  const iamInlineRes = await signedAwsRequest({
    service: 'iam',
    region: 'us-east-1',
    host: 'iam.amazonaws.com',
    path: '/',
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
    },
    body: `Action=ListRolePolicies&RoleName=${encodeURIComponent(roleName)}&Version=2010-05-08`,
  });
  console.log('IAM Inline Policies:', iamInlineRes.text);

  // Now let's attach the S3 permissions policy for driver documents to this role!
  const bucketName = 'godeluxe048f98d0a48e49a39fdb719ef4f9173f0bce8-dev';
  const policyDocument = JSON.stringify({
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Action: [
          's3:GetObject',
          's3:PutObject',
          's3:DeleteObject',
        ],
        Resource: [
          `arn:aws:s3:::${bucketName}/*`,
        ],
      },
      {
        Effect: 'Allow',
        Action: [
          's3:ListBucket',
        ],
        Resource: [
          `arn:aws:s3:::${bucketName}`,
        ],
      },
    ],
  });

  console.log(`\nAdding S3 policy for ${bucketName} to role ${roleName}...`);
  const putPolicyRes = await signedAwsRequest({
    service: 'iam',
    region: 'us-east-1',
    host: 'iam.amazonaws.com',
    path: '/',
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
    },
    body: `Action=PutRolePolicy&PolicyDocument=${encodeURIComponent(policyDocument)}&PolicyName=DriverDocumentsS3Access&RoleName=${encodeURIComponent(roleName)}&Version=2010-05-08`,
  });
  console.log('PutRolePolicy status:', putPolicyRes.status, putPolicyRes.text);
}

main().catch(console.error);
