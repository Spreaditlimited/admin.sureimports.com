import { withAdminActivity } from '@/lib/activity/route';
import { prisma } from '@/lib/prisma';
import { warrantyAdmin } from '@/lib/warranty/server';
import { warrantyEvidence } from '@/lib/warranty/evidence';
 async function activityPOST(request:Request,context:{params:Promise<{id:string;fileId?:string}>}){const {id,fileId}=await context.params;return warrantyEvidence(prisma,warrantyAdmin)(request,id,fileId);}

export const POST = withAdminActivity('/api/warranty/claims/[id]/evidence', activityPOST);
