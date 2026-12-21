import { withAdminActivity } from '@/lib/activity/route';
import { after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { warrantyAdmin } from '@/lib/warranty/server';
import { fezEndpoints,kickFezJob } from '@/lib/fez/http';
export const maxDuration=60;
const handlers=fezEndpoints(prisma,warrantyAdmin);
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context){return handlers.read(request,(await context.params).id);}
 async function activityPOST(request:Request,context:Context){
 const response=await handlers.change(request,(await context.params).id);
 if(response.ok){const body=await response.clone().json();if(body.id)after(()=>kickFezJob(body.id));}
 return response;
}

export const POST = withAdminActivity('/api/warranty/claims/[id]/fez', activityPOST);
