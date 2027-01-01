import { ADMIN_SESSION_COOKIE } from '@/lib/auth/session-cookie';
import { adminSessionIsCurrent } from "@/lib/admin-password";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/jwt";
import { isBuyerOnly } from "@/lib/procurement/buyer-policy";

// A normal Node route keeps the trusted CA/native database engine in the
// established API bundle. Never trust role claims supplied by the browser.
export async function GET(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const payload = token
    ? (verifyToken(token) as { pidUser?: string; sessionVersion?: string } | null)
    : null;
  if (!payload?.pidUser)
    return NextResponse.json({ message: "Sign in." }, { status: 401 });
  const [admin] = await prisma.$queryRaw<
    Array<{
      userStatus: string | null;
      userSession: string | null;
      canView: number | null;
      warehouseView: number | null;
      receiptView: number | null;
      reviewerView: number | null;
      fundingView: number | null;
      permissionCount: bigint;
    }>
  >`SELECT a.userStatus,a.userSession,p.canView,w.canView warehouseView,wr.canView receiptView,(SELECT COUNT(*) FROM admin_permissions rp WHERE rp.pidUser=a.pidUser AND rp.canView=1 AND rp.serviceKey IN ('procurement','shipping_only')) reviewerView,f.canView fundingView,(SELECT COUNT(*) FROM admin_permissions ap WHERE ap.pidUser=a.pidUser AND ap.canView=1) permissionCount FROM admin a LEFT JOIN admin_permissions p ON p.pidUser=a.pidUser AND p.serviceKey='procurement_buying' LEFT JOIN admin_permissions w ON w.pidUser=a.pidUser AND w.serviceKey='procurement_warehouse' LEFT JOIN admin_permissions wr ON wr.pidUser=a.pidUser AND wr.serviceKey='warehouse' LEFT JOIN admin_permissions f ON f.pidUser=a.pidUser AND f.serviceKey='procurement_funding' WHERE a.pidUser=${payload.pidUser}`;
  if (!admin || !adminSessionIsCurrent(admin.userSession, payload.sessionVersion))
    return NextResponse.json({ message: "Sign in again." }, { status: 401 });
  const restricted =
    isBuyerOnly(
      admin.userStatus,
      admin.canView
        ? ["procurement_buying"]
        : admin.warehouseView
          ? ["procurement_warehouse"]
          : admin.fundingView && Number(admin.permissionCount) === 1
            ? ["procurement_funding"]
            : [],
    ) ||
    (!["L1", "superadmin"].includes(admin.userStatus || "") &&
      (Number(admin.permissionCount) === 0 || (!!admin.receiptView && !Number(admin.reviewerView))));
  return NextResponse.json(
    { restricted, ...(admin.receiptView&&!admin.canView?{warehouse:true}:{}) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
