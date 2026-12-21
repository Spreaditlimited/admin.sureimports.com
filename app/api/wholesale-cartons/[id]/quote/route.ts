import { withAdminActivity } from '@/lib/activity/route';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { getCartonRequest, parseJson, type CartonLine, type SupplierLine } from '@/lib/wholesaleCartonRequests';
import sendEmail from '@/lib/email/config/sendEmail';
import { calculateCartonQuote } from '@/lib/wholesaleCartonQuote';
import { validAdminOrigin } from '@/lib/wholesaleCartonOrigin';

const inputSchema=z.object({
 supplierUsd:z.array(z.string().regex(/^\d{1,5}(?:\.\d{1,2})?$/)).min(1).max(20),
 deliveryNgn:z.number().finite().min(0).max(100000000).refine(value=>Number(value.toFixed(2))===value,'Use at most two decimal places.'),
 note:z.string().trim().max(2000).optional(),
 stockConfirmed:z.literal(true),
});
 async function activityPOST(request:Request,context:{params:Promise<{id:string}>}){
 if(!validAdminOrigin(request))return NextResponse.json({message:'Please reload the admin page and try again.'},{status:403});
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 let input:z.infer<typeof inputSchema>;try{input=inputSchema.parse(await request.json())}catch{return NextResponse.json({message:'Confirm stock, supplier costs and delivery amount.'},{status:400})}
 const {id}=await context.params;
 try{
  const requestRow=await getCartonRequest(id);
  if(!requestRow)return NextResponse.json({message:'Request not found.'},{status:404});
  if(requestRow.invoiceId||['INVOICE_DRAFT','INVOICED','PAYMENT_PENDING','PAID','PROCESSING','SHIPPED','COMPLETED','CANCELLED'].includes(requestRow.status))return NextResponse.json({message:'This request cannot be repriced in its current stage.'},{status:409});
  const selected=parseJson<CartonLine[]>(requestRow.selections);
  const supplier=parseJson<SupplierLine[]>(requestRow.supplierSnapshot);
  if(input.supplierUsd.length!==selected.length||supplier.length!==selected.length)return NextResponse.json({message:'Enter one supplier price for each carton row.'},{status:400});
  const settings=await prisma.$queryRaw<Array<{publishedRateNgnPerUsd:string|null;publishedAllowanceNgn:string|null;publishedMarkupNgn:string|null;publishedAt:Date|null}>>`
   SELECT publishedRateNgnPerUsd,publishedAllowanceNgn,publishedMarkupNgn,publishedAt FROM wholesale_phone_pricing WHERE id=1`;
  const setting=settings[0];
  if(!setting?.publishedAt)return NextResponse.json({message:'Publish wholesale pricing settings before sending a quote.'},{status:409});
  const rate=Number(setting.publishedRateNgnPerUsd),allowance=Number(setting.publishedAllowanceNgn),markup=Number(setting.publishedMarkupNgn);
  if(![rate,allowance,markup].every(Number.isFinite)||rate<=0||allowance<0||markup<=0)throw Error('Invalid published wholesale pricing');
  const calculated=calculateCartonQuote({lines:selected,supplierUsd:input.supplierUsd,rateNgnPerUsd:rate,allowanceNgn:allowance,markupNgn:markup,deliveryNgn:input.deliveryNgn});
  const customerLines=calculated.lines;
  const supplierLines=supplier.map((line,index)=>({...line,supplierUsd:input.supplierUsd[index],rateNgnPerUsd:String(rate),allowanceNgn:String(allowance),markupNgn:String(markup)}));
  const {phoneTotalNgn,grandTotalNgn}=calculated;
  const quoteId=randomUUID();
  const version=await prisma.$transaction(async tx=>{
   const locked=await tx.$queryRaw<Array<{status:string;invoiceId:string|null}>>`SELECT status,invoiceId FROM wholesale_carton_requests WHERE id=${id} FOR UPDATE`;
   if(!locked[0]||locked[0].invoiceId||['INVOICE_DRAFT','INVOICED','PAYMENT_PENDING','PAID','PROCESSING','SHIPPED','COMPLETED','CANCELLED'].includes(locked[0].status))throw Error('Request changed while preparing the quote');
   const draft=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM wholesale_carton_quotes WHERE requestId=${id} AND status='DRAFT' LIMIT 1`;
   if(draft.length)throw Error('A draft quote already exists. Send or resolve it before making another.');
   const rows=await tx.$queryRaw<Array<{nextVersion:number}>>`SELECT COALESCE(MAX(version),0)+1 AS nextVersion FROM wholesale_carton_quotes WHERE requestId=${id}`;
   const next=Number(rows[0].nextVersion);
   await tx.$executeRaw`INSERT INTO wholesale_carton_quotes (id,requestId,version,customerLines,supplierLines,phoneTotalNgn,deliveryNgn,grandTotalNgn,rateNgnPerUsd,allowanceNgn,markupNgn,note,status,preparedByPidUser)
    VALUES (${quoteId},${id},${next},${JSON.stringify(customerLines)},${JSON.stringify(supplierLines)},${phoneTotalNgn},${input.deliveryNgn},${grandTotalNgn},${rate},${allowance},${markup},${input.note||null},'DRAFT',${access.admin.pidUser})`;
   await tx.$executeRaw`INSERT INTO wholesale_carton_events (id,requestId,actorType,actorId,eventType,detail) VALUES (${randomUUID()},${id},'ADMIN',${access.admin.pidUser},'QUOTE_DRAFTED',${JSON.stringify({version:next})})`;
   return next;
  });
  return await sendDraftQuote({id,quoteId,version,requestNumber:requestRow.requestNumber,customerEmail:requestRow.customerEmail,customerName:requestRow.customerName,grandTotalNgn,adminId:access.admin.pidUser});
 }catch(error){console.error('Wholesale quote preparation failed',error);return NextResponse.json({message:error instanceof Error?error.message:'Could not prepare quote.'},{status:503})}
}

export async function sendDraftQuote(input:{id:string;quoteId:string;version:number;requestNumber:string;customerEmail:string;customerName:string;grandTotalNgn:number;adminId:string}){
 const base='https://www.sureimports.com';
 try{await sendEmail(input.customerEmail,`Wholesale carton quote ${input.requestNumber} · revision ${input.version}`,
  `<p>Hello ${input.customerName.replace(/[&<>"']/g,'')},</p><p>Your carton review is complete. The proposed total including delivery is ₦${input.grandTotalNgn.toLocaleString('en-NG',{minimumFractionDigits:2,maximumFractionDigits:2})}. Review the itemised quote in your account and explicitly approve it before we issue an invoice.</p><p><a href="${base}/dashboard/orders?view=wholesale">Review and respond</a></p>`);}
 catch(error){console.error('Wholesale quote email failed',{id:input.id,version:input.version,error});return NextResponse.json({message:'Quote saved as a draft, but email failed. Retry sending from this request.',draftQuoteId:input.quoteId},{status:502})}
 await prisma.$transaction(async tx=>{
  const requestRows=await tx.$queryRaw<Array<{invoiceId:string|null;status:string}>>`SELECT invoiceId,status FROM wholesale_carton_requests WHERE id=${input.id} FOR UPDATE`;
  if(!requestRows[0]||requestRows[0].invoiceId||['INVOICE_DRAFT','INVOICED','PAID','PROCESSING','SHIPPED','COMPLETED','CANCELLED'].includes(requestRows[0].status))throw Error('Request changed before the quote could be published.');
  const draft=await tx.$queryRaw<Array<{status:string}>>`SELECT status FROM wholesale_carton_quotes WHERE id=${input.quoteId} AND requestId=${input.id} FOR UPDATE`;
  if(draft[0]?.status!=='DRAFT')throw Error('The quote draft was already sent or discarded.');
  await tx.$executeRaw`UPDATE wholesale_carton_quotes SET status='SUPERSEDED' WHERE requestId=${input.id} AND status IN ('SENT','ACCEPTED')`;
  await tx.$executeRaw`UPDATE wholesale_carton_quotes SET status='SENT',sentAt=NOW(3) WHERE id=${input.quoteId} AND status='DRAFT'`;
  await tx.$executeRaw`UPDATE wholesale_carton_requests SET status='QUOTE_SENT',currentQuoteVersion=${input.version},acceptedQuoteVersion=NULL,updatedAt=NOW(3) WHERE id=${input.id}`;
  await tx.$executeRaw`INSERT INTO wholesale_carton_events (id,requestId,actorType,actorId,eventType,detail) VALUES (${randomUUID()},${input.id},'ADMIN',${input.adminId},'QUOTE_SENT',${JSON.stringify({version:input.version,grandTotalNgn:input.grandTotalNgn})})`;
 });
 return NextResponse.json({message:'Quote emailed and shown in the customer dashboard.',version:input.version});
}

export const POST = withAdminActivity('/api/wholesale-cartons/[id]/quote', activityPOST);
