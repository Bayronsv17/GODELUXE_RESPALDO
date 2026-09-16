import { readFileSync } from 'node:fs';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/protocol-http';
import { Sha256 } from '@aws-crypto/sha256-js';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
const local = JSON.parse(readFileSync(new URL('../../amplify/.config/local-aws-info.json', import.meta.url), 'utf8')).dev;
const aws = JSON.parse(readFileSync(local.awsConfigFilePath, 'utf8'));
const region = 'us-east-1';
const host = `lambda.${region}.amazonaws.com`;
const path = '/2015-03-31/functions/godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W/configuration';
const signer = new SignatureV4({ credentials: aws.credentials, region, service: 'lambda', sha256: Sha256 });
const signed = await signer.sign(new HttpRequest({ method: 'GET', protocol: 'https:', hostname: host, path, headers: { host } }));
const response = await fetch(`https://${host}${path}`, { headers: signed.headers });
if (!response.ok) throw Error(`Lambda HTTP ${response.status}`);
const config = await response.json();

const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand } = await import('@aws-sdk/lib-dynamodb');
const db = DynamoDBDocumentClient.from(new DynamoDBClient({region, credentials:aws.credentials}));
let cursor;
do {
 const page=await db.send(new ScanCommand({TableName:config.Environment.Variables.DRIVER_PROFILE_TABLE_NAME,ProjectionExpression:'#p, createdAt',ExpressionAttributeNames:{'#p':'phone'},ExclusiveStartKey:cursor}));
 for(const item of page.Items ?? []) {
 const phone=typeof item.phone==='string'?item.phone:'';
 console.log(JSON.stringify({createdAt:item.createdAt,length:phone.length,hasPlus:phone.startsWith('+'),mexicanE164:/^\+52\d{10}$/.test(phone),digits:phone.replace(/\D/g,'').length,hasWhitespace:/\s/.test(phone),last2:phone.slice(-2)}));
 }
 cursor=page.LastEvaluatedKey;
}while(cursor);
