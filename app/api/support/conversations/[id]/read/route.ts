import { withAdminActivity } from '@/lib/activity/route';
import { adminManagement } from '@/lib/support/server';
 async function activityPOST(request:Request,{params}:{params:Promise<{id:string}>}){return adminManagement(request,'read',(await params).id);}

export const POST = withAdminActivity('/api/support/conversations/[id]/read', activityPOST);
