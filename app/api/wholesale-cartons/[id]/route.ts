import { NextResponse } from 'next/server';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { getCartonEvents, getCartonQuotes, getCartonRequest, serialiseQuote, serialiseRequest } from '@/lib/wholesaleCartonRequests';

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 const access=await requireAdminServiceAccess('store_mgt','view');if(!access.ok)return access.response;
 try{const {id}=await context.params;const row=await getCartonRequest(id);if(!row)return NextResponse.json({message:'Request not found.'},{status:404});
  const [quotes,events]=await Promise.all([getCartonQuotes(id),getCartonEvents(id)]);
  return NextResponse.json({request:serialiseRequest(row),quotes:quotes.map(serialiseQuote),events});
 }catch(error){console.error('Wholesale carton detail failed',error);return NextResponse.json({message:'Could not load this request.'},{status:503})}
}
