import { withAdminActivity } from '@/lib/activity/route';
import { processAccountWelcomes } from '@/lib/webinar/delivery';
import { NextResponse } from 'next/server';

import { getMarketingProvider } from '@/lib/marketing/config';
import { processFiveDaySandboxTest } from '@/lib/marketing/sandboxTestRun';
import { processMarketingSequence } from '@/lib/marketing/sequenceRun';

export const maxDuration = 60;

 async function activityGET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  try {
    await processAccountWelcomes();
    return NextResponse.json(
      getMarketingProvider() !== 'ses'
        ? await processMarketingSequence()
        : await processFiveDaySandboxTest(),
    );
  } catch (error) {
    console.error('Marketing send cron failed', error);
    return NextResponse.json(
      {
        message:
          error instanceof Error ? error.message : 'Marketing send failed.',
      },
      { status: 500 },
    );
  }
}

export const GET = withAdminActivity('/api/cron/marketing-send', activityGET);
