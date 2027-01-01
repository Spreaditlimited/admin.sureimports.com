import {NextRequest,after} from 'next/server';
import {prisma} from '@/lib/prisma';
import {warehouseHandlers} from '@/lib/warehouse/handlers';
import {resolveWarehouseAdmin} from '@/lib/warehouse/access';
import {dispatchWarehouseEmails} from '@/lib/warehouse/notifications';
import {withAdminActivity,describeActivity} from '@/lib/activity/route';
export const dynamic='force-dynamic';
export const GET=(request:NextRequest)=>warehouseHandlers(prisma,resolveWarehouseAdmin).fees(request);
export const POST=withAdminActivity('/api/warehouse/fees',async(request:NextRequest)=>{const response=await warehouseHandlers(prisma,resolveWarehouseAdmin).fees(request);describeActivity({action:'Update RMB warehouse fees'});return response;});
