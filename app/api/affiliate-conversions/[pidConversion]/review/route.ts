import { withAdminActivity } from '@/lib/activity/route';
import { after, NextResponse } from 'next/server';
import { requireAffiliateAdmin, trustedAdminRequest } from '@/lib/affiliate/adminAuth';
import { reviewAffiliateConversion } from '@/lib/affiliate/payoutOperations';
import { sendAffiliateAccountNotification } from '@/lib/affiliate/emailNotifications';

export const runtime = 'nodejs';

 async function activityPOST(request: Request, context: { params: Promise<{ pidConversion: string }> }) {
  if (!trustedAdminRequest(request)) return NextResponse.json({ message: 'Request not allowed.' }, { status: 403 });
  if (!(await requireAffiliateAdmin('edit'))) return NextResponse.json({ message: 'Unauthorized.' }, { status: 401 });
  const { pidConversion } = await context.params;
  const body = await request.json().catch(() => ({}));
  const decision = String(body.decision || '').toUpperCase();
  if (!['RECHECK', 'VOIDED'].includes(decision)) return NextResponse.json({ message: 'Invalid review decision.' }, { status: 400 });
  try {
    const conversion = await reviewAffiliateConversion(pidConversion, decision as 'RECHECK' | 'VOIDED');
    if(decision==='RECHECK')return NextResponse.json({status:'PENDING',message:'Queued for the automatic safety checks. The 14-day period still applies.'},{status:202});
    after(() => sendAffiliateAccountNotification({
      affiliateId: conversion.affiliateId,
      eventKey: `commission:${decision.toLowerCase()}:${conversion.pidConversion}`,
      eventType: decision === 'AVAILABLE' ? 'COMMISSION_AVAILABLE' : 'COMMISSION_VOIDED',
      subject: decision === 'AVAILABLE' ? 'Your affiliate commission is now available' : 'An affiliate commission was voided',
      title: decision === 'AVAILABLE' ? 'Commission approved' : 'Commission voided',
      message: decision === 'AVAILABLE'
        ? 'Your commission has passed review and is now available for payout.'
        : 'This commission was found to be ineligible during review and has been removed from your payable balance.',
      facts: [
        { label: 'Service', value: conversion.serviceName },
        { label: 'Order reference', value: conversion.externalOrderReference },
        { label: 'Commission', value: new Intl.NumberFormat(conversion.commissionCurrency === 'NGN' ? 'en-NG' : 'en-US', { style: 'currency', currency: conversion.commissionCurrency }).format(Number(conversion.commissionAmount)) },
        { label: 'Status', value: decision === 'AVAILABLE' ? 'Available' : 'Voided' },
      ],
      actionLabel: 'Review commission ledger',
      actionPath: '/dashboard/earnings',
    }));
    return NextResponse.json({ status: decision });
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : 'Commission review failed.' }, { status: 400 });
  }
}

export const POST = withAdminActivity('/api/affiliate-conversions/[pidConversion]/review', activityPOST);
