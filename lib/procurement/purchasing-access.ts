import { ADMIN_SESSION_COOKIE } from '@/lib/auth/session-cookie';
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { verifyToken } from "@/lib/jwt";
import { prisma } from "@/lib/prisma";
import { isSuperAdminStatus } from "@/lib/accessControl";
export async function requirePurchasingAccess(
  action: "view" | "edit" = "view",
) {
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  const payload = token
    ? (verifyToken(token) as { pidUser?: string } | null)
    : null;
  if (!payload?.pidUser)
    return {
      ok: false as const,
      response: NextResponse.json(
        { message: "Sign in to continue." },
        { status: 401 },
      ),
    };
  const [row] = await prisma.$queryRaw<
    Array<{
      pidUser: string;
      userStatus: string | null;
      buyerView: number | null;
      buyerEdit: number | null;
      reviewerView: number | null;
      reviewerEdit: number | null;
    }>
  >`SELECT a.pidUser,a.userStatus,b.canView buyerView,b.canEdit buyerEdit,r.canView reviewerView,r.canEdit reviewerEdit FROM admin a LEFT JOIN admin_permissions b ON b.pidUser=a.pidUser AND b.serviceKey='procurement_buying' LEFT JOIN admin_permissions r ON r.pidUser=a.pidUser AND r.serviceKey='procurement' WHERE a.pidUser=${payload.pidUser}`;
  if (!row)
    return {
      ok: false as const,
      response: NextResponse.json(
        { message: "Sign in to continue." },
        { status: 401 },
      ),
    };
  const superadmin = isSuperAdminStatus(row.userStatus);
  const reviewer =
    superadmin ||
    (!row.buyerView &&
      !!row.reviewerView &&
      (action === "view" || !!row.reviewerEdit));
  const buyer = !!row.buyerView && (action === "view" || !!row.buyerEdit);
  if (!reviewer && !buyer)
    return {
      ok: false as const,
      response: NextResponse.json(
        { message: "Purchasing access is not assigned to your account." },
        { status: 403 },
      ),
    };
  return {
    ok: true as const,
    admin: { pidUser: row.pidUser, userStatus: row.userStatus },
    reviewer,
  };
}
