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
const { DynamoDBDocumentClient, ScanCommand, GetCommand } = await import('@aws-sdk/lib-dynamodb');
const db = DynamoDBDocumentClient.from(new DynamoDBClient({region,credentials:aws.credentials}));
const env=config.Environment.Variables;
let cursor;
let found=false;
do {
 const page=await db.send(new ScanCommand({TableName:env.PROVIDER_TABLE_NAME,FilterExpression:'email = :email',ExpressionAttributeValues:{':email':'benkin088+10@gmail.com'},ProjectionExpression:'id,userId,email',ExclusiveStartKey:cursor}));
 for(const provider of page.Items ?? []) {
  found=true;
  const profile=(await db.send(new GetCommand({TableName:env.DRIVER_PROFILE_TABLE_NAME,Key:{driverSub:provider.userId ?? provider.id},ConsistentRead:true}))).Item;
  const has=value=>typeof value==='string'&&value.trim().length>0;
  console.log(JSON.stringify({providerTable:env.PROVIDER_TABLE_NAME,profileTable:env.DRIVER_PROFILE_TABLE_NAME,providerId:provider.id,profileFound:!!profile,identityMatches:profile?.userId===(provider.userId??provider.id),fields:Object.fromEntries(['phone','firstName','lastName','city','curp','vehicleBrand','vehicleModel','vehicleYear','vehiclePlate','licenseNumberText','autoColor'].map(k=>[k,has(profile?.[k])])),financialFields:Object.fromEntries(['birthDate','rfc','addressLine1','addressLine2','state','postalCode'].map(k=>[k,has(profile?.financialProfile?.[k])])),documents:Object.fromEntries(Object.entries(profile?.documents??{}).map(([k,v])=>[k,has(v)])),agreementStored:!!profile?.stripeAgreementAcceptance?.date&&!!profile?.stripeAgreementAcceptance?.ip,phoneFormatValid:/^\+52\d{10}$/.test(profile?.phone??'')},null,2));
 }
 cursor=page.LastEvaluatedKey;
}while(cursor);
if(!found)throw Error('Provider not found');
