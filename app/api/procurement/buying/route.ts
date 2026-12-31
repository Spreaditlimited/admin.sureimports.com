import { getBuyerCapacity } from "@/lib/procurement/buyer-capacity";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePurchasingAccess } from "@/lib/procurement/purchasing-access";
import { buyerText } from "@/lib/procurement/buyer-policy";
export async function GET(request: NextRequest) {
  const access = await requirePurchasingAccess();
  if (!access.ok) return access.response;
  const mine = request.nextUrl.searchParams.get("view") === "mine";
  const q = (request.nextUrl.searchParams.get("q") || "")
    .trim()
    .replace(/^#/, "")
    .slice(0, 80);
  const rows = await prisma.$queryRaw<
    Array<{
      pidOrder: string;
      orderNumber: number;
      state: string;
      revision: number;
      claimedAt: Date | null;
      buyerId: string | null;
      approvedAt: Date;
      status: string;
      reviewerName: string | null;
      buyerName: string | null;
      productCount: bigint;
    }>
  >`
  SELECT p.pidOrder,p.orderNumber,p.state,p.revision,p.claimedAt,p.buyerId,p.approvedAt,o.status,
   NULLIF(TRIM(CONCAT(COALESCE(r.userFirstname,''),' ',COALESCE(r.userLastname,''))),'') reviewerName,
   NULLIF(TRIM(CONCAT(COALESCE(b.userFirstname,''),' ',COALESCE(b.userLastname,''))),'') buyerName,
   (SELECT COUNT(*) FROM products pr WHERE pr.pidOrder=p.pidOrder) productCount
  FROM procurement_purchasing p JOIN orders o ON o.pidOrder=p.pidOrder
  LEFT JOIN admin r ON r.pidUser=o.pidAdmin LEFT JOIN admin b ON b.pidUser=p.buyerId
  WHERE ((${mine}=1 AND p.buyerId=${access.admin.pidUser} AND p.state='ACTIVE') OR (${mine}=0 AND p.state='OPEN' AND o.status='approved'))
   AND (${q}='' OR CAST(p.orderNumber AS CHAR)=${q} OR p.pidOrder=${q}) ORDER BY p.orderNumber ASC LIMIT 100`;
  const [counts] = await prisma.$queryRaw<
    Array<{ active: bigint; available: bigint }>
  >`SELECT
  (SELECT COUNT(*) FROM procurement_purchasing WHERE buyerId=${access.admin.pidUser} AND state='ACTIVE') active,
  (SELECT COUNT(*) FROM procurement_purchasing p JOIN orders o ON o.pidOrder=p.pidOrder WHERE p.state='OPEN' AND o.status='approved') available`;
  return NextResponse.json(
    {
      orders: rows.map((r) => ({
        ...r,
        reviewerName: buyerText(r.reviewerName) || "Nigeria team",
        buyerName: buyerText(r.buyerName),
        productCount: Number(r.productCount),
      })),
      active: Number(counts.active),
      available: Number(counts.available),
      limit: (await getBuyerCapacity(prisma)).limit,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
