import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
export async function trainingAccess(edit = false) {
  const access = await requireAdminServiceAccess('training', edit ? 'edit' : 'view');
  if (access.ok) return access;
  return edit ? access : requireAdminServiceAccess('training', 'edit');
}
