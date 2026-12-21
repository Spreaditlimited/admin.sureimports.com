import { withAdminActivity } from '@/lib/activity/route';
import { adminSupport } from '@/lib/support/server';
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, context: Context) { return adminSupport.history(request, (await context.params).id); }
 async function activityPOST(request: Request, context: Context) { return adminSupport.send(request, (await context.params).id); }
 async function activityPATCH(request: Request, context: Context) { return adminSupport.status(request, (await context.params).id); }

export const POST = withAdminActivity('/api/support/conversations/[id]', activityPOST);
export const PATCH = withAdminActivity('/api/support/conversations/[id]', activityPATCH);
