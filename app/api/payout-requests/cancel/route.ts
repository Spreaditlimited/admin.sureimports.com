import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { cancelWalletPayout } from '@/lib/walletPayouts';
import { WalletFundsError } from '@/lib/walletReservations';

 async function activityPOST(request: Request) {
  const access = await requireAdminServiceAccess('payout_requests', 'edit');
  if (!access.ok) return access.response;
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ message: 'Please reload and try again.' }, { status: 403 });
  try {
    const body = await request.json();
    if (typeof body.pidPayout !== 'string') return NextResponse.json({ message: 'Select a withdrawal.' }, { status: 422 });
    const row = await prisma.payoutrequest.findUnique({ where: { pidPayout: body.pidPayout } });
    if (!row?.pidUser) return NextResponse.json({ message: 'Withdrawal not found.' }, { status: 404 });
    return NextResponse.json({ data: await cancelWalletPayout(row.pidPayout, row.pidUser) });
  } catch (error) {
    return NextResponse.json({ message: error instanceof WalletFundsError ? error.message : 'Unable to cancel withdrawal.' }, { status: error instanceof WalletFundsError ? error.status : 500 });
  }
}

export const POST = withAdminActivity('/api/payout-requests/cancel', activityPOST);
