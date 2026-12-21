import { withAdminActivity } from '@/lib/activity/route';
import { after, NextResponse } from 'next/server';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { payoutPasscodeStatus, requestPayoutPasscodeReset, resetPayoutPasscode, PayoutPasscodeError } from '@/lib/payouts/passcode';
import { prisma } from '@/lib/prisma';
import sendEmail from '@/lib/email/config/sendEmail';

function failure(error: unknown) {
  return NextResponse.json({ message: error instanceof PayoutPasscodeError ? error.message : 'Payout passcode settings are temporarily unavailable. Please contact support.' }, { status: error instanceof PayoutPasscodeError ? error.status : 503, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET() {
  const access = await requireAdminServiceAccess('payout_requests', 'view');
  if (!access.ok) return access.response;
  try {
    return NextResponse.json(await payoutPasscodeStatus(access.admin.pidUser), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}

 async function activityPOST(request: Request) {
  const access = await requireAdminServiceAccess('payout_requests', 'edit');
  if (!access.ok) return access.response;
  if (!['superadmin', 'L1'].includes(access.admin.userStatus || '')) return NextResponse.json({ message: 'Only a superadmin can set or reset the payout passcode.' }, { status: 403 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ message: 'Please reload and try again.' }, { status: 403 });
  try {
    const text = await request.text();
    if (Buffer.byteLength(text) > 4096) return NextResponse.json({ message: 'Request is too large.' }, { status: 413 });
    const body = JSON.parse(text);
    if (body.action === 'request-code') return NextResponse.json(await requestPayoutPasscodeReset(access.admin.pidUser), { headers: { 'Cache-Control': 'no-store' } });
    if (body.action !== 'reset') return NextResponse.json({ message: 'Choose a passcode action.' }, { status: 422 });
    if (typeof body.newPasscode !== 'string' || body.newPasscode !== body.confirmPasscode) return NextResponse.json({ message: 'The new passcodes must match.' }, { status: 422 });
    const result = await resetPayoutPasscode(access.admin.pidUser, body.code, body.newPasscode);
    after(async () => {
      const admin = await prisma.admin.findUnique({ where: { pidUser: access.admin.pidUser }, select: { userEmail: true } });
      if (admin?.userEmail) {
        try { await sendEmail(admin.userEmail, 'Your payout approval passcode was changed', '<p>Your shared payout approval passcode was changed successfully. The previous passcode no longer works. If you did not make this change, contact the account owner immediately.</p>'); }
        catch { console.error('Payout passcode change notification could not be delivered.'); }
      }
    });
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ message: 'Invalid request.' }, { status: 400 });
    return failure(error);
  }
}

export const POST = withAdminActivity('/api/payout-requests/passcode', activityPOST);
