import { withAdminActivity } from '@/lib/activity/route';
import { adminWarranty } from '@/lib/warranty/server';
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context){return adminWarranty.read(request,(await context.params).id);}
 async function activityPOST(request:Request,context:Context){return adminWarranty.change(request,(await context.params).id);}

export const POST = withAdminActivity('/api/warranty/claims/[id]', activityPOST);
