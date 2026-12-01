import test from 'node:test';
import assert from 'node:assert/strict';
import {validateParts,openCatalogAsset,PART_BYTES} from '../lib/catalogs/catalogStorage.mjs';
const root='sureimports/catalog-library/123/public/456',reference='chunks:'+root+'/index.json';
test('private file parts reject cross-catalog references and invalid totals',()=>{
 const parts=[{id:root+'/part-0',bytes:2},{id:root+'/part-1',bytes:3}];
 assert.equal(validateParts(reference,{bytes:5,parts}).length,2);
 assert.throws(()=>validateParts(reference,{bytes:6,parts}));
 assert.throws(()=>validateParts(reference,{bytes:5,parts:[{id:'other/private',bytes:5}]}));
 assert.throws(()=>validateParts(reference,{bytes:PART_BYTES+1,parts:[{id:root+'/part-0',bytes:PART_BYTES+1}]}));
});
test('multipart downloads preserve every byte and reject truncated parts',async()=>{
 const original=globalThis.fetch;
 const cloud={utils:{private_download_url:id=>id}};
 const manifest={bytes:5,parts:[{id:root+'/part-0',bytes:2},{id:root+'/part-1',bytes:3}]};
 try{
  globalThis.fetch=async id=>new Response(id.endsWith('index.json')?JSON.stringify(manifest):id.endsWith('part-0')?'ab':'cde');
  assert.equal(await (await openCatalogAsset(cloud,reference)).text(),'abcde');
  globalThis.fetch=async id=>new Response(id.endsWith('index.json')?JSON.stringify(manifest):'a');
  await assert.rejects((await openCatalogAsset(cloud,reference)).text(),/Incomplete/);
 }finally{globalThis.fetch=original;}
});
