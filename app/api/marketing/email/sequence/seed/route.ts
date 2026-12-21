import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { seedChinaImportSequence } from '@/lib/marketing/sequenceSeed';

 async function activityPOST() {
  const access = await requireAdminServiceAccess('admin_mgt', 'edit');
  if (!access.ok) return access.response;
  const sequence = await seedChinaImportSequence(access.admin.pidUser);
  return NextResponse.json({ statusx: 'SUCCESS', sequence });
}

export const POST = withAdminActivity('/api/marketing/email/sequence/seed', activityPOST);
