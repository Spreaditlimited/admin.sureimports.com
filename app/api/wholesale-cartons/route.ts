import { NextResponse } from 'next/server';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { listCartonRequests, serialiseRequest } from '@/lib/wholesaleCartonRequests';

export async function GET(request:Request){
 const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)return access.response;
 try{const raw=Number(new URL(request.url).searchParams.get('page')||1);const page=Number.isInteger(raw)&&raw>0?Math.min(raw,100000):1;
  const {rows,total}=await listCartonRequests(page);return NextResponse.json({requests:rows.map(serialiseRequest),page,total,pageSize:50})}
 catch(error){console.error('Wholesale carton queue failed',error);return NextResponse.json({message:'Could not load wholesale requests.'},{status:503})}
}
