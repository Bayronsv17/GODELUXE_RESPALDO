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
const arn = config.Environment.Variables.STRIPE_SECRET_ARN;
if (!arn) throw Error('No Stripe secret ARN');
const secrets = new SecretsManagerClient({ region, credentials: aws.credentials });
const secretValue = (await secrets.send(new GetSecretValueCommand({ SecretId: arn }))).SecretString;
let key;
try { const value = JSON.parse(secretValue); key = value.STRIPE_SECRET_KEY ?? value.secretKey; } catch { key = secretValue; }
if (!key?.startsWith('sk_test_')) throw Error('Sandbox only');

const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand } = await import('@aws-sdk/lib-dynamodb');
const db=DynamoDBDocumentClient.from(new DynamoDBClient({region,credentials:aws.credentials}));
const sub='e478d488-3011-70bf-08e7-7a2a47e09027';
const provider=(await db.send(new GetCommand({TableName:config.Environment.Variables.PROVIDER_TABLE_NAME,Key:{id:sub},ConsistentRead:true}))).Item;
if(provider?.email!=='benkin088+10@gmail.com'||!provider.stripeAccountId)throw Error('Target provider mismatch');
const id=provider.stripeAccountId;
async function stripe(method,path,body){
 const res=await fetch('https://api.stripe.com'+path,{method,headers:{Authorization:'Bearer '+key,...(body?{'content-type':'application/x-www-form-urlencoded','idempotency-key':'sandbox-document-success-20260915-'+id}:{})},...(body?{body:body.toString()}:{})});
 const data=await res.json();if(!res.ok)throw Error(JSON.stringify({status:res.status,code:data.error?.code,param:data.error?.param,message:data.error?.message}));return data;
}
const before=await stripe('GET','/v1/accounts/'+id);
if(before.metadata?.driver_sub!==sub||before.controller?.requirement_collection!=='application')throw Error('Account ownership/configuration mismatch');
const v2res=await fetch('https://api.stripe.com/v2/core/accounts/'+id,{headers:{Authorization:'Bearer '+key,'Stripe-Version':'2026-07-29.dahlia'}});
const v2=await v2res.json();if(!v2res.ok||v2.livemode!==false)throw Error('Account is not confirmed sandbox');
const summarize=a=>({accountId:a.id,payoutsEnabled:a.payouts_enabled,chargesEnabled:a.charges_enabled,capabilities:a.capabilities,requirements:a.requirements,verificationStatus:a.individual?.verification?.status});
console.log(JSON.stringify({before:summarize(before)}));
if(process.argv.includes('--apply')){
 const form=new URLSearchParams({'individual[verification][document][front]':'file_identity_document_success'});
 const updated=await stripe('POST','/v1/accounts/'+id,form);
 console.log(JSON.stringify({submitted:summarize(updated)}));
}
const after=await stripe('GET','/v1/accounts/'+id);
console.log(JSON.stringify({after:summarize(after)}));
