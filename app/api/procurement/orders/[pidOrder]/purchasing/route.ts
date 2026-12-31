import { getBuyerCapacity } from "@/lib/procurement/buyer-capacity";
import { OperationsError } from "@/lib/procurement/operations-policy";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withAdminActivity, describeActivity } from "@/lib/activity/route";
import { requirePurchasingAccess } from "@/lib/procurement/purchasing-access";
import {
  purchasingStore,
  PurchasingError,
  type Purchasing,
} from "@/lib/procurement/purchasing-store";
import { BUYER_SERVICE, buyerText } from "@/lib/procurement/buyer-policy";
type Context = { params: Promise<{ pidOrder: string }> };
export async function GET(_request: NextRequest, ctx: Context) {
  const access = await requirePurchasingAccess();
  if (!access.ok) return access.response;
  const { pidOrder } = await ctx.params;
  const [p] = await prisma.$queryRaw<
    Array<
      Purchasing & {
        orderStatus: string;
        productCurrency: string | null;
        reviewerName: string | null;
      }
    >
  >`SELECT p.*,o.status orderStatus,o.currencyType productCurrency,NULLIF(TRIM(CONCAT(COALESCE(a.userFirstname,''),' ',COALESCE(a.userLastname,''))),'') reviewerName FROM procurement_purchasing p JOIN orders o ON o.pidOrder=p.pidOrder LEFT JOIN admin a ON a.pidUser=o.pidAdmin WHERE p.pidOrder=${pidOrder}`;
  if (
    !p ||
    (!access.reviewer &&
      !(
        (p.state === "OPEN" && p.orderStatus === "approved") ||
        (p.state === "ACTIVE" && p.buyerId === access.admin.pidUser)
      ))
  )
    return NextResponse.json(
      {
        message:
          "This order is no longer available to claim, or it is assigned to another buyer.",
      },
      { status: 404 },
    );
  const products = await prisma.products.findMany({
    where: { pidOrder },
    select: {
      pidProduct: true,
      productName: true,
      productLink: true,
      productQuantity: true,
      productInfo: true,
      productPrice: true,
    },
  });
  const events =
    access.reviewer || p.buyerId === access.admin.pidUser
      ? await prisma.$queryRaw<
          Array<{
            id: string;
            kind: string;
            note: string | null;
            createdAt: Date;
            actorName: string | null;
          }>
        >`SELECT e.id,e.kind,e.note,e.createdAt,NULLIF(TRIM(CONCAT(COALESCE(a.userFirstname,''),' ',COALESCE(a.userLastname,''))),'') actorName FROM procurement_purchasing_events e LEFT JOIN admin a ON a.pidUser=e.actorId WHERE e.pidOrder=${pidOrder} ORDER BY e.createdAt DESC,e.id DESC LIMIT 100`
      : [];
  const buyers = access.reviewer
    ? await prisma.$queryRaw<
        Array<{ pidUser: string; name: string; active: bigint }>
      >`SELECT a.pidUser,TRIM(CONCAT(COALESCE(a.userFirstname,''),' ',COALESCE(a.userLastname,''))) name,(SELECT COUNT(*) FROM procurement_purchasing p WHERE p.buyerId=a.pidUser AND p.state='ACTIVE') active FROM admin a JOIN admin_permissions ap ON ap.pidUser=a.pidUser WHERE ap.serviceKey=${BUYER_SERVICE} AND ap.canView=1 AND ap.canEdit=1 AND COALESCE(a.userStatus,'') IN ('L2','L3','admin') ORDER BY a.userFirstname`
    : [];
  const notifications = access.reviewer
    ? await prisma.$queryRaw<
        Array<{ status: string; total: bigint }>
      >`SELECT status,COUNT(*) total FROM procurement_buyer_emails WHERE pidOrder=${pidOrder} GROUP BY status`
    : [];
  const [commitment] = await prisma.$queryRaw<
    Array<{ budgetState: string; shipmentCount: bigint; fundingCount: bigint }>
  >`SELECT o.budgetState,JSON_LENGTH(JSON_EXTRACT(o.data,'$.shipments')) shipmentCount,(SELECT COUNT(*) FROM procurement_buyer_funding f WHERE f.pidOrder=o.pidOrder) fundingCount FROM procurement_operations o WHERE o.pidOrder=${pidOrder}`;
  const changeAllowed =
    !commitment ||
    (!Number(commitment.fundingCount) &&
      !Number(commitment.shipmentCount) &&
      !["SUBMITTED", "APPROVED"].includes(commitment.budgetState));
  const buyer = p.buyerId
    ? await prisma.admin.findUnique({
        where: { pidUser: p.buyerId },
        select: { userFirstname: true, userLastname: true },
      })
    : null;
  const safeProducts = products.map((product) => ({
    ...product,
    productName: buyerText(product.productName),
    productInfo: buyerText(product.productInfo),
    productLink: safeLink(product.productLink),
  }));
  return NextResponse.json(
    {
      purchasing: {
        ...p,
        reviewerName: buyerText(p.reviewerName) || "Nigeria team",
        buyerName: buyer
          ? [buyer.userFirstname, buyer.userLastname].filter(Boolean).join(" ")
          : null,
      },
      products: access.reviewer ? products : safeProducts,
      events: events.map((e) => ({
        ...e,
        note: access.reviewer ? e.note : buyerText(e.note),
      })),
      buyers: buyers.map((b) => ({ ...b, active: Number(b.active) })),
      limit: (await getBuyerCapacity(prisma)).limit,
      canChangeBuyer: changeAllowed,
      reviewer: access.reviewer,
      notifications: notifications.map((n) => ({
        ...n,
        total: Number(n.total),
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
function safeLink(value: string | null) {
  try {
    const url = new URL(value || "");
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !/whatsapp|wa\.me|mailto/i.test(url.hostname)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
async function activityPOST(request: NextRequest, ctx: Context) {
  const access = await requirePurchasingAccess("edit");
  if (!access.ok) return access.response;
  if (
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return NextResponse.json(
      { message: "Refresh your dashboard and try again." },
      { status: 403 },
    );
  const { pidOrder } = await ctx.params;
  try {
    const body = await request.json();
    if (
      !Number.isSafeInteger(body.revision) ||
      typeof body.action !== "string" ||
      (body.note !== undefined &&
        (typeof body.note !== "string" || body.note.length > 2000)) ||
      (body.buyerId !== undefined && typeof body.buyerId !== "string")
    )
      return NextResponse.json(
        {
          message:
            "Check the purchasing action and keep updates within 2,000 characters.",
        },
        { status: 400 },
      );
    const result = await purchasingStore(prisma).act({
      pidOrder,
      actorId: access.admin.pidUser,
      reviewer: access.reviewer,
      action: body.action,
      buyerId: body.buyerId,
      revision: body.revision,
      note: body.note,
    });
    describeActivity({
      pidOrder,
      action: body.action,
      orderNumber: result.orderNumber,
      buyerId: result.buyerId,
      state: result.state,
    });
    return NextResponse.json({
      message:
        body.action === "claim"
          ? "Order claimed. You can now start purchasing."
          : "Purchasing updated.",
      purchasing: result,
    });
  } catch (error) {
    if (error instanceof PurchasingError || error instanceof OperationsError)
      return NextResponse.json(
        { message: error.message },
        { status: error.status },
      );
    console.error("Purchasing action failed");
    return NextResponse.json(
      { message: "Unable to update purchasing. Refresh and retry." },
      { status: 500 },
    );
  }
}
export const POST = withAdminActivity(
  "/api/procurement/orders/[pidOrder]/purchasing",
  activityPOST,
);
