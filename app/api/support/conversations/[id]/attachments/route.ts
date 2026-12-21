import { withAdminActivity } from '@/lib/activity/route';
import { adminAttachments } from '@/lib/support/server';
 async function activityPOST(request:Request, {params}:{params:Promise<{id:string}>}) {
 const {id}=await params;return adminAttachments(request,id);
}

export const POST = withAdminActivity('/api/support/conversations/[id]/attachments', activityPOST);
