import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export async function markWholesaleCartonPaid(tx:Prisma.TransactionClient,id:string,invoiceId:string){
 const changed=await tx.$executeRaw`UPDATE wholesale_carton_requests SET status='PAID',updatedAt=NOW(3)
  WHERE id=${id} AND invoiceId=${invoiceId} AND status IN ('INVOICED','PAYMENT_PENDING')`;
 if(changed)await tx.$executeRaw`INSERT INTO wholesale_carton_events (id,requestId,actorType,eventType,detail)
  VALUES (${randomUUID()},${id},'SYSTEM','PAYMENT_CONFIRMED',${JSON.stringify({invoiceId})})`;
}
export async function reconcileWholesaleCartonInvoice(invoiceId:string){
 const invoice=await prisma.invoices.findUnique({where:{pidInvoice:invoiceId},select:{status:true,linkedRequestId:true}});
 if(invoice?.status!=='PAID'||!invoice.linkedRequestId?.startsWith('wholesale-carton:'))return;
 await prisma.$transaction(tx=>markWholesaleCartonPaid(tx,invoice.linkedRequestId!.slice('wholesale-carton:'.length),invoiceId));
}
