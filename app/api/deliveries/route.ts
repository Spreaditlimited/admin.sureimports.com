import {
  linkedDeliveryOrder,
  deliverySourceService,
} from "@/lib/fez/linked-orders";
import { shopDeliveryStore } from "@/lib/fez/shop-store";
import { ShopDeliveryError } from "@/lib/fez/shop-policy";
import { lockDeliveryAdmin } from "@/lib/fez/quote-guard";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { withAdminActivity, describeActivity } from "@/lib/activity/route";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  const general = await requireAdminServiceAccess("deliveries", "view"),
    store = await requireAdminServiceAccess("store_mgt", "view"),
    shipping = await requireAdminServiceAccess("shipping_only", "view"),
    procurement = await requireAdminServiceAccess("procurement", "view");
  if (!general.ok && !store.ok) return general.response;
  if (process.env.FEZ_DELIVERIES_ENABLED !== "1")
    return Response.json(
      { message: "Delivery booking is not enabled." },
      { status: 404, headers },
    );
  try {
    const rows = await prisma.$queryRaw<
      {
        orderId: string;
        relatedReference: string | null;
        kind: string;
        createdAt: Date;
      }[]
    >(
      Prisma.sql`SELECT reference orderId,relatedReference,'GENERAL' kind,createdAt,sourceType,sourceId FROM fez_deliveries WHERE ${general.ok ? 1 : 0}=1 AND (sourceType IS NULL OR (sourceType='SHIPPING_ONLY' AND ${shipping.ok ? 1 : 0}=1) OR (sourceType='PROCUREMENT' AND ${procurement.ok ? 1 : 0}=1)) UNION ALL SELECT orderId,NULL relatedReference,'STORE' kind,MAX(createdAt) createdAt,'STORE' sourceType,orderId sourceId FROM shop_fez_jobs WHERE ${store.ok ? 1 : 0}=1 AND orderId NOT LIKE 'DELIVERY-%' GROUP BY orderId ORDER BY createdAt DESC LIMIT 50`,
    );
    const jobs = rows.length
      ? await prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT j.orderId,(SELECT MIN(e.createdAt) FROM shop_fez_events e WHERE e.jobId=j.id AND e.kind='BOOKED') bookedAt,j.status,j.quoteExpiresAt,j.trackingId,j.providerStatus,j.quoteTotalMinor,JSON_UNQUOTE(JSON_EXTRACT(j.input,'$.recipient.name')) recipientName,JSON_UNQUOTE(JSON_EXTRACT(j.input,'$.recipient.city')) recipientCity,JSON_UNQUOTE(JSON_EXTRACT(j.input,'$.recipient.state')) recipientState,JSON_UNQUOTE(JSON_EXTRACT(j.input,'$.description')) description FROM shop_fez_jobs j WHERE j.orderId IN (${Prisma.join(rows.map((r) => r.orderId))}) AND NOT EXISTS (SELECT 1 FROM shop_fez_jobs newer WHERE newer.orderId=j.orderId AND (newer.createdAt>j.createdAt OR (newer.createdAt=j.createdAt AND newer.id>j.id)))`,
        )
      : [];
    const latest = new Map(jobs.map((j) => [j.orderId, j]));
    const edit = await requireAdminServiceAccess("deliveries", "edit");
    return Response.json(
      {
        deliveries: rows.map((r) => {
          const job = latest.get(r.orderId);
          const text = (value: unknown) =>
            typeof value === "string" && value !== "null" && value.trim()
              ? value.trim()
              : null;
          return {
            ...r,
            ...job,
            recipientName: text(job?.recipientName),
            destination:
              [text(job?.recipientCity), text(job?.recipientState)]
                .filter(Boolean)
                .join(", ") || null,
            description: text(job?.description),
            quoteTotalMinor:
              job?.quoteTotalMinor == null ? null : Number(job.quoteTotalMinor),
          };
        }),
        canCreate: edit.ok,
      },
      { headers },
    );
  } catch {
    return Response.json(
      { message: "Could not load deliveries. Please retry." },
      { status: 503, headers },
    );
  }
}
async function activityPOST(request: Request) {
  const access = await requireAdminServiceAccess("deliveries", "edit");
  if (!access.ok) return access.response;
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json(
      { message: "Use the delivery workspace." },
      { status: 403, headers },
    );
  if (process.env.FEZ_DELIVERIES_ENABLED !== "1")
    return Response.json(
      { message: "Delivery booking is not enabled." },
      { status: 404, headers },
    );
  try {
    const reader = request.body?.getReader();
    let text = "",
      size = 0;
    if (reader)
      try {
        while (true) {
          const p = await reader.read();
          if (p.done) break;
          size += p.value.length;
          if (size > 2000) {
            await reader.cancel();
            return Response.json(
              { message: "Shorten the reference." },
              { status: 413, headers },
            );
          }
          text += new TextDecoder().decode(p.value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }
    const input = JSON.parse(text || "{}"),
      relatedReference = String(input.relatedReference || "").trim();
    if (relatedReference.length > 191 || /[\x00-\x1f]/.test(relatedReference))
      return Response.json(
        { message: "Enter a valid related reference." },
        { status: 400, headers },
      );
    const sourceType = String(input.sourceType || "DIRECT"),
      sourceId = String(input.sourceId || "").trim();
    if (sourceType !== "DIRECT") {
      const sourceAccess = await requireAdminServiceAccess(
        deliverySourceService(sourceType),
        "edit",
      );
      if (!sourceAccess.ok) return sourceAccess.response;
      if (!sourceId || sourceId.length > 191)
        throw new ShopDeliveryError("Select an existing order.");
      if (sourceType === "STORE") {
        const data = await shopDeliveryStore(prisma).read(sourceId);
        describeActivity({
          orderId: data.orderId,
          sourceType,
          action: "Opened existing shop order delivery",
        });
        return Response.json(
          { reference: data.orderId, kind: "STORE" },
          { headers },
        );
      }
      const linked = await prisma.$transaction(async (tx) => {
        const source = await linkedDeliveryOrder(
          tx,
          sourceType,
          sourceId,
          true,
        );
        if (!source.ready) throw new ShopDeliveryError(source.reason, 409);
        const id = randomUUID(),
          ref = "DELIVERY-" + id;
        await tx.$executeRaw`INSERT INTO fez_deliveries(id,reference,relatedReference,createdBy,sourceType,sourceId) VALUES(${id},${ref},${String(source.label).slice(0, 191)},${access.admin.pidUser},${sourceType},${sourceId}) ON DUPLICATE KEY UPDATE reference=reference`;
        const [saved] = await tx.$queryRaw<
          Array<{ reference: string }>
        >`SELECT reference FROM fez_deliveries WHERE sourceType=${sourceType} AND sourceId=${sourceId}`;
        return saved.reference;
      });
      describeActivity({
        reference: linked,
        sourceType,
        orderId: sourceId,
        action:
          "Prepared delivery for a verified existing order; no carrier booking or charge",
      });
      return Response.json({ reference: linked, kind: "GENERAL" }, { headers });
    }
    const { reference, resumed } = await prisma.$transaction(async (tx) => {
      await lockDeliveryAdmin(tx, access.admin.pidUser);
      const [existing] = await tx.$queryRaw<Array<{ reference: string }>>`
        SELECT d.reference FROM fez_deliveries d
        WHERE d.createdBy=${access.admin.pidUser} AND d.sourceType IS NULL AND d.sourceId IS NULL
          AND NOT EXISTS(SELECT 1 FROM shop_fez_jobs j WHERE j.orderId=d.reference)
        ORDER BY d.createdAt DESC LIMIT 1 FOR UPDATE`;
      if (existing) {
        await tx.$executeRaw`UPDATE fez_deliveries SET relatedReference=${relatedReference || null} WHERE reference=${existing.reference}`;
        return { reference: existing.reference, resumed: true };
      }
      const id = randomUUID(),
        reference = "DELIVERY-" + id;
      await tx.$executeRaw`INSERT INTO fez_deliveries(id,reference,relatedReference,createdBy) VALUES(${id},${reference},${relatedReference || null},${access.admin.pidUser})`;
      return { reference, resumed: false };
    });
    describeActivity({
      reference,
      relatedReference: relatedReference || null,
      action: resumed
        ? "Resumed the existing empty delivery draft; no carrier booking or charge"
        : "Created a standalone delivery draft; no carrier booking or charge",
    });
    return Response.json({ reference, resumed }, { headers });
  } catch (e) {
    return Response.json(
      {
        message:
          e instanceof ShopDeliveryError
            ? e.message
            : "Could not create the delivery draft. Please retry.",
      },
      { status: e instanceof ShopDeliveryError ? e.status : 400, headers },
    );
  }
}
export const POST = withAdminActivity("/api/deliveries", activityPOST);
