import { withAdminActivity } from '@/lib/activity/route';
import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import sendEmail from '@/lib/email/config/sendEmail';
import { validAdminOrigin } from '@/lib/wholesaleCartonOrigin';

const inputSchema=z.object({status:z.enum(['PROCESSING','SHIPPED','COMPLETED','CANCELLED']),note:z.string().trim().max(1000).optional()});
const allowed:Record<string,string[]>={SUBMITTED:['CANCELLED'],UNDER_REVIEW:['CANCELLED'],CHANGES_REQUESTED:['CANCELLED'],PAID:['PROCESSING'],PROCESSING:['SHIPPED'],SHIPPED:['COMPLETED']};
 async function activityPOST(request:Request,context:{params:Promise<{id:string}>}){
 if(!validAdminOrigin(request))return NextResponse.json({message:'Please reload the admin page and try again.'},{status:403});
 const access=await requireAdminServiceAccess('store_mgt','edit');if(!access.ok)return access.response;
 let input:z.infer<typeof inputSchema>;try{input=inputSchema.parse(await request.json())}catch{return NextResponse.json({message:'Choose a valid status.'},{status:400})}
 const {id}=await context.params;
 try{
  const result=await prisma.$transaction(async tx=>{
   const rows=await tx.$queryRaw<Array<{requestNumber:string;status:string;customerEmail:string;customerName:string;invoiceId:string|null}>>`
    SELECT requestNumber,status,customerEmail,customerName,invoiceId FROM wholesale_carton_requests WHERE id=${id} FOR UPDATE`;
   const row=rows[0];if(!row)return null;
   if(!allowed[row.status]?.includes(input.status))throw Error(`Cannot change ${row.status} to ${input.status}.`);
   if(input.status==='PROCESSING'){
    const invoice=row.invoiceId?await tx.invoices.findUnique({where:{pidInvoice:row.invoiceId},select:{status:true}}):null;
    if(invoice?.status!=='PAID')throw Error('Confirm full invoice payment before processing.');
   }
   await tx.$executeRaw`UPDATE wholesale_carton_requests SET status=${input.status},updatedAt=NOW(3) WHERE id=${id}`;
   await tx.$executeRaw`INSERT INTO wholesale_carton_events (id,requestId,actorType,actorId,eventType,detail)
    VALUES (${randomUUID()},${id},'ADMIN',${access.admin.pidUser},'STATUS_CHANGED',${JSON.stringify({from:row.status,to:input.status,note:input.note||''})})`;
   return row;
  });
  if(!result)return NextResponse.json({message:'Request not found.'},{status:404});
  try{await sendEmail(result.customerEmail,`Wholesale carton ${result.requestNumber}: ${input.status.toLowerCase()}`,
   `<p>Hello ${result.customerName.replace(/[&<>"']/g,'')},</p><p>Your wholesale carton request ${result.requestNumber} is now ${input.status.toLowerCase()}.</p>${input.note?`<p>${input.note.replace(/[&<>"']/g,'')}</p>`:''}<p><a href="https://www.sureimports.com/dashboard/orders?view=wholesale">View your request</a></p>`)}
  catch(error){console.error('Wholesale status email failed',{id,error});await prisma.$executeRaw`INSERT INTO wholesale_carton_events (id,requestId,actorType,eventType,detail) VALUES (${randomUUID()},${id},'SYSTEM','EMAIL_FAILED',${JSON.stringify({status:input.status})})`}
  return NextResponse.json({message:'Wholesale request status updated.',status:input.status});
 }catch(error){return NextResponse.json({message:error instanceof Error?error.message:'Could not update status.'},{status:409})}
}

export const POST = withAdminActivity('/api/wholesale-cartons/[id]/status', activityPOST);
