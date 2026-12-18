import 'server-only';
import { prisma } from '@/lib/prisma';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { warrantyEndpoints } from './http';
export async function warrantyAdmin(edit = false) {
 const access=await requireAdminServiceAccess('warranty_claims',edit?'edit':'view');
 if(!access.ok)return null;
 const editable=edit ? access : await requireAdminServiceAccess('warranty_claims','edit');
 const financial=await requireAdminServiceAccess('warranty_finance','edit');
 return {id:access.admin.pidUser,kind:'ADMIN' as const,canEdit:editable.ok,canFinance:financial.ok};
}
export const adminWarranty=warrantyEndpoints(prisma,warrantyAdmin);
