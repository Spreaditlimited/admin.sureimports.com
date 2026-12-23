import {withAdminActivity} from '@/lib/activity/route';
import {requireAdminServiceAccess} from '@/app/api/_lib/adminAccess';
export async function GET(){const access=await requireAdminServiceAccess('procurement','view');return access.ok?Response.json({isPartner:false}):access.response}
async function activityPOST(){const access=await requireAdminServiceAccess('procurement','edit');return access.ok?Response.json({message:'The former partner-customer adjustment workflow has been retired. Use the normal business order and refund process.'},{status:410}):access.response}

export const POST = withAdminActivity('/api/procurement/[id]/adjustments', activityPOST);
