import { withAdminActivity } from '@/lib/activity/route';
import { notifyWalletPayout } from '@/lib/walletPayoutNotification';
import { after, NextResponse } from 'next/server';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { reconcileWalletPayout } from '@/lib/walletPayouts';
import { WalletFundsError } from '@/lib/walletReservations';

 async function activityPOST(request: Request) {
  const access = await requireAdminServiceAccess('payout_requests', 'edit');
  if (!access.ok) return access.response;
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ message: 'Please reload and try again.' }, { status: 403 });
  try {
    const body = await request.json();
    if (typeof body.pidPayout !== 'string') return NextResponse.json({ message: 'Select a withdrawal.' }, { status: 422 });
    const result = await reconcileWalletPayout(body.pidPayout);
    if (result.newlyPaid) after(() => notifyWalletPayout(body.pidPayout));
    return NextResponse.json({ data: result });
  } catch (error) {
    return NextResponse.json({ message: error instanceof WalletFundsError ? error.message : 'Unable to reconcile withdrawal. Funds remain reserved.' }, { status: error instanceof WalletFundsError ? error.status : 503 });
  }
}

export const POST = withAdminActivity('/api/payout-requests/reconcile', activityPOST);
