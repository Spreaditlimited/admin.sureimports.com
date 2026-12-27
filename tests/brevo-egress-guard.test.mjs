import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
function* sources(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){if(entry.isSymbolicLink()||['node_modules','.git','.next','tests','deliverables','output','ops','generated'].includes(entry.name))continue;const p=join(dir,entry.name);if(entry.isDirectory())yield* sources(p);else if(/\.(?:[cm]?js|[cm]?ts|tsx)$/.test(p))yield p;}}
test('application and operator sources use the relay boundary for Brevo',()=>{
 for(const p of sources(root)){
  if(p.endsWith('/brevo-transport.mjs'))continue;
  const source=readFileSync(p,'utf8'),name=relative(root,p);
  if(!source.includes('api.brevo.com'))continue;
  assert.match(source,/brevoFetch/,name+' must use the relay transport');
  assert.doesNotMatch(source,/['"]api-key['"]\s*:/,name+' must not carry a raw provider credential');
  assert.doesNotMatch(source,/\bfetch\(\s*[`'" ]https:\/\/api\.brevo\.com/,name+' must not call Brevo directly');
 }
});
