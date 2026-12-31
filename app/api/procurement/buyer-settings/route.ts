import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { isSuperAdminStatus } from '@/lib/accessControl';
import { validPublicFormOrigin } from '@/lib/security/publicFormOrigin';
import { withAdminActivity, describeActivity } from '@/lib/activity/route';
import { getBuyerCapacity, parseBuyerCapacity } from '@/lib/procurement/buyer-capacity';

const reply = (body: object, status = 200) => NextResponse.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});
async function access(action: 'view' | 'edit') {
  const result = await requireAdminServiceAccess('system_settings', action);
  if (!result.ok) return result;
  if (!isSuperAdminStatus(result.admin.userStatus)) return {
    ok: false as const,
    response: reply({ message: 'Only the Super Admin can manage buyer capacity.' }, 403),
  };
  return result;
}
export async function GET() {
  const allowed = await access('view');
  if (!allowed.ok) return allowed.response;
  return reply(await getBuyerCapacity(prisma));
}
async function activityPUT(request: Request) {
  const allowed = await access('edit');
  if (!allowed.ok) return allowed.response;
  if (!request.headers.get('origin') || !validPublicFormOrigin(request) || request.headers.get('sec-fetch-site') === 'cross-site')
    return reply({ message: 'Refresh and try again.' }, 403);
  let body: { limit?: unknown; revision?: unknown };
  let limit: number;
  try {
    if (Number(request.headers.get('content-length')) > 2048) throw Error('Request is too large.');
    const raw = await request.text();
    if (raw.length > 2048) throw Error('Request is too large.');
    body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Invalid request.');
    limit = parseBuyerCapacity(body.limit);
    if (typeof body.revision !== 'number' || !Number.isSafeInteger(body.revision) || body.revision < 0)
      throw Error('Refresh the settings before saving.');
  } catch (error) {
    return reply({ message: error instanceof Error ? error.message : 'Invalid request.' }, 400);
  }
  const changed = await prisma.$transaction(async tx => {
    const [before] = await tx.$queryRaw<Array<{ maxActiveOrders: number; revision: number }>>`SELECT maxActiveOrders,revision FROM procurement_buying_settings WHERE id=1 FOR UPDATE`;
    if (!before || before.revision !== body.revision) return null;
    await tx.$executeRaw`UPDATE procurement_buying_settings SET maxActiveOrders=${limit},revision=revision+1,updatedBy=${allowed.admin.pidUser},updatedAt=NOW(3) WHERE id=1 AND revision=${body.revision}`;
    return { before: before.maxActiveOrders, revision: before.revision + 1 };
  });
  if (!changed) return reply({ message: 'These settings changed. Refresh before saving again.' }, 409);
  describeActivity({ action: 'update_buyer_capacity', before: changed.before, after: limit, existingAssignmentsPreserved: true });
  return reply({ limit, revision: changed.revision, message: 'Buyer order limit saved.' });
}
export const PUT = withAdminActivity('/api/procurement/buyer-settings', activityPUT);
