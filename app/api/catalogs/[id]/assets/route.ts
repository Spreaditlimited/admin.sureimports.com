import { withAdminActivity } from '@/lib/activity/route';
import { PART_BYTES, MAX_BYTES, savePartsManifest, openCatalogAsset } from '@/lib/catalogs/catalogStorage.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCloudinary } from '@/lib/cloudinary/config';
import { requireCatalogAdmin, privateHeaders } from '@/lib/catalogs/admin';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
 async function activityPOST(request:Request,{params}:Context){
 const access=await requireCatalogAdmin();if(!access.ok)return access.response;
 try {
 const {id}=await params;const body=await request.json();const kind=body.kind;
 if(!/^[a-f0-9-]{36}$/.test(id)||!['source','public','cover'].includes(kind))throw new Error('Invalid asset');
 const rows=await prisma.$queryRaw<any[]>`SELECT id,version,status FROM catalog_library WHERE id=${id}`;
 if(!rows.length)throw new Error('Save a draft first');
 const cloud=getCloudinary();
 if(body.action==='sign'){
 const ext=kind==='cover'?'png':'pdf';
 if(kind==='source'&&!['pdf','xlsx','xls','jpg','jpeg','png'].includes(body.extension))throw new Error('Unsupported source format');
 const public_id=`sureimports/catalog-library/${id}/${kind}/${randomUUID()}.${kind==='source'?body.extension:ext}`;
 const bytes=Number(body.bytes);if(!Number.isInteger(bytes)||bytes<1||bytes>MAX_BYTES)throw new Error('File must be under 150 MB');
 const timestamp=Math.floor(Date.now()/1000);
 if(bytes>PART_BYTES){
  const root=public_id.replace(/\.[^.]+$/,'');const parts:Array<{public_id:string;timestamp:number;type:string;overwrite:boolean;signature:string;bytes:number}>=[];
  for(let offset=0;offset<bytes;offset+=PART_BYTES){const params={public_id:root+'/part-'+parts.length,timestamp,type:'authenticated',overwrite:false};parts.push({...params,signature:cloud.utils.api_sign_request(params,cloud.config().api_secret!),bytes:Math.min(PART_BYTES,bytes-offset)});}
  return NextResponse.json({public_id:'chunks:'+root+'/index.json',parts,apiKey:cloud.config().api_key,cloudName:cloud.config().cloud_name,version:rows[0].version},{headers:privateHeaders});
 }
 const signed={public_id,timestamp,type:'authenticated',overwrite:false};
 return NextResponse.json({...signed,signature:cloud.utils.api_sign_request(signed,cloud.config().api_secret!),apiKey:cloud.config().api_key,cloudName:cloud.config().cloud_name,version:rows[0].version},{headers:privateHeaders});
 }
 const reference=String(body.publicId||''),isParts=reference.startsWith('chunks:');
 const rawId=isParts?reference.slice(7):reference;
 if(body.action!=='attach'||!rawId.startsWith(`sureimports/catalog-library/${id}/${kind}/`)||rawId.includes('..'))throw new Error('Invalid upload reference');
 let bytes=0;
 if(isParts){
  if(!rawId.endsWith('/index.json')||!Number.isInteger(body.partCount)||body.partCount<2||body.partCount>8)throw new Error('Invalid parts');
  const root=rawId.slice(0,-11),parts=[];
  for(let i=0;i<body.partCount;i++){const partId=root+'/part-'+i;const part=await cloud.api.resource(partId,{resource_type:'raw',type:'authenticated'});if(!part.bytes||part.bytes>PART_BYTES)throw new Error('Invalid file part');parts.push({id:partId,bytes:part.bytes});bytes+=part.bytes;}
  if(bytes>MAX_BYTES)throw new Error('File exceeds 150 MB');
  await savePartsManifest(cloud,root,parts);
 }else{const asset=await cloud.api.resource(rawId,{resource_type:'raw',type:'authenticated'});bytes=asset.bytes;}
 if(!bytes||bytes>MAX_BYTES)throw new Error('File must be under 150 MB');
 const file=await openCatalogAsset(cloud,reference);if(!file.body)throw new Error('Could not verify the uploaded file');
 const reader=file.body.getReader(),hash=createHash('sha256');let total=0,head=Buffer.alloc(0);
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>150*1024*1024)throw new Error('File exceeds 150 MB');hash.update(value);if(head.length<8)head=Buffer.concat([head,Buffer.from(value).subarray(0,8-head.length)]);}}finally{await reader.cancel();}
 if(total!==bytes)throw new Error('Incomplete upload');
 if(kind==='public'&&head.subarray(0,5).toString()!=='%PDF-')throw new Error('Customer edition must be a PDF');
 if(kind==='cover'&&!head.equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('Cover must be a PNG');
 const sha256=hash.digest('hex');
 const pageCount=Number(body.pageCount||0);
 if(kind==='public'&&(!Number.isInteger(pageCount)||pageCount<1||pageCount>3000))throw new Error('Enter the PDF page count');
 await prisma.$transaction(async tx=>{
 const locked=await tx.$queryRaw<any[]>`SELECT version FROM catalog_library WHERE id=${id} FOR UPDATE`;
 if(locked[0]?.version!==body.version)throw new Error('Record changed. Refresh and upload again.');
 if(kind==='source')await tx.$executeRaw`UPDATE catalog_supplier_private SET sourceAsset=${body.publicId},sourceSha256=${sha256},sourceFilename=${String(body.filename||'original').slice(0,255)} WHERE catalogId=${id}`;
 if(kind==='public')await tx.$executeRaw`UPDATE catalog_library SET publicAsset=${body.publicId},publicDeliveryType='authenticated',pageCount=${pageCount},fileBytes=${bytes} WHERE id=${id}`;
 if(kind==='cover')await tx.$executeRaw`UPDATE catalog_library SET coverAsset=${body.publicId},legacyCoverUrl=NULL WHERE id=${id}`;
 await tx.$executeRaw`UPDATE catalog_library SET status='DRAFT',qaApproved=FALSE,version=version+1,updatedAt=NOW(3),updatedBy=${access.admin.pidUser} WHERE id=${id}`;
 await tx.$executeRaw`INSERT INTO catalog_audit(id,catalogId,actor,action) VALUES (${randomUUID()},${id},${access.admin.pidUser},${'upload-'+kind})`;
 });return NextResponse.json({ok:true},{headers:privateHeaders});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Upload failed'},{status:400,headers:privateHeaders});}
}

export const POST = withAdminActivity('/api/catalogs/[id]/assets', activityPOST);
