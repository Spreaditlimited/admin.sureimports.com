import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import { requireAffiliateAdmin, trustedAdminRequest } from '@/lib/affiliate/adminAuth';
import { executeAffiliatePayout } from '@/lib/affiliate/payoutOperations';

export const runtime = 'nodejs';

 async function activityPOST(request: Request, context: { params: Promise<{ pidPayout: string }> }) {
  if (!trustedAdminRequest(request)) return NextResponse.json({ message: 'Request not allowed.' }, { status: 403 });
  const admin = await requireAffiliateAdmin('edit');
  if (!admin) return NextResponse.json({ message: 'Unauthorized.' }, { status: 401 });
  const { pidPayout } = await context.params;
  try {
    return NextResponse.json({ result: await executeAffiliatePayout(pidPayout, admin.userEmail || admin.pidUser) });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : 'Payout execution failed.' }, { status: 400 });
  }
}

export const POST = withAdminActivity('/api/affiliate-payouts/[pidPayout]/execute', activityPOST);
