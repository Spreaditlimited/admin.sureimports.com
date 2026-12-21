import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import offers from '@/lib/wholesale-phone-offers.json';

const known=new Map(offers.map(offer=>[offer.offerId,offer]));
const validMoney=(s:unknown)=>typeof s==='string'&&/^\d+(?:\.\d{1,2})?$/.test(s)&&Number(s)>0&&Number(s)<100000;
export async function GET(){
 const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)return access.response;
 try{
  const [overrides,benchmarks]=await Promise.all([
   prisma.$queryRaw`SELECT offerId,supplierUsdOverride,publishedSupplierUsdOverride,availability,leadTime,supplierCheckedAt FROM wholesale_phone_offers`,
   prisma.$queryRaw`SELECT offerId,amountNgn,retailer,sourceUrl,checkedAt,ramStorage,regionalVersion FROM wholesale_phone_benchmarks`,
  ]);
  return NextResponse.json({overrides,benchmarks});
 }catch{return NextResponse.json({message:'Wholesale offer tables are not available yet.'},{status:503})}
}
 async function activityPUT(request:Request){
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 let body:Record<string,unknown>;try{body=await request.json()}catch{return NextResponse.json({message:'Invalid request.'},{status:400})}
 const offerId=String(body.offerId||'');if(!known.has(offerId))return NextResponse.json({message:'Unknown supplier offer.'},{status:400});
 const raw=body.supplierUsdOverride;
 if(raw!==null&&raw!==''&&raw!==undefined&&!validMoney(raw))return NextResponse.json({message:'Enter a valid supplier USD cost or leave it blank.'},{status:400});
 const cost=raw===null||raw===''||raw===undefined?null:Number(raw);
 const availability=String(body.availability||'ENQUIRY');
 if(!['ENQUIRY','AVAILABLE','UNAVAILABLE'].includes(availability))return NextResponse.json({message:'Invalid availability.'},{status:400});
 const leadTime=String(body.leadTime||'').trim();if(leadTime.length>160)return NextResponse.json({message:'Lead time is too long.'},{status:400});
 const checked=String(body.supplierCheckedAt||'').trim();if(checked&&!/^\d{4}-\d{2}-\d{2}$/.test(checked))return NextResponse.json({message:'Invalid supplier check date.'},{status:400});
 try{
  await prisma.$executeRaw`INSERT INTO wholesale_phone_offers (offerId,supplierUsdOverride,availability,leadTime,supplierCheckedAt) VALUES (${offerId},${cost},${availability},${leadTime||null},${checked||null}) ON DUPLICATE KEY UPDATE supplierUsdOverride=VALUES(supplierUsdOverride),availability=VALUES(availability),leadTime=VALUES(leadTime),supplierCheckedAt=VALUES(supplierCheckedAt),updatedAt=NOW(3)`;
  return NextResponse.json({message:'Supplier offer saved. Cost changes require price publication before appearing in the shop.'});
 }catch{return NextResponse.json({message:'Could not save supplier offer.'},{status:500})}
}
 async function activityPATCH(request:Request){
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 let body:Record<string,unknown>;try{body=await request.json()}catch{return NextResponse.json({message:'Invalid request.'},{status:400})}
 const offerId=String(body.offerId||'');const offer=known.get(offerId);
 if(!offer)return NextResponse.json({message:'Unknown supplier offer.'},{status:400});
 if(!validMoney(body.amountNgn)||Number(body.amountNgn)>100000000)return NextResponse.json({message:'Enter a valid Naira benchmark.'},{status:400});
 const retailer=String(body.retailer||'').trim();const sourceUrl=String(body.sourceUrl||'').trim();const checkedAt=String(body.checkedAt||'').trim();const region=String(body.regionalVersion||'').trim();
 if(!retailer||retailer.length>160||sourceUrl.length>1024||!/^https:\/\//i.test(sourceUrl)||!/^\d{4}-\d{2}-\d{2}$/.test(checkedAt)||region.length>120)return NextResponse.json({message:'Add the retailer, HTTPS source URL, date checked and valid regional details.'},{status:400});
 try{
  await prisma.$executeRaw`INSERT INTO wholesale_phone_benchmarks (offerId,amountNgn,retailer,sourceUrl,checkedAt,ramStorage,regionalVersion) VALUES (${offerId},${Number(body.amountNgn)},${retailer},${sourceUrl},${checkedAt},${offer.ramStorage},${region||null}) ON DUPLICATE KEY UPDATE amountNgn=VALUES(amountNgn),retailer=VALUES(retailer),sourceUrl=VALUES(sourceUrl),checkedAt=VALUES(checkedAt),ramStorage=VALUES(ramStorage),regionalVersion=VALUES(regionalVersion),updatedAt=NOW(3)`;
  return NextResponse.json({message:'Retail benchmark saved.'});
 }catch{return NextResponse.json({message:'Could not save retail benchmark.'},{status:500})}
}
 async function activityDELETE(request:Request){
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 let body:Record<string,unknown>;try{body=await request.json()}catch{return NextResponse.json({message:'Invalid request.'},{status:400})}
 const offerId=String(body.offerId||'');if(!known.has(offerId))return NextResponse.json({message:'Unknown supplier offer.'},{status:400});
 await prisma.$executeRaw`DELETE FROM wholesale_phone_benchmarks WHERE offerId=${offerId}`;
 return NextResponse.json({message:'Retail benchmark removed.'});
}

export const PUT = withAdminActivity('/api/wholesale-phones/offers', activityPUT);
export const PATCH = withAdminActivity('/api/wholesale-phones/offers', activityPATCH);
export const DELETE = withAdminActivity('/api/wholesale-phones/offers', activityDELETE);
