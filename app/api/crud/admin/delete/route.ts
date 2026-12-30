import { releaseBuyerAssignments } from '@/lib/procurement/revoke-buyer';
import { withAdminActivity } from '@/lib/activity/route';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ADMIN_SERVICE_KEY, requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';

 async function activityGET(request: NextRequest) {
  const access = await requireAdminServiceAccess(ADMIN_SERVICE_KEY, 'edit');
  if (!access.ok) return access.response;

  const pidUser = request.nextUrl.searchParams.get('pidUser') as string;

  try {
    await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT pidUser FROM admin WHERE pidUser=${pidUser} FOR UPDATE`;
      const buyer=await tx.admin_permissions.findUnique({where:{pidUser_serviceKey:{pidUser,serviceKey:'procurement_buying'}}});
      if(buyer?.canView) await releaseBuyerAssignments(tx,pidUser,access.admin.pidUser);
      await tx.admin.delete({where:{pidUser}});
    });

    return NextResponse.json(
      { statusx: 'SUCCESS', message: 'Admin User was successfully deleted!' },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { statusx: 'FAILED', message: 'Failed to delete admin user' },
      { status: 401 }
    );
  }
}

export const GET = withAdminActivity('/api/crud/admin/delete', activityGET);
