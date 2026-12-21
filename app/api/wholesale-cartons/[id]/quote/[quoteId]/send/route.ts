import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { getCartonRequest } from '@/lib/wholesaleCartonRequests';
import { sendDraftQuote } from '../../route';
import { validAdminOrigin } from '@/lib/wholesaleCartonOrigin';
import { randomUUID } from 'node:crypto';

 async function activityPOST(request:Request,context:{params:Promise<{id:string;quoteId:string}>}){
 if(!validAdminOrigin(request))return NextResponse.json({message:'Please reload the admin page and try again.'},{status:403});
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 const {id,quoteId}=await context.params;
 const row=await getCartonRequest(id);
 if(!row)return NextResponse.json({message:'Request not found.'},{status:404});
 if(row.invoiceId||['INVOICE_DRAFT','INVOICED','PAYMENT_PENDING','PAID','PROCESSING','SHIPPED','COMPLETED','CANCELLED'].includes(row.status))return NextResponse.json({message:'Request can no longer be repriced.'},{status:409});
 const quotes=await prisma.$queryRaw<Array<{version:number;status:string;grandTotalNgn:string}>>`SELECT version,status,grandTotalNgn FROM wholesale_carton_quotes WHERE id=${quoteId} AND requestId=${id}`;
 const quote=quotes[0];if(!quote||quote.status!=='DRAFT')return NextResponse.json({message:'Draft quote not found.'},{status:404});
 return sendDraftQuote({id,quoteId,version:quote.version,requestNumber:row.requestNumber,customerEmail:row.customerEmail,customerName:row.customerName,grandTotalNgn:Number(quote.grandTotalNgn),adminId:access.admin.pidUser});
}

 async function activityDELETE(request:Request,context:{params:Promise<{id:string;quoteId:string}>}){
 if(!validAdminOrigin(request))return NextResponse.json({message:'Please reload the admin page and try again.'},{status:403});
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 const {id,quoteId}=await context.params;
 const changed=await prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM wholesale_carton_requests WHERE id=${id} FOR UPDATE`;
  const count=await tx.$executeRaw`UPDATE wholesale_carton_quotes SET status='VOID' WHERE id=${quoteId} AND requestId=${id} AND status='DRAFT'`;
  if(count)await tx.$executeRaw`INSERT INTO wholesale_carton_events (id,requestId,actorType,actorId,eventType,detail)
   VALUES (${randomUUID()},${id},'ADMIN',${access.admin.pidUser},'QUOTE_DRAFT_VOIDED',${JSON.stringify({quoteId})})`;
  return count;
 });
 return changed?NextResponse.json({message:'Unsent draft discarded. You can prepare a corrected quote.'}):NextResponse.json({message:'Unsent draft not found.'},{status:404});
}

export const POST = withAdminActivity('/api/wholesale-cartons/[id]/quote/[quoteId]/send', activityPOST);
export const DELETE = withAdminActivity('/api/wholesale-cartons/[id]/quote/[quoteId]/send', activityDELETE);
