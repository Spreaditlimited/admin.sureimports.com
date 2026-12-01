// Large documents are stored losslessly as private parts, streamed as one file.
export const PART_BYTES=19*1024*1024;
export const MAX_BYTES=150*1024*1024;
export function validateParts(reference,manifest){
 const root=reference.slice(7).replace(/index\.json$/,'');
 if(!reference.startsWith('chunks:sureimports/catalog-library/')||!reference.endsWith('/index.json')||reference.includes('..')||!Array.isArray(manifest.parts)||!manifest.parts.length||manifest.parts.length>8)throw Error('Invalid catalog parts');
 let total=0;
 for(const [i,p] of manifest.parts.entries()){
  if(p.id!==root+`part-${i}`||!Number.isInteger(p.bytes)||p.bytes<1||p.bytes>PART_BYTES)throw Error('Invalid catalog part');
  total+=p.bytes;
 }
 if(total!==manifest.bytes||total>MAX_BYTES)throw Error('Invalid catalog size');
 return manifest.parts;
}
async function fetchAsset(cloud,id,type='authenticated'){
 const url=cloud.utils.private_download_url(id,'',{resource_type:'raw',type,expires_at:Math.floor(Date.now()/1000)+120});
 const response=await fetch(url,{cache:'no-store'});
 if(!response.ok||!response.body)throw Error('Catalog file unavailable');
 return response;
}
export async function openCatalogAsset(cloud,reference,type='authenticated'){
 if(!reference.startsWith('chunks:'))return fetchAsset(cloud,reference,type);
 const index=await fetchAsset(cloud,reference.slice(7));
 const raw=await index.text();if(raw.length>16384)throw Error('Invalid catalog manifest');
 const parts=validateParts(reference,JSON.parse(raw));let next=0,reader=null,received=0;
 return new Response(new ReadableStream({
  async pull(controller){try{while(true){
   if(!reader){if(next===parts.length){controller.close();return;}reader=(await fetchAsset(cloud,parts[next].id)).body.getReader();received=0;}
   const result=await reader.read();
   if(result.done){if(received!==parts[next].bytes)throw Error('Incomplete catalog part');reader=null;next++;continue;}
   received+=result.value.byteLength;if(received>parts[next].bytes)throw Error('Invalid catalog part length');controller.enqueue(result.value);return;
  }}catch(e){controller.error(e);await reader?.cancel();}},
  async cancel(){await reader?.cancel();}
 }));
}
export async function savePartsManifest(cloud,root,parts){
 const reference='chunks:'+root+'/index.json',manifest={bytes:parts.reduce((sum,p)=>sum+p.bytes,0),parts};
 validateParts(reference,manifest);
 await new Promise((resolve,reject)=>{const stream=cloud.uploader.upload_stream({resource_type:'raw',type:'authenticated',public_id:reference.slice(7),overwrite:false},(error,result)=>error?reject(error):resolve(result));stream.end(Buffer.from(JSON.stringify(manifest)));});
 return reference;
}
