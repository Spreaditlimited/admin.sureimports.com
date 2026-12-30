import { requireAdminServiceAccess } from '@/app/api/_lib/adminAccess';
import { getShippingPresentation } from '@/lib/shippingPresentationServer';
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma"; // Assuming you have Prisma setup

export async function GET(request: NextRequest) {
  const access=await requireAdminServiceAccess('procurement','view');
  if(!access.ok) return access.response;
  const pidOrder = request.nextUrl.searchParams.get("pidOrder")?.trim();
  const status = request.nextUrl.searchParams.get("status") || "";
  const search =
    request.nextUrl.searchParams.get("search")?.trim().slice(0, 160) || "";
  const numbered = /^#?\d+$/.test(search) ? await prisma.$queryRaw<Array<{pidOrder:string}>>`SELECT pidOrder FROM procurement_purchasing WHERE orderNumber=${Number(search.replace('#',''))}` : [];
  const searchTerms = search.toLowerCase().split(/\s+/).filter(Boolean);

  const orderALL = await prisma.orders.findMany({
    take: search ? 100 : 50,
    where: {
      ...(pidOrder ? { pidOrder } : { status }),
      ...(searchTerms.length
        ? {
            AND: searchTerms.map((term) => ({
              OR: [
                ...(numbered.length ? [{pidOrder:{in:numbered.map(n=>n.pidOrder)}}] : []),
                { pidOrder: { contains: term } },
                { pidUser: { contains: term } },
                { orderName: { contains: term } },
                { destinationCountry: { contains: term } },
                { shippingPlan: { contains: term } },
                { orderCategory: { contains: term } },
                { shippingAddress: { contains: term } },
                { trackingNumber: { contains: term } },
                { trackingCompany: { contains: term } },
                { user: { userFirstname: { contains: term } } },
                { user: { userLastname: { contains: term } } },
                { user: { userEmail: { contains: term } } },
                { user: { userPhone: { contains: term } } },
                { user: { phone: { contains: term } } },
                { products: { some: { productName: { contains: term } } } },
                { products: { some: { productCategory: { contains: term } } } },
                { products: { some: { productLink: { contains: term } } } },
              ],
            })),
          }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
    include: {
      user: true,
    },
  });

  const claimantIds = Array.from(
    new Set(
      orderALL
        .map((order) => order.pidAdmin)
        .filter((value): value is string => Boolean(value)),
    ),
  );
  const claimants = claimantIds.length
    ? await prisma.admin.findMany({
        where: { pidUser: { in: claimantIds } },
        select: {
          pidUser: true,
          userFirstname: true,
          userLastname: true,
          userEmail: true,
        },
      })
    : [];
  const claimantById = new Map(
    claimants.map((admin) => [admin.pidUser, admin]),
  );
  const numbers = orderALL.length ? await prisma.$queryRaw<Array<{pidOrder:string;orderNumber:number;state:string;buyerName:string|null}>>`SELECT p.pidOrder,p.orderNumber,p.state,NULLIF(TRIM(CONCAT(COALESCE(a.userFirstname,''),' ',COALESCE(a.userLastname,''))),'') buyerName FROM procurement_purchasing p LEFT JOIN admin a ON a.pidUser=p.buyerId WHERE p.pidOrder IN (${(await import('@prisma/client')).Prisma.join(orderALL.map(o=>o.pidOrder))})` : [];
  const numberById=new Map(numbers.map(n=>[n.pidOrder,n]));
  const presentation = await getShippingPresentation();
  const ordersWithClaims = orderALL.map((order) => {
    const claimant = order.pidAdmin ? claimantById.get(order.pidAdmin) : null;
    const adminName = claimant
      ? [claimant.userFirstname, claimant.userLastname]
          .filter(Boolean)
          .join(" ")
          .trim() || claimant.userEmail
      : null;

    return {
      ...order,
      orderNumber: numberById.get(order.pidOrder)?.orderNumber || null,
      purchasing: numberById.get(order.pidOrder) || null,
      destinationCountryName: presentation.country(order.destinationCountry),
      shippingPlanDisplayName: presentation.method(order.shippingPlan),
      shippingTimeline: presentation.timeline(order.destinationCountry, order.shippingPlan),
      claimedByAdmin: order.pidAdmin
        ? {
            pidAdmin: order.pidAdmin,
            adminName: adminName || order.pidAdmin,
            claimedAt: order.claimedAt,
          }
        : null,
    };
  });

  return NextResponse.json(ordersWithClaims, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    },
  });
}
