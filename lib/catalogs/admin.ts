import 'server-only';
import { NextResponse } from 'next/server';
import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { canManageCatalogs } from './policy.mjs';
export async function requireCatalogAdmin() {
 const access=await requireAdminServiceAccess('supplier_intelligence','edit');
 if(!access.ok)return access;
 if(!canManageCatalogs(access.admin.userStatus))return {ok:false as const,response:NextResponse.json({error:'Super admin access required'},{status:403})};
 return access;
}
export const privateHeaders={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'};
