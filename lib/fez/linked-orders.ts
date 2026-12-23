import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import type { DeliveryDb } from "./shop-store";
import { ShopDeliveryError } from "./shop-policy";
export type LinkedDeliveryType = "SHIPPING_ONLY" | "PROCUREMENT";
export function deliverySourceService(type: string) {
  if (type === "SHIPPING_ONLY") return "shipping_only";
  if (type === "PROCUREMENT") return "procurement";
  if (type === "STORE") return "store_mgt";
  throw new ShopDeliveryError("Choose a supported order type.");
}
export async function linkedDeliveryOrder(
  db: DeliveryDb,
  type: string,
  id: string,
  lock = false,
) {
  if (
    !["SHIPPING_ONLY", "PROCUREMENT"].includes(type) ||
    !id ||
    id.length > 191
  )
    throw new ShopDeliveryError("Choose a valid existing order.");
  const rows =
    type === "SHIPPING_ONLY"
      ? await db.$queryRaw<any[]>(
          Prisma.sql`SELECT s.pidShippingOnly id,s.pidUser,s.shippingName label,s.status,s.shippingTo destination,s.updatedAt,s.description,u.userFirstname,u.userLastname,u.userEmail,u.userPhone,u.userShippingAddress,u.userShippingAddress2,s.whatsappNumber,NULL shippingAddress,NULL partnerId,NULL paymentStatus,1 partnerClear,j.payload partnerPayload FROM shipping_only s LEFT JOIN users u ON u.pidUser=s.pidUser LEFT JOIN partner_service_jobs j ON j.orderReference=s.pidShippingOnly AND j.pidUser=s.pidUser WHERE s.pidShippingOnly=${id} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
        )
      : await db.$queryRaw<any[]>(
          Prisma.sql`SELECT o.pidOrder id,o.pidUser,o.orderName label,o.status,o.destinationCountry destination,o.updatedAt,NULL description,u.userFirstname,u.userLastname,u.userEmail,u.userPhone,u.userShippingAddress,u.userShippingAddress2,NULL whatsappNumber,o.shippingAddress,CASE WHEN o.orderType='PARTNER_PROCUREMENT' THEN o.pidOrder ELSE NULL END partnerId,NULL paymentStatus,0 partnerClear,j.payload partnerPayload FROM orders o LEFT JOIN users u ON u.pidUser=o.pidUser LEFT JOIN partner_service_jobs j ON j.orderReference=o.pidOrder AND j.pidUser=o.pidUser WHERE o.pidOrder=${id} AND o.mergedIntoOrderId IS NULL ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
        );
  const row = rows[0];
  if (!row) throw new ShopDeliveryError("The linked order was not found.", 404);
  if(row.partnerPayload){const payload=typeof row.partnerPayload==='string'?JSON.parse(row.partnerPayload):row.partnerPayload;const contact=payload.businessContact,address=payload.receivingAddress;if(!contact||!address)throw new ShopDeliveryError('Review the partner business receiving details before booking.');row.userFirstname=contact.name;row.userLastname='';row.userEmail=contact.email;row.whatsappNumber=contact.phone;row.shippingAddress=[address.line1,address.line2].filter(Boolean).join(', ');row.businessCity=address.city;row.businessRegion=address.region;}
  const [country] = await db.$queryRaw<
    Array<{ countryName: string }>
  >`SELECT countryName FROM country WHERE pidCountry=${row.destination || ""} OR countrySlug=${row.destination || ""} OR countryName=${row.destination || ""} LIMIT 1`;
  const nigeria =
    Boolean(String(row.destination || "").trim()) &&
    String(country?.countryName || row.destination || "")
      .trim()
      .toLowerCase() === "nigeria";
  const status = String(row.status || "")
    .trim()
    .toLowerCase();
  const completed =
    type === "SHIPPING_ONLY"
      ? ["product-delivered", "completed", "product delivered"].includes(status)
      : status === "completed";
  const ready =
    nigeria &&
    (type === "SHIPPING_ONLY"
      ? status === "paid"
      : status === "ready-for-pickup") &&
    (!row.partnerId ||
      (row.paymentStatus === "PAID" && Boolean(Number(row.partnerClear))));
  return {
    type: type as LinkedDeliveryType,
    id: row.id,
    status: row.status,
    completed,
    ready,
    reason: !nigeria
      ? "Local Fez delivery is available for orders destined for Nigeria."
      : completed
        ? "This order is already completed."
        : type === "SHIPPING_ONLY" && status !== "paid"
          ? "The shipping request must be marked Paid before local delivery can be booked."
          : type === "PROCUREMENT" && status !== "ready-for-pickup"
            ? "The procurement order must be Ready for pickup before local delivery can be booked."
            : !ready
              ? "Complete the partner order payment or adjustment review before booking delivery."
              : "",
    label: row.label || row.id,
    description: row.description || row.label || "",
    recipient: {
      name: [row.userFirstname, row.userLastname].filter(Boolean).join(" "),
      phone: row.whatsappNumber || row.userPhone || "",
      email: row.userEmail || "",
      address:
        row.shippingAddress ||
        row.userShippingAddress2 ||
        row.userShippingAddress ||
        "",
      city: row.businessCity || "",
      state: row.businessRegion || "",
    },
    hash: createHash("sha256")
      .update(
        JSON.stringify({ type, row }, (_, v) =>
          typeof v === "bigint" ? v.toString() : v,
        ),
      )
      .digest("hex"),
  };
}
