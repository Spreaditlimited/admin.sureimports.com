/** Local validation by default. --apply uploads private assets and inserts DRAFT records.
 * Requires explicit owner approval before --apply. Never publishes or deploys code.
 * Manifest and supplier originals must remain outside Git.
 */
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { v2 as cloud } from 'cloudinary';
import { PART_BYTES, savePartsManifest } from '../../lib/catalogs/catalogStorage.mjs';
import { validateCatalog } from '../../lib/catalogs/policy.mjs';
const path=process.argv.find(a=>a.startsWith('--manifest='))?.slice(11);
if(!path)throw new Error('Use --manifest=/absolute/private/path.json [--apply]');
const manifest=JSON.parse(await readFile(path,'utf8'));
const apply=process.argv.includes('--apply');
const records=manifest.records;
if(!Array.isArray(records)||!records.length)throw new Error('Manifest has no records');
const seen=new Set();
for(const r of records){
 validateCatalog({...r,status:'DRAFT',qaApproved:false});
 if(seen.has(r.slug))throw new Error(`Duplicate slug: ${r.slug}`);seen.add(r.slug);
 for(const [kind,file] of Object.entries(r.files)){
  if(!['source','public','cover'].includes(kind))throw new Error('Unknown file kind');
  const bytes=await readFile(file);if(!bytes.length||bytes.length>150*1024*1024)throw new Error(`Invalid file size: ${file}`);
  if(kind==='public'&&!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw new Error('Invalid PDF');
  if(kind==='cover'&&!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('Invalid PNG');
  if(kind==='source'&&r.sourceSha256&&createHash('sha256').update(bytes).digest('hex')!==r.sourceSha256)throw new Error(`Source checksum changed: ${r.slug}`);
 }
 if(!r.files.public||!r.files.cover||!Number.isInteger(r.pageCount)||r.pageCount<1)throw new Error(`Incomplete edition: ${r.slug}`);
}
console.log(`Validated ${records.length} drafts. ${apply?'Applying approved import.':'Dry run only; no uploads or database changes.'}`);
if(!apply)process.exit(0);
const actor=process.env.CATALOG_IMPORT_ACTOR;
if(!actor)throw new Error('Set CATALOG_IMPORT_ACTOR to the approving super admin pidUser');
cloud.config({cloud_name:process.env.CLOUDINARY_CLOUD_NAME,api_key:process.env.CLOUDINARY_API_KEY,api_secret:process.env.CLOUDINARY_API_SECRET,secure:true});
const db=new PrismaClient();
try{
 // The operator must be an existing super admin, not an arbitrary audit label.
 const admins=await db.$queryRaw`SELECT userStatus FROM admin WHERE pidUser=${actor}`;
 if(!['superadmin','L1'].includes(admins[0]?.userStatus))throw new Error('Import actor must be a super admin');
 for(const r of records){
  const found=await db.$queryRaw`SELECT id FROM catalog_library WHERE slug=${r.slug}`;
  if(found.length){console.log(`Skipped existing record: ${r.slug}`);continue;}
  const id=randomUUID(),assets={};
  for(const [kind,file] of Object.entries(r.files)){
   const public_id=`sureimports/catalog-library/${id}/${kind}/${randomUUID()}.${basename(file).split('.').pop().toLowerCase()}`;
   const bytes=await readFile(file);
   if(bytes.length>PART_BYTES){
    const root=public_id.replace(/\.[^.]+$/,''),parts=[];
    for(let start=0;start<bytes.length;start+=PART_BYTES){
     const part=bytes.subarray(start,Math.min(start+PART_BYTES,bytes.length)),partId=root+'/part-'+parts.length;
     await new Promise((resolve,reject)=>{const stream=cloud.uploader.upload_stream({resource_type:'raw',type:'authenticated',public_id:partId,overwrite:false},(e,r)=>e?reject(e):resolve(r));stream.end(part);});
     parts.push({id:partId,bytes:part.length});
    }
    assets[kind]=await savePartsManifest(cloud,root,parts);
   }else assets[kind]=(await new Promise((resolve,reject)=>cloud.uploader.upload_large(file,{resource_type:'raw',type:'authenticated',public_id,overwrite:false,chunk_size:6*1024*1024},(error,result)=>error?reject(error):resolve(result)))).public_id;
  }
  const data=validateCatalog({...r,status:'DRAFT',qaApproved:false}),size=(await stat(r.files.public)).size;
  const sourceHash=r.files.source?createHash('sha256').update(await readFile(r.files.source)).digest('hex'):null;
  await db.$transaction(async tx=>{
   await tx.$executeRaw`INSERT INTO catalog_library(id,slug,title,description,category,status,publicAsset,coverAsset,pageCount,fileBytes,pricingRate,pricingDate,updatedBy) VALUES(${id},${data.slug},${data.title},${data.description},${data.category},'DRAFT',${assets.public},${assets.cover},${r.pageCount},${size},${data.pricingRate},${data.pricingDate},${actor})`;
   await tx.$executeRaw`INSERT INTO catalog_supplier_private(catalogId,companyName,contactsJson,sourceAsset,sourceFilename,sourceSha256,notes) VALUES(${id},${data.companyName},${JSON.stringify(data.contacts)},${assets.source||null},${r.files.source?basename(r.files.source):null},${sourceHash},${data.notes})`;
   await tx.$executeRaw`INSERT INTO catalog_audit(id,catalogId,actor,action) VALUES(${randomUUID()},${id},${actor},'import-draft')`;
  });console.log(`Imported draft: ${r.slug}`);
 }
}finally{await db.$disconnect();}
