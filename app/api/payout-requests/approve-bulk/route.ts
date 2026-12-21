import { withAdminActivity } from '@/lib/activity/route';
import { notifyWalletPayout } from '@/lib/walletPayoutNotification';
import { after, NextRequest, NextResponse } from 'next/server';
import { verifyPayoutPasscode, PayoutPasscodeError } from '@/lib/payouts/passcode';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { executeWalletPayout } from '@/lib/walletPayouts';

 async function activityPOST(request: NextRequest) {
  const access = await requireAdminServiceAccess('payout_requests', 'edit');
  if (!access.ok) return access.response;
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ success: false, message: 'Please reload and try again.' }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!Array.isArray(body?.payoutIds) || !body.payoutIds.length || body.payoutIds.length > 10 || body.payoutIds.some((id: unknown) => typeof id !== 'string' || id.length > 100)) return NextResponse.json({ success: false, message: 'Select between 1 and 10 payouts.' }, { status: 400 });
  try {
    await verifyPayoutPasscode(access.admin.pidUser, body.passcode);
  } catch (error) {
    return NextResponse.json({ success: false, message: error instanceof PayoutPasscodeError ? error.message : 'Payout passcode verification is temporarily unavailable.' }, { status: error instanceof PayoutPasscodeError ? error.status : 503 });
  }
  const results = [];
  for (const pidPayout of [...new Set<string>(body.payoutIds)]) {
    try {
      const { payout, newlyPaid } = await executeWalletPayout(pidPayout);
      if (newlyPaid) after(() => notifyWalletPayout(pidPayout));
      const failed = ['failed', 'reversed'].includes(String(payout.status).toLowerCase());
      results.push({ pidPayout, success: !failed, status: payout.status, message: payout.status === 'Paid' ? 'Paystack confirmed payment; wallet debited.' : failed ? `Paystack confirmed transfer ${payout.status}; funds released.` : `Transfer ${payout.status}; funds remain reserved until confirmed.` });
    } catch (error) {
      results.push({ pidPayout, success: false, message: error instanceof Error ? error.message : 'Transfer needs reconciliation. Do not resend.' });
    }
  }
  return NextResponse.json({ success: true, results });
}

export const POST = withAdminActivity('/api/payout-requests/approve-bulk', activityPOST);
