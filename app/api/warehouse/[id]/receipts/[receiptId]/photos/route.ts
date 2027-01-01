import {NextRequest,after} from 'next/server';
import {prisma} from '@/lib/prisma';
import {warehouseHandlers} from '@/lib/warehouse/handlers';
import {resolveWarehouseAdmin} from '@/lib/warehouse/access';
import {dispatchWarehouseEmails} from '@/lib/warehouse/notifications';
import {withAdminActivity,describeActivity} from '@/lib/activity/route';
export const dynamic='force-dynamic';
export const POST=withAdminActivity('/api/warehouse/[id]/receipts/[receiptId]/photos',async(request:NextRequest,ctx:{params:Promise<{id:string;receiptId:string}>})=>{const {id,receiptId}=await ctx.params;const response=await warehouseHandlers(prisma,resolveWarehouseAdmin).upload(request,id,receiptId);describeActivity({warehouseRecord:id,receiptId,action:'Upload inspection image'});return response;});
