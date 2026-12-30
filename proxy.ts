import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/jwt";
import {
  isBuyerOnly,
  buyerRequestAllowed,
} from "@/lib/procurement/buyer-policy";
export async function proxy(request: NextRequest) {
  const token = request.cookies.get("token")?.value;
  if (!token) return NextResponse.next();
  const payload = verifyToken(token) as { pidUser?: string } | null;
  if (!payload?.pidUser) return NextResponse.next();
  try {
    const [admin] = await prisma.$queryRaw<
      Array<{
        userStatus: string | null;
        canView: number | null;
        warehouseView: number | null;
        fundingView: number | null;
        permissionCount: bigint;
      }>
    >`SELECT a.userStatus,p.canView,w.canView warehouseView,f.canView fundingView,(SELECT COUNT(*) FROM admin_permissions ap WHERE ap.pidUser=a.pidUser AND ap.canView=1) permissionCount FROM admin a LEFT JOIN admin_permissions p ON p.pidUser=a.pidUser AND p.serviceKey='procurement_buying' LEFT JOIN admin_permissions w ON w.pidUser=a.pidUser AND w.serviceKey='procurement_warehouse' LEFT JOIN admin_permissions f ON f.pidUser=a.pidUser AND f.serviceKey='procurement_funding' WHERE a.pidUser=${payload.pidUser}`;
    if (
      admin &&
      (isBuyerOnly(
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
          Number(admin.permissionCount) === 0)) &&
      !buyerRequestAllowed(request.nextUrl.pathname, request.method)
    ) {
      if (request.nextUrl.pathname.startsWith("/dashboard"))
        return NextResponse.redirect(
          new URL("/dashboard/procurement", request.url),
        );
      return NextResponse.json(
        { message: "Your role can access procurement operations only." },
        { status: 403 },
      );
    }
    return NextResponse.next();
  } catch (error) {
    console.error('Admin role boundary database check failed', {
      code: (error as { code?: string }).code || 'DATABASE_READ_FAILED',
      databaseCode: (error as { meta?: { code?: string } }).meta?.code,
    });
    return NextResponse.json(
      { message: "Access could not be checked. Please retry." },
      { status: 503 },
    );
  }
}
export const config = { matcher: ["/api/:path*", "/dashboard/:path*"] };
