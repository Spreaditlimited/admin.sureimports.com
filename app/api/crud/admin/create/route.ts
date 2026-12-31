import { adminPasswordError } from '@/lib/admin-password';
import { normalizeAdminPhone } from '@/lib/admin-phone';
import { withAdminActivity } from '@/lib/activity/route';
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { ALL_SERVICE_KEYS, isSuperAdminOnlyService, isSuperAdminStatus } from '@/lib/accessControl';
import { validProcurementServices } from '@/lib/procurement/buyer-policy';
import { ADMIN_SERVICE_KEY, requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';

const SERVICE_KEYS = new Set<string>(ALL_SERVICE_KEYS);

 async function activityPOST(request: Request) {
  const access = await requireAdminServiceAccess(ADMIN_SERVICE_KEY, 'edit');
  if (!access.ok) return access.response;

  const formData = await request.formData();
  const pidAdminUser = formData.get('pidAdminUser') as string;
  const accountName = formData.get('accountName') as string;
  const firstName = formData.get('firstName') as string;
  const lastName = formData.get('lastName') as string;
  const email = formData.get('email') as string;
  const phone = formData.get('phone') as string;
  let normalizedPhone: string | null;
  try { normalizedPhone = normalizeAdminPhone(phone); }
  catch (error) { return NextResponse.json({ message: (error as Error).message }, { status: 400 }); }
  const password = formData.get('password') as string;
  const authorizationLevel = formData.get('authorizationLevel') as string;
  const passwordError = adminPasswordError(password);
  if (passwordError) return NextResponse.json({message:passwordError},{status:400});
  if (!['L1','L2','L3'].includes(authorizationLevel)) return NextResponse.json({message:'Choose a valid admin level.'},{status:400});
  if (authorizationLevel === 'L1' && !isSuperAdminStatus(access.admin.userStatus)) return NextResponse.json({message:'Only a super admin can create another super admin.'},{status:403});
  const serviceKeysRaw = formData.get('serviceKeys') as string | null;

  let serviceKeys: string[] = [];
  if (serviceKeysRaw) {
    try {
      const parsed = JSON.parse(serviceKeysRaw);
      if (Array.isArray(parsed)) {
        serviceKeys = parsed.filter(
          (key): key is string => typeof key === 'string' && SERVICE_KEYS.has(key)
        );
      }
    } catch {
      serviceKeys = [];
    }
  }

  if (serviceKeys.some(isSuperAdminOnlyService)) return NextResponse.json({message:'Group Buy and Training are available to super admins only for now.'},{status:400});
  if (!validProcurementServices(serviceKeys)) return NextResponse.json({message:'Assign Buyer or Warehouse Manager on its own. Reviewer and other services include customer information.'},{status:400});

  const existingUser = await prisma.admin.findUnique({ where: { userEmail: email } });
  if (existingUser) {
    return NextResponse.json(
      { statusx: 'USER_EXISTS', message: 'Admin User already exists!' },
      { status: 401 }
    );
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const now = new Date();

  const admin = await prisma.$transaction(async (tx) => {
    const createdAdmin = await tx.admin.create({
      data: {
        pidUser: pidAdminUser,
        userFirstname: firstName,
        userLastname: lastName,
        userEmail: email,
        userPhone: normalizedPhone,
        userPassword: hashedPassword,
        userStatus: authorizationLevel,
        userExt1: accountName,
        createdAt: now,
      },
    });

    if (serviceKeys.length > 0 && authorizationLevel !== 'L1') {
      await tx.admin_permissions.createMany({
        data: serviceKeys.map((serviceKey) => ({
          pidPermission: `ADMPERM_${pidAdminUser}_${serviceKey}`,
          pidUser: pidAdminUser,
          serviceKey,
          canView: true,
          canEdit: true,
          createdAt: now,
          updatedAt: now,
        })),
      });
    }

    return createdAdmin;
  });

  if (admin && admin.id) {
    return NextResponse.json(
      { statusx: 'SUCCESS', message: 'Admin User was successfuly created.' },
      { status: 200 }
    );
  }

  return NextResponse.json(
    { statusx: 'FAILED', message: 'Admin User Creation Failed!' },
    { status: 401 }
  );
}

export const POST = withAdminActivity('/api/crud/admin/create', activityPOST);
