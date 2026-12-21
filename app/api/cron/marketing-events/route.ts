import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import { getMarketingProvider } from '@/lib/marketing/config';
import { processMarketingEventQueue } from '@/lib/marketing/events';
import { reconcileBrevoMarketingContacts } from '@/lib/marketing/brevoContacts';

export const maxDuration = 60;

 async function activityGET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  if (getMarketingProvider() === 'brevo') {
    return NextResponse.json({ provider: 'brevo', ...await reconcileBrevoMarketingContacts() });
  }
  if (getMarketingProvider() !== 'ses') {
    return NextResponse.json({ enabled: false, provider: getMarketingProvider(), processed: 0 });
  }
  return NextResponse.json(await processMarketingEventQueue());
}

export const GET = withAdminActivity('/api/cron/marketing-events', activityGET);
