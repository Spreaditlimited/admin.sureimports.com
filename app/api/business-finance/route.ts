import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { withAdminActivity, describeActivity } from '@/lib/activity/route';
import { exportFinance } from '@/lib/business-finance/export';
import { FinanceError } from '@/lib/business-finance/policy';
import { mutateFinance, previewFinance } from '@/lib/business-finance/store';
import { readFinance, serializable } from '@/lib/business-finance/read';
import { validPublicFormOrigin } from '@/lib/security/publicFormOrigin';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const access = await requireAdminServiceAccess('business_finance', 'view');
  if (!access.ok) return access.response;
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    if (params.preview)
      return Response.json(serializable(await previewFinance(params.preview)), {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    if (params.format === 'csv')
      return new Response(await exportFinance(params), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition':
            'attachment; filename=Sure-Imports-finance.csv',
          'Cache-Control': 'private, no-store',
        },
      });
    return Response.json(
      serializable(
        await readFinance(
          Object.fromEntries(new URL(request.url).searchParams),
        ),
      ),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return Response.json(
      {
        message:
          e instanceof FinanceError
            ? e.message
            : 'Financial reporting is temporarily unavailable.',
      },
      { status: e instanceof FinanceError ? e.status : 503 },
    );
  }
}
export const POST = withAdminActivity(
  '/api/business-finance',
  async (request: Request) => {
    const access = await requireAdminServiceAccess('business_finance', 'edit');
    if (!access.ok) return access.response;
    if (!request.headers.get('origin') || !validPublicFormOrigin(request))
      return Response.json(
        { message: 'Invalid request origin.' },
        { status: 403 },
      );
    try {
      const raw = await request.text();
      if (Buffer.byteLength(raw) > 24000)
        return Response.json(
          { message: 'The request is too large.' },
          { status: 413 },
        );
      const b = JSON.parse(raw),
        result = await mutateFinance(access.admin, b);
      describeActivity({
        action: b.action,
        recordId: result.id,
        replayed: result.replayed,
      });
      return Response.json(result, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    } catch (e) {
      if (e instanceof SyntaxError)
        return Response.json(
          { message: 'The request is not valid JSON.' },
          { status: 400 },
        );
      const known = e instanceof FinanceError;
      const duplicate = (e as { code?: string })?.code === 'P2002';
      return Response.json(
        {
          message: known
            ? e.message
            : duplicate
              ? 'This reference has already been recorded. Refresh and open the existing record.'
              : 'The financial record could not be saved. Refresh and check the record before retrying.',
        },
        { status: known ? e.status : duplicate ? 409 : 503 },
      );
    }
  },
);
