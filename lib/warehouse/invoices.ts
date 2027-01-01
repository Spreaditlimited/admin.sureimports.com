import type {PrismaClient} from '@prisma/client';
import {warehouseAccess,warehouseEvent} from './store';
import {WarehouseError,decimalUnits,type WarehouseActor} from './policy';
import {createUniqueInvoiceNumber,generatePid} from '@/app/api/invoicing/_lib/invoicing';
import {getUserBusinessName} from '@/lib/userBusinessName';
import {createShippingCommissionSnapshot} from '@/lib/affiliate/shippingCommissions';
import {encodeShippingOnlyLinkedRequestId} from '@/lib/invoiceLinkedService';
export async function createWarehouseInvoice(db:PrismaClient,actor:WarehouseActor,id:string,dispatchId:string,currency:string,revision:number){
 if(actor.kind!=='REVIEWER')throw new WarehouseError('A reviewer must prepare the invoice.',403);
 if(!['NGN','USD'].includes(currency))throw new WarehouseError('Choose NGN or USD.',400);
 const invoiceNumber=await createUniqueInvoiceNumber();
 return db.$transaction(async tx=>{
  const row=await warehouseAccess(tx,actor,id,true),doc=row.document;
  const dispatch=doc.dispatches.find(d=>d.id===dispatchId),quote=dispatch?.quote;
  if(!dispatch||!quote||!['ACCEPTED','DISPATCHED'].includes(dispatch.state)||dispatch.releasedAt)throw new WarehouseError('The customer must accept this shipping quote first.');
  if(quote.invoiceId){const invoice=await tx.invoices.findUnique({where:{pidInvoice:quote.invoiceId},select:{pidInvoice:true,invoiceNumber:true}});return {invoice,existing:true};}
  if(row.revision!==revision)throw new WarehouseError('The warehouse record changed. Refresh before creating its invoice.');
  const total=currency==='NGN'?quote.totalNgn:quote.totalUsd;if(decimalUnits(total,2)===BigInt(0))throw new WarehouseError('There is no additional balance to invoice.');
  const user=await tx.users.findUnique({where:{pidUser:row.pidUser}});if(!user)throw new WarehouseError('Customer unavailable.');
  if(row.originKind==='SHIPPING_ONLY'){const request=await tx.shipping_only.findUnique({where:{pidShippingOnly:row.originId}});if(request?.ext2==='PARTNER_API')throw new WarehouseError('Use the existing agreed partner invoice workflow for this shipment.');}
  const pidInvoice=generatePid('INV'),name=[user.userFirstname,user.userLastname].filter(Boolean).join(' '),business=await getUserBusinessName(row.pidUser);
  const description=[`${dispatch.method==='EXTERNAL'?'Nominated-shipper handover':'Shipping and handling'} · ${row.originId}`,`Agreed warehouse quote ${quote.id}`, ...quote.lines.map(l=>`${l.label}: ${l.quantity} × RMB ${l.unitRmb}`)].join('\n');
  const invoice=await tx.invoices.create({data:{pidInvoice,invoiceNumber,pidUser:row.pidUser,customerName:business||name,customerBusinessName:business||null,customerContactName:name,customerEmail:user.userEmail,customerPhone:user.userPhone||user.phone||null,customerAddress:[user.address||user.userShippingAddress,user.userState,user.userCountry||user.country].filter(Boolean).join(', '),currency,subtotal:total,grandTotal:total,discountTotal:'0',taxTotal:'0',amountPaid:'0',balanceDue:total,status:'DRAFT',createdByPidUser:actor.id,updatedByPidUser:actor.id,linkedRequestId:row.originKind==='SHIPPING_ONLY'?encodeShippingOnlyLinkedRequestId(row.originId):null,notes:'WAREHOUSE_QUOTE:'+quote.id,customerNotes:'Agreed charges for the shipping plan in your warehouse dashboard. Original payments remain unchanged.',items:{create:[{pidInvoiceItem:generatePid('ILI'),lineNo:1,description,quantity:'1',unitPrice:total,lineTotal:total}]}},select:{pidInvoice:true,invoiceNumber:true}});
  if(row.originKind==='SHIPPING_ONLY'&&dispatch.method!=='EXTERNAL'){
   // Reserve only previously unbilled quantities; an extra-charge invoice must not earn twice.
   const [prior]=await tx.$queryRaw<Array<{quantity:string|null}>>`SELECT CAST(SUM(s.eligibleQuantity) AS CHAR) quantity FROM invoice_affiliate_commission_snapshots s JOIN shipping_request_attributions a ON a.id=s.shippingAttributionId JOIN invoices i ON i.pidInvoice=s.pidInvoice WHERE a.pidShippingOnly=${row.originId} AND s.billingUnit=${dispatch.unit} AND s.status<>'VOIDED' AND i.status<>'CANCELLED'`;
   const [attribution]=await tx.$queryRaw<Array<{id:number}>>`SELECT id FROM shipping_request_attributions WHERE pidShippingOnly=${row.originId}`;
   if(attribution){const planned=doc.dispatches.filter(d=>d.method!=='EXTERNAL'&&d.unit===dispatch.unit&&d.state!=='CANCELLED').reduce((sum,d)=>sum+decimalUnits(d.measurement),BigInt(0)),reserved=decimalUnits(String(prior?.quantity||'0')),available=planned>reserved?planned-reserved:BigInt(0),current=decimalUnits(dispatch.measurement),eligible=available<current?available:current;
    if(eligible>BigInt(0)){const quantity=`${eligible/BigInt(1000000)}.${String(eligible%BigInt(1000000)).padStart(6,'0')}`;await createShippingCommissionSnapshot(tx,{pidInvoice,pidShippingOnly:row.originId,currency,eligibleQuantity:quantity,shippingPlanId:dispatch.planId||undefined});}
   }
  }
  await tx.$executeRaw`INSERT INTO warehouse_invoice_links(invoiceId,workspaceId,dispatchId,quoteId) VALUES(${pidInvoice},${id},${dispatchId},${quote.id})`;
  quote.invoiceId=pidInvoice;const next=row.revision+1;
  await tx.$executeRaw`UPDATE warehouse_workspaces SET data=${JSON.stringify(doc)},revision=${next},updatedAt=NOW(3) WHERE id=${id}`;
  await tx.invoice_audit_logs.create({data:{pidAuditLog:generatePid('IAL'),pidInvoice,pidUser:actor.id,action:'WAREHOUSE_QUOTE_INVOICE_CREATED',newStatus:'DRAFT',metadata:JSON.stringify({workspaceId:id,dispatchId,quoteId:quote.id})}});
  await warehouseEvent(tx,row,actor,next,'invoice_draft','Invoice draft prepared from the agreed warehouse quote.',{pidInvoice,quoteId:quote.id},true,false,false);
  return {invoice,existing:false};
 },{timeout:20000});
}
