import { withAdminActivity } from '@/lib/activity/route';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { createUniqueInvoiceNumber, generatePid, toMoneyInput } from '@/app/api/invoicing/_lib/invoicing';
import { getCartonRequest, parseJson, type CartonLine } from '@/lib/wholesaleCartonRequests';
import { validAdminOrigin } from '@/lib/wholesaleCartonOrigin';

 async function activityPOST(request:Request,context:{params:Promise<{id:string}>}){
 if(!validAdminOrigin(request))return NextResponse.json({message:'Please reload the admin page and try again.'},{status:403});
 const access=await requireAdminServiceAccess('invoicing','edit');if(!access.ok)return access.response;
 const storeAccess=await requireAdminServiceAccess('store_mgt','edit');if(!storeAccess.ok)return storeAccess.response;
 const {id}=await context.params;
 const row=await getCartonRequest(id);
 if(!row)return NextResponse.json({message:'Request not found.'},{status:404});
 if(row.status!=='INVOICE_REQUESTED'||!row.acceptedQuoteVersion||row.invoiceId)return NextResponse.json({message:'Customer must approve the latest quote before an invoice is created.'},{status:409});
 const quotes=await prisma.$queryRaw<Array<{customerLines:string|CartonLine[];deliveryNgn:string;phoneTotalNgn:string;grandTotalNgn:string;status:string}>>`
  SELECT customerLines,deliveryNgn,phoneTotalNgn,grandTotalNgn,status FROM wholesale_carton_quotes WHERE requestId=${id} AND version=${row.acceptedQuoteVersion}`;
 const quote=quotes[0];if(!quote||quote.status!=='ACCEPTED'||row.currentQuoteVersion!==row.acceptedQuoteVersion)return NextResponse.json({message:'Accepted quote is no longer current.'},{status:409});
 const customer=await prisma.users.findUnique({where:{pidUser:row.pidUser}});
 if(!customer)return NextResponse.json({message:'Customer account not found.'},{status:409});
 const lines=parseJson<CartonLine[]>(quote.customerLines);
 const invoiceNumber=await createUniqueInvoiceNumber();const pidInvoice=generatePid('INV');
 try{
  const invoice=await prisma.$transaction(async tx=>{
   const locked=await tx.$queryRaw<Array<{status:string;invoiceId:string|null;acceptedQuoteVersion:number|null}>>`
    SELECT status,invoiceId,acceptedQuoteVersion FROM wholesale_carton_requests WHERE id=${id} FOR UPDATE`;
   if(locked[0]?.status!=='INVOICE_REQUESTED'||locked[0].invoiceId||locked[0].acceptedQuoteVersion!==row.acceptedQuoteVersion)throw Error('Request changed. Refresh before creating the invoice.');
   const items=lines.map((line,index)=>({pidInvoiceItem:generatePid('IVI'),lineNo:index+1,
    description:`${line.model} ${line.ramStorage} · ${line.color||'Any available colour'}`,
    quantity:line.quantity.toFixed(2),unitPrice:toMoneyInput(line.unitNgn),lineTotal:toMoneyInput(line.totalNgn)}));
   if(Number(quote.deliveryNgn)>0)items.push({pidInvoiceItem:generatePid('IVI'),lineNo:items.length+1,
    description:'Wholesale carton delivery',quantity:'1.00',unitPrice:toMoneyInput(quote.deliveryNgn),lineTotal:toMoneyInput(quote.deliveryNgn)});
   const created=await tx.invoices.create({data:{pidInvoice,invoiceNumber,pidUser:row.pidUser,
    customerName:row.customerName,customerContactName:row.customerName,customerEmail:row.customerEmail,customerPhone:row.whatsappNumber,
    currency:'NGN',subtotal:toMoneyInput(quote.grandTotalNgn),discountTotal:'0.00',taxTotal:'0.00',
    grandTotal:toMoneyInput(quote.grandTotalNgn),amountPaid:'0.00',balanceDue:toMoneyInput(quote.grandTotalNgn),
    status:'DRAFT',linkedRequestId:`wholesale-carton:${id}`,createdByPidUser:access.admin.pidUser,updatedByPidUser:access.admin.pidUser,
    items:{create:items}}});
   await tx.$executeRaw`UPDATE wholesale_carton_requests SET invoiceId=${pidInvoice},status='INVOICE_DRAFT',updatedAt=NOW(3) WHERE id=${id}`;
   await tx.$executeRaw`INSERT INTO wholesale_carton_events (id,requestId,actorType,actorId,eventType,detail)
    VALUES (${randomUUID()},${id},'ADMIN',${access.admin.pidUser},'INVOICE_DRAFTED',${JSON.stringify({pidInvoice,invoiceNumber,quoteVersion:row.acceptedQuoteVersion})})`;
   return created;
  });
  return NextResponse.json({message:'Invoice draft created from the accepted quote. Review and issue it.',pidInvoice:invoice.pidInvoice,invoiceNumber:invoice.invoiceNumber});
 }catch(error){console.error('Wholesale invoice creation failed',error);return NextResponse.json({message:error instanceof Error?error.message:'Could not create invoice.'},{status:503})}
}

 async function activityDELETE(request:Request,context:{params:Promise<{id:string}>}){
 if(!validAdminOrigin(request))return NextResponse.json({message:'Please reload the admin page and try again.'},{status:403});
 const access=await requireAdminServiceAccess('invoicing','edit');if(!access.ok)return access.response;
 const storeAccess=await requireAdminServiceAccess('store_mgt','edit');if(!storeAccess.ok)return storeAccess.response;
 const {id}=await context.params;
 try{
  await prisma.$transaction(async tx=>{
   const rows=await tx.$queryRaw<Array<{status:string;invoiceId:string|null;acceptedQuoteVersion:number|null}>>`
    SELECT status,invoiceId,acceptedQuoteVersion FROM wholesale_carton_requests WHERE id=${id} FOR UPDATE`;
   const row=rows[0];if(row?.status!=='INVOICE_DRAFT'||!row.invoiceId||!row.acceptedQuoteVersion)throw Error('Only an unissued wholesale invoice draft can be voided.');
   const invoice=await tx.invoices.findUnique({where:{pidInvoice:row.invoiceId},select:{status:true,linkedRequestId:true}});
   if(invoice?.status!=='DRAFT'||invoice.linkedRequestId!==`wholesale-carton:${id}`)throw Error('Invoice has already been issued or changed.');
   await tx.invoices.update({where:{pidInvoice:row.invoiceId},data:{status:'CANCELLED',updatedByPidUser:access.admin.pidUser}});
   await tx.$executeRaw`UPDATE wholesale_carton_quotes SET status='SUPERSEDED' WHERE requestId=${id} AND version=${row.acceptedQuoteVersion} AND status='ACCEPTED'`;
   await tx.$executeRaw`UPDATE wholesale_carton_requests SET invoiceId=NULL,acceptedQuoteVersion=NULL,status='CHANGES_REQUESTED',updatedAt=NOW(3) WHERE id=${id}`;
   await tx.$executeRaw`INSERT INTO wholesale_carton_events (id,requestId,actorType,actorId,eventType,detail)
    VALUES (${randomUUID()},${id},'ADMIN',${access.admin.pidUser},'INVOICE_DRAFT_VOIDED',${JSON.stringify({pidInvoice:row.invoiceId})})`;
  });
  return NextResponse.json({message:'Unissued invoice draft voided. Prepare and send a revised quote for customer approval.'});
 }catch(error){return NextResponse.json({message:error instanceof Error?error.message:'Could not void invoice draft.'},{status:409})}
}

export const POST = withAdminActivity('/api/wholesale-cartons/[id]/invoice', activityPOST);
export const DELETE = withAdminActivity('/api/wholesale-cartons/[id]/invoice', activityDELETE);
