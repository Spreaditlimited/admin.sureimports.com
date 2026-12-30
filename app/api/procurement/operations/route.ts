import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOperationsAccess } from "@/lib/procurement/operations-access";
export async function GET(request: NextRequest) {
  const access = await requireOperationsAccess();
  if (!access.ok) return access.response;
  const q = (request.nextUrl.searchParams.get("q") || "")
      .trim()
      .replace(/^#/, "")
      .slice(0, 80),
    stage = request.nextUrl.searchParams.get("stage") || "active";
  const cursor = Math.max(
    0,
    Number(request.nextUrl.searchParams.get("before")) || 0,
  );
  const rows = await prisma.$queryRaw<
    Array<{
      pidOrder: string;
      orderNumber: number;
      state: string;
      claimedAt: Date | null;
      budgetState: string | null;
      fundingState: string | null;
      warehouseState: string | null;
      buyerName: string | null;
    }>
  >`SELECT p.pidOrder,p.orderNumber,p.state,p.claimedAt,o.budgetState,o.fundingState,o.warehouseState,NULLIF(TRIM(CONCAT(COALESCE(a.userFirstname,''),' ',COALESCE(a.userLastname,''))),'') buyerName FROM procurement_purchasing p LEFT JOIN procurement_operations o ON o.pidOrder=p.pidOrder LEFT JOIN admin a ON a.pidUser=p.buyerId WHERE p.buyerId IS NOT NULL AND p.state IN ('ACTIVE','HANDOVER') AND (${access.actor.buyer}=0 OR p.buyerId=${access.actor.pidUser}) AND (${q}='' OR CAST(p.orderNumber AS CHAR)=${q} OR p.pidOrder=${q}) AND (${cursor}=0 OR p.orderNumber<${cursor}) AND ((${stage}='verified' AND o.warehouseState='VERIFIED') OR (${stage}<>'verified' AND p.state='ACTIVE')) ORDER BY p.orderNumber DESC LIMIT 51`;
  const page = rows.slice(0, 50);
  return NextResponse.json(
    {
      role: access.role,
      orders: page,
      nextBefore: rows.length > 50 ? page.at(-1)!.orderNumber : null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
