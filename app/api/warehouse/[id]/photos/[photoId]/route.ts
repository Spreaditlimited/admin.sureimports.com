import {NextRequest,after} from 'next/server';
import {prisma} from '@/lib/prisma';
import {warehouseHandlers} from '@/lib/warehouse/handlers';
import {resolveWarehouseAdmin} from '@/lib/warehouse/access';
import {dispatchWarehouseEmails} from '@/lib/warehouse/notifications';
import {withAdminActivity,describeActivity} from '@/lib/activity/route';
export const dynamic='force-dynamic';
export async function GET(request:NextRequest,ctx:{params:Promise<{id:string;photoId:string}>}){const {id,photoId}=await ctx.params;return warehouseHandlers(prisma,resolveWarehouseAdmin).image(request,id,photoId);}
