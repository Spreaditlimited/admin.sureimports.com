import { ADMIN_SESSION_COOKIE } from '@/lib/auth/session-cookie';
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { verifyToken } from "@/lib/jwt";
import { prisma } from "@/lib/prisma";
import type { OperationsActor } from "./operations-store";
export async function requireOperationsAccess(
  action: "view" | "edit" = "view",
) {
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value,
    payload = token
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
  const rows = await prisma.$queryRaw<
    Array<{
      pidUser: string;
      userStatus: string | null;
      serviceKey: string | null;
      canView: number | null;
      canEdit: number | null;
    }>
  >`SELECT a.pidUser,a.userStatus,p.serviceKey,p.canView,p.canEdit FROM admin a LEFT JOIN admin_permissions p ON p.pidUser=a.pidUser AND p.serviceKey IN ('procurement','procurement_buying','procurement_warehouse','procurement_funding') WHERE a.pidUser=${payload.pidUser}`;
  if (!rows.length)
    return {
      ok: false as const,
      response: NextResponse.json(
        { message: "Sign in again." },
        { status: 401 },
      ),
    };
  const can = (key: string) =>
    rows.some(
      (r) =>
        r.serviceKey === key && r.canView && (action === "view" || r.canEdit),
    );
  const superadmin = ["L1", "superadmin"].includes(rows[0].userStatus || ""),
    buyer = !superadmin && can("procurement_buying"),
    warehouse = superadmin || (!buyer && can("procurement_warehouse")),
    restricted = buyer || (!superadmin && warehouse);
  const actor: OperationsActor = {
    pidUser: payload.pidUser,
    reviewer: superadmin || (!restricted && can("procurement")),
    buyer,
    warehouse,
    canFund:
      superadmin ||
      (!restricted &&
        rows.some(
          (r) =>
            r.serviceKey === "procurement_funding" && r.canView && r.canEdit,
        )),
  };
  const financeView = !restricted && can("procurement_funding");
  if (!actor.reviewer && !buyer && !warehouse && !financeView)
    return {
      ok: false as const,
      response: NextResponse.json(
        { message: "Procurement access is not assigned to your account." },
        { status: 403 },
      ),
    };
  return {
    ok: true as const,
    actor,
    role: actor.reviewer
      ? "reviewer"
      : buyer
        ? "buyer"
        : warehouse
          ? "warehouse"
          : "funding",
  };
}
