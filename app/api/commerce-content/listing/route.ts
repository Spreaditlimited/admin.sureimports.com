import { NextRequest } from 'next/server';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { prisma } from '@/lib/prisma';
import { listingKey } from '@/lib/commerce-content/listing';
import { readListingContent } from '@/lib/commerce-content/listing-store';
export async function GET(request:NextRequest){
 const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)return access.response;
 const kind=request.nextUrl.searchParams.get('kind'),id=request.nextUrl.searchParams.get('id')||'';
 if(kind!=='retail'&&kind!=='vehicle')return Response.json({message:'Choose a listing type'},{status:400});
 try{
  const key=listingKey(kind,id);
  const exists=kind==='vehicle'?await prisma.vehicle_models.findUnique({where:{slug:id},select:{slug:true}}):await prisma.store.findUnique({where:{pidProduct:id},select:{pidProduct:true}});
  if(!exists)return Response.json({message:'Listing not found'},{status:404});
  return Response.json({content:await readListingContent(prisma,key)},{headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
 }catch{return Response.json({message:'Listing content storage is unavailable. Please reload after the approved migration.'},{status:503,headers:{'Cache-Control':'private, no-store'}});}
}
