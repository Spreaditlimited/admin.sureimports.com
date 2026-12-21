import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { processMarketingEventQueue } from '@/lib/marketing/events';

 async function activityPOST() {
  const access = await requireAdminServiceAccess('admin_mgt', 'edit');
  if (!access.ok) return access.response;
  return NextResponse.json({ statusx: 'SUCCESS', ...(await processMarketingEventQueue()) });
}

export const POST = withAdminActivity('/api/marketing/email/events/process', activityPOST);
