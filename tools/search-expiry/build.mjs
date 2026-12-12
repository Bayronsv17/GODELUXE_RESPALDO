import {createRequire} from 'node:module';
import {mkdirSync,readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
const dependencies=fileURLToPath(new URL('../../node_modules/',import.meta.url));
// Reuse a verified cached native binary if npm's optional-dependency link is
// missing. Do not install packages into the main reference worktree.
if(process.platform==='win32'&&!existsSync(`${dependencies}/@esbuild/win32-x64/esbuild.exe`)){
  const version=JSON.parse(readFileSync(`${dependencies}/esbuild/package.json`,'utf8')).version;
  const candidate=readdirSync(`${dependencies}/@esbuild`).filter(x=>x.startsWith('.win32-x64-'))
    .map(x=>`${dependencies}/@esbuild/${x}/esbuild.exe`)
    .find(x=>spawnSync(x,['--version'],{encoding:'utf8'}).stdout?.trim()===version);
  if(!candidate)throw Error('Matching Windows esbuild binary unavailable');
  process.env.ESBUILD_BINARY_PATH=candidate;
}
const esbuild=require(`${dependencies}/esbuild`);
const sourceRoot=new URL('../../amplify/functions/',import.meta.url);
const entries={core:'_shared/searchPaymentExpiry.ts',api:'searchExpiry/api.ts',sweep:'searchExpiry/sweep.ts',
  'entry-api':'searchExpiry/entry-api.ts','entry-sweep':'searchExpiry/entry-sweep.ts'};
const outputs=[];
for(const [name,entry] of Object.entries(entries)){
  const output=new URL(`dist/${name}/index.mjs`,import.meta.url);
  mkdirSync(new URL(`dist/${name}/`,import.meta.url),{recursive:true});
  await esbuild.build({entryPoints:[fileURLToPath(new URL(entry,sourceRoot))],outfile:fileURLToPath(output),bundle:true,
    format:'esm',platform:'node',target:'node22',nodePaths:[dependencies],external:['./legacy.mjs'],
    banner:{js:"import {createRequire as __createRequire} from 'node:module'; const require=__createRequire(import.meta.url);"}});
  outputs.push({name,entry,sha256:createHash('sha256').update(readFileSync(output)).digest('hex')});
}
writeFileSync(new URL('dist/build.json',import.meta.url),JSON.stringify(outputs,null,2));
console.log(JSON.stringify(outputs,null,2));
