import { withAdminActivity } from '@/lib/activity/route';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireCatalogAdmin, privateHeaders } from '@/lib/catalogs/admin';
import { validateCatalog, assertPublishable } from '@/lib/catalogs/policy.mjs';
export const dynamic='force-dynamic';
export async function GET(){
 const access=await requireCatalogAdmin();if(!access.ok)return access.response;
 const rows=await prisma.$queryRaw`SELECT c.*,s.companyName,s.contactsJson,s.sourceFilename,s.sourceSha256,s.notes FROM catalog_library c JOIN catalog_supplier_private s ON s.catalogId=c.id ORDER BY c.updatedAt DESC`;
 return NextResponse.json(rows,{headers:privateHeaders});
}
 async function activityPOST(request:Request){
 const access=await requireCatalogAdmin();if(!access.ok)return access.response;
 try{
 const body=await request.json(),data=validateCatalog(body);const id=body.id||randomUUID();
 if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('Invalid ID');
 await prisma.$transaction(async tx=>{
 const rows=await tx.$queryRaw<any[]>`SELECT * FROM catalog_library WHERE id=${id} FOR UPDATE`;
 const current=rows[0];if(current&&current.version!==body.version)throw new Error('Record changed. Refresh before saving.');
 assertPublishable(data,current||{});
 if(current){
 await tx.$executeRaw`UPDATE catalog_library SET slug=${data.slug},title=${data.title},description=${data.description},category=${data.category},status=${data.status},pricingRate=${data.pricingRate},pricingDate=${data.pricingDate},qaApproved=${data.qaApproved},version=version+1,updatedBy=${access.admin.pidUser},updatedAt=NOW(3) WHERE id=${id}`;
 await tx.$executeRaw`UPDATE catalog_supplier_private SET companyName=${data.companyName},contactsJson=${JSON.stringify(data.contacts)},notes=${data.notes} WHERE catalogId=${id}`;
 }else{
 await tx.$executeRaw`INSERT INTO catalog_library (id,slug,title,description,category,status,pricingRate,pricingDate,updatedBy) VALUES (${id},${data.slug},${data.title},${data.description},${data.category},'DRAFT',${data.pricingRate},${data.pricingDate},${access.admin.pidUser})`;
 await tx.$executeRaw`INSERT INTO catalog_supplier_private (catalogId,companyName,contactsJson,notes) VALUES (${id},${data.companyName},${JSON.stringify(data.contacts)},${data.notes})`;
 }
 await tx.$executeRaw`INSERT INTO catalog_audit(id,catalogId,actor,action) VALUES (${randomUUID()},${id},${access.admin.pidUser},${current?'save-'+data.status:'create-draft'})`;
 });return NextResponse.json({id},{headers:privateHeaders});
 }catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Save failed'},{status:400,headers:privateHeaders});}
}

export const POST = withAdminActivity('/api/catalogs', activityPOST);
