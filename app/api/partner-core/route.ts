import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { withAdminActivity, describeActivity } from '@/lib/activity/route';
import { partnerCore } from '@/lib/partner-core/client';
import { z } from 'zod';
export const dynamic = 'force-dynamic';
export async function GET() {
  const access = await requireAdminServiceAccess('partner_platform', 'view');
  if (!access.ok) return access.response;
  try {
    const [accounts, plans] = await Promise.all([
      partnerCore('accounts', access.admin.pidUser),
      partnerCore('plans', access.admin.pidUser),
    ]);
    return Response.json(
      { data: { accounts, plans } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return Response.json(
      {
        error: {
          message:
            error instanceof Error
              ? error.message
              : 'Partner service is unavailable.',
        },
      },
      { status: 503 },
    );
  }
}
async function activityPOST(request: Request) {
  const isRead =
    (
      await request
        .clone()
        .json()
        .catch(() => null)
    )?.operation === 'events';
  const access = await requireAdminServiceAccess(
    'partner_platform',
    isRead ? 'view' : 'edit',
  );
  if (!access.ok) return access.response;
  let originAllowed = false;
  try {
    const origin = new URL(request.headers.get('origin') || '');
    originAllowed =
      origin.host ===
        (request.headers.get('host') || new URL(request.url).host) &&
      [
        'https:',
        ...(process.env.NODE_ENV === 'production' ? [] : ['http:']),
      ].includes(origin.protocol);
  } catch {}
  if (!originAllowed)
    return Response.json(
      { error: { message: 'Open the admin page and try again.' } },
      { status: 403 },
    );
  try {
    const text = await request.text();
    if (Buffer.byteLength(text) > 65536)
      return Response.json(
        { error: { message: 'The request is too large.' } },
        { status: 413 },
      );
    const body = z
      .object({
        operation: z.enum(['publish-plan', 'update-account', 'events']),
        input: z.unknown(),
      })
      .strict()
      .parse(JSON.parse(text));
    const result = await partnerCore(
      body.operation,
      access.admin.pidUser,
      body.input,
    );
    describeActivity({
      action: body.operation,
      resource:
        body.operation === 'publish-plan'
          ? { planId: result.id, revision: result.revision }
          : {
              accountId: (body.input as any).accountId,
              revision: result.revision,
            },
    });
    return Response.json({ data: result });
  } catch (error) {
    return Response.json(
      {
        error: {
          message:
            error instanceof Error
              ? error.message
              : 'The partner action could not be completed.',
        },
      },
      {
        status:
          error instanceof z.ZodError ? 422 : (error as any).status || 503,
      },
    );
  }
}
export const POST = withAdminActivity('/api/partner-core', activityPOST);
