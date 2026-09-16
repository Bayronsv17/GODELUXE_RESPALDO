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


const logsHost='logs.us-east-1.amazonaws.com';
const logsSigner=new SignatureV4({credentials:aws.credentials,region,service:'logs',sha256:Sha256});
const body=JSON.stringify({logGroupName:'/aws/lambda/godeluxe-driver-sandbox-DriverApiFunction-eBs5Ai1mr08W',startTime:Date.now()-3600000,filterPattern:'"Stripe Error"',limit:50});
const req=await logsSigner.sign(new HttpRequest({method:'POST',protocol:'https:',hostname:logsHost,path:'/',headers:{host:logsHost,'content-type':'application/x-amz-json-1.1','x-amz-target':'Logs_20140328.FilterLogEvents'},body}));
const res=await fetch('https://'+logsHost+'/',{method:'POST',headers:req.headers,body});
if(!res.ok)throw Error('Logs HTTP '+res.status);
const page=await res.json();
for(const e of page.events??[]){const start=e.message.indexOf('{');if(start<0)continue;try{const p=JSON.parse(e.message.slice(start));const error=p.error??p;console.log(JSON.stringify({at:new Date(e.timestamp).toISOString(),code:error.code,type:error.type,param:error.param,message:String(error.message??'').replace(/\+?\d{7,}/g,'[number]'),requestId:error.request_id}));}catch{console.log('Unparsed Stripe error omitted')}}
