import { redirect } from 'next/navigation';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { readFinance, serializable } from '@/lib/business-finance/read';
import FinanceWorkspace from './FinanceWorkspace';
export const dynamic = 'force-dynamic';
export default async function BusinessPerformance({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string;
    start?: string;
    end?: string;
    view?: string;
  }>;
}) {
  const access = await requireAdminServiceAccess('business_finance', 'view');
  if (!access.ok) redirect('/dashboard');
  const edit = await requireAdminServiceAccess('business_finance', 'edit');
  const params = await searchParams;
  try {
    return (
      <FinanceWorkspace
        initial={serializable(await readFinance(params)) as never}
        canEdit={edit.ok}
        superAdmin={['L1', 'superadmin'].includes(
          access.admin.userStatus || '',
        )}
      />
    );
  } catch {
    return (
      <main className="mx-auto max-w-[1400px] space-y-4 p-6">
        <h1 className="text-2xl font-semibold">Business performance</h1>
        <p className="text-muted-foreground">
          Financial reporting is temporarily unavailable. Check that the finance
          database update has been applied, then reload this page. Existing
          customer payments and orders remain available in their usual sections.
        </p>
      </main>
    );
  }
}
