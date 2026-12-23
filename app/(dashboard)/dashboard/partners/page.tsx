import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { redirect } from 'next/navigation';
import PartnerCoreWorkspace from './PartnerCoreWorkspace';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const access = await requireAdminServiceAccess('partner_platform', 'view');
  if (!access.ok) redirect('/dashboard');
  const edit = await requireAdminServiceAccess('partner_platform', 'edit');
  const docsUrl = new URL('/docs', process.env.PARTNER_CORE_ADMIN_API_URL || 'https://partner.sureimports.com').href;
  return <PartnerCoreWorkspace canEdit={edit.ok} docsUrl={docsUrl} />;
}
