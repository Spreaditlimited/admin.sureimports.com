import { withAdminActivity } from '@/lib/activity/route';
import { adminManagement } from '@/lib/support/server';
 async function activityPATCH(request:Request,{params}:{params:Promise<{id:string}>}){return adminManagement(request,'assign',(await params).id);}

export const PATCH = withAdminActivity('/api/support/conversations/[id]/assignment', activityPATCH);
