import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';

type PricingRow={draftAllowanceNgn:string;draftMarkupNgn:string;publishedRateNgnPerUsd:string|null;publishedAllowanceNgn:string|null;publishedMarkupNgn:string|null;publishedAt:Date|null};
const money=(value:unknown)=>{const n=Number(value);return typeof value==='string'&&/^\d+(?:\.\d{1,2})?$/.test(value)&&Number.isFinite(n)&&n>=0&&n<=1000000?n:null};
export async function GET(){
 const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)return access.response;
 try{
  const [rows,rate]=await Promise.all([prisma.$queryRaw<PricingRow[]>`SELECT draftAllowanceNgn,draftMarkupNgn,publishedRateNgnPerUsd,publishedAllowanceNgn,publishedMarkupNgn,publishedAt FROM wholesale_phone_pricing WHERE id=1`,prisma.exchange_rate.findUnique({where:{id:1},select:{exNairaToDollar:true}})]);
  return NextResponse.json({settings:rows[0]||null,currentRateNgnPerUsd:Number(rate?.exNairaToDollar||0)});
 }catch{return NextResponse.json({message:'Wholesale pricing tables are not available yet.'},{status:503})}
}
 async function activityPUT(request:Request){
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 let body:unknown;try{body=await request.json()}catch{return NextResponse.json({message:'Invalid request.'},{status:400})}
 if(!body||typeof body!=='object')return NextResponse.json({message:'Invalid request.'},{status:400});
 const input=body as Record<string,unknown>;
 const allowance=money(input.allowanceNgn);const markup=money(input.markupNgn);
 if(allowance===null||markup===null||markup<=0)return NextResponse.json({message:'Enter valid nonnegative allowance and positive markup amounts.'},{status:400});
 try{
  await prisma.$executeRaw`UPDATE wholesale_phone_pricing SET draftAllowanceNgn=${allowance},draftMarkupNgn=${markup},updatedAt=NOW(3) WHERE id=1`;
  return NextResponse.json({message:'Draft wholesale settings saved. Publish after reviewing the new prices.'});
 }catch{return NextResponse.json({message:'Could not save wholesale settings.'},{status:500})}
}
 async function activityPOST(){
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 try{
  const result=await prisma.$transaction(async tx=>{
   const rows=await tx.$queryRaw<PricingRow[]>`SELECT draftAllowanceNgn,draftMarkupNgn,publishedRateNgnPerUsd,publishedAllowanceNgn,publishedMarkupNgn,publishedAt FROM wholesale_phone_pricing WHERE id=1 FOR UPDATE`;
   const rate=await tx.exchange_rate.findUnique({where:{id:1},select:{exNairaToDollar:true}});
   const value=Number(rate?.exNairaToDollar);
   if(!rows[0]||!Number.isFinite(value)||value<=0)throw Error('Missing pricing settings or exchange rate');
   await tx.$executeRaw`UPDATE wholesale_phone_pricing SET publishedRateNgnPerUsd=${value},publishedAllowanceNgn=${rows[0].draftAllowanceNgn},publishedMarkupNgn=${rows[0].draftMarkupNgn},publishedAt=NOW(3),reviewedByPidUser=${access.admin.pidUser},updatedAt=NOW(3) WHERE id=1`;
   await tx.$executeRaw`UPDATE wholesale_phone_offers SET publishedSupplierUsdOverride=supplierUsdOverride,updatedAt=NOW(3)`;
   return {rateNgnPerUsd:value,allowanceNgn:Number(rows[0].draftAllowanceNgn),markupNgn:Number(rows[0].draftMarkupNgn)};
  });
  return NextResponse.json({message:'Reviewed wholesale prices published.',...result});
 }catch{return NextResponse.json({message:'Could not publish wholesale prices. Check the current exchange rate.'},{status:500})}
}

export const PUT = withAdminActivity('/api/wholesale-phones/pricing', activityPUT);
export const POST = withAdminActivity('/api/wholesale-phones/pricing', activityPOST);
