import {NextRequest,after} from 'next/server';
import {prisma} from '@/lib/prisma';
import {warehouseHandlers} from '@/lib/warehouse/handlers';
import {resolveWarehouseAdmin} from '@/lib/warehouse/access';
import {dispatchWarehouseEmails} from '@/lib/warehouse/notifications';
import {withAdminActivity,describeActivity} from '@/lib/activity/route';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(request:NextRequest,ctx:Context){return warehouseHandlers(prisma,resolveWarehouseAdmin).read(request,(await ctx.params).id);}
export const POST=withAdminActivity('/api/warehouse/[id]',async(request:NextRequest,ctx:Context)=>{const id=(await ctx.params).id;const response=await warehouseHandlers(prisma,resolveWarehouseAdmin).mutate(request,id);describeActivity({warehouseRecord:id});if(response.ok)after(async()=>{await dispatchWarehouseEmails(prisma);});return response;});
