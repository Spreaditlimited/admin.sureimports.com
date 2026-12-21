import { withAdminActivity } from '@/lib/activity/route';
import { prisma } from '@/lib/prisma';
import { warrantyAdmin } from '@/lib/warranty/server';
import { videoEndpoints } from '@/lib/warranty/video';
export const maxDuration=30;
 async function activityPOST(request:Request,context:{params:Promise<{id:string}>}){return videoEndpoints(prisma,warrantyAdmin)(request,(await context.params).id);}

export const POST = withAdminActivity('/api/warranty/claims/[id]/video', activityPOST);
