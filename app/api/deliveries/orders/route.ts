import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { deliverySourceService } from "@/lib/fez/linked-orders";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const deliveryAccess = await requireAdminServiceAccess("deliveries", "view");
  if (!deliveryAccess.ok) return deliveryAccess.response;
  const p = new URL(request.url).searchParams,
    type = p.get("type") || "",
    q = (p.get("q") || "").trim();
  let service;
  try {
    service = deliverySourceService(type);
  } catch {
    return Response.json(
      { message: "Choose an order type." },
      { status: 400, headers },
    );
  }
  const access = await requireAdminServiceAccess(service, "view");
  if (!access.ok) return access.response;
  if (q.length < 2 || q.length > 80 || /[\x00-\x1f]/.test(q))
    return Response.json({ orders: [] }, { headers });
  const term = "%" + q.replace(/[\\%_]/g, "\\$&") + "%";
  try {
    const rows =
      type === "SHIPPING_ONLY"
        ? await prisma.$queryRaw<
            any[]
          >`SELECT s.pidShippingOnly id,s.shippingName label,s.status,CONCAT_WS(' ',u.userFirstname,u.userLastname) customer FROM shipping_only s LEFT JOIN users u ON u.pidUser=s.pidUser WHERE s.pidShippingOnly LIKE ${term} OR s.shippingName LIKE ${term} OR u.userFirstname LIKE ${term} OR u.userLastname LIKE ${term} ORDER BY s.createdAt DESC LIMIT 20`
        : type === "PROCUREMENT"
          ? await prisma.$queryRaw<
              any[]
            >`SELECT o.pidOrder id,o.orderName label,o.status,CONCAT_WS(' ',u.userFirstname,u.userLastname) customer FROM orders o LEFT JOIN users u ON u.pidUser=o.pidUser WHERE o.mergedIntoOrderId IS NULL AND (o.pidOrder LIKE ${term} OR o.orderName LIKE ${term} OR u.userFirstname LIKE ${term} OR u.userLastname LIKE ${term}) ORDER BY o.createdAt DESC LIMIT 20`
          : await prisma.$queryRaw<
              any[]
            >`SELECT COALESCE(NULLIF(s.ext1,''),s.pidStore) id,MIN(s.product_name) label,MIN(s.status) status,CONCAT_WS(' ',u.userFirstname,u.userLastname) customer FROM store_sales s LEFT JOIN users u ON u.pidUser=s.pidUser WHERE s.ext1 LIKE ${term} OR s.pidStore LIKE ${term} OR s.product_name LIKE ${term} OR u.userFirstname LIKE ${term} OR u.userLastname LIKE ${term} GROUP BY COALESCE(NULLIF(s.ext1,''),s.pidStore),u.userFirstname,u.userLastname ORDER BY MAX(s.createdAt) DESC LIMIT 20`;
    return Response.json({ orders: rows }, { headers });
  } catch {
    return Response.json(
      { message: "Could not search orders. Please try again." },
      { status: 503, headers },
    );
  }
}
