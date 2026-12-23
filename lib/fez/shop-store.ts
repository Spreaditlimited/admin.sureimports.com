import { lockDeliveryAdmin, enforceQuoteCooldown } from "./quote-guard";
import { Prisma, type PrismaClient } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { assertPhoneImeis } from "../shop/devices";
import { customerTrackingUrl, validDeliveryEmail } from "./tracking-link";
import { queueDeliveryNotice } from "./delivery-notifications";
import { deliveryNoticeStatus } from "./delivery-email-template";
import { linkedDeliveryOrder } from "./linked-orders";
import {
  ShopDeliveryError,
  shopParcel,
  deliveryText,
  shopBookingEnabled,
  type ShopParcel,
} from "./shop-policy";
export type DeliveryDb = Pick<
  Prisma.TransactionClient,
  "$queryRaw" | "$executeRaw"
>;
export type DeliveryOrderItem = {
  pidStore: string;
  pidProduct: string;
  pidUser: string;
  ext1: string | null;
  status: string;
  product_name: string;
  quantity: string;
  total_price: string;
  updatedAt: Date;
};
export type ShopFezJob = {
  id: string;
  orderId: string;
  activeKey: string | null;
  requestKey: string;
  requestHash: string;
  orderHash: string;
  reference: string;
  status: string;
  input: ShopParcel | string;
  payload: any;
  accountKey: string | null;
  quoteTotalMinor: number | bigint | null;
  quoteExpiresAt: Date | null;
  authorizedTotalMinor: number | bigint | null;
  attemptedAt: Date | null;
  attempts: number;
  trackingId: string | null;
  providerStatus: string | null;
  notificationEmail: string | null;
  lastError: string | null;
  createdAt: Date;
};
export async function deliveryOrder(db: DeliveryDb, ref: string, lock = false) {
  if (/^DELIVERY-[a-f0-9-]{36}$/.test(ref)) {
    const [d] = await db.$queryRaw<
      {
        reference: string;
        relatedReference: string | null;
        createdAt: Date;
        sourceType: string | null;
        sourceId: string | null;
      }[]
    >(
      Prisma.sql`SELECT reference,relatedReference,createdAt,sourceType,sourceId FROM fez_deliveries WHERE reference=${ref} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
    );
    if (!d) throw new ShopDeliveryError("Delivery request not found.", 404);
    if (Boolean(d.sourceType) !== Boolean(d.sourceId))
      throw new ShopDeliveryError("The saved order link needs review.", 409);
    const source =
      d.sourceType && d.sourceId
        ? await linkedDeliveryOrder(db, d.sourceType, d.sourceId, lock)
        : null;
    return {
      orderId: d.reference,
      kind: "GENERAL" as const,
      relatedReference: d.relatedReference,
      items: [] as DeliveryOrderItem[],
      source,
      hash: createHash("sha256")
        .update(JSON.stringify({ d, sourceHash: source?.hash || null }))
        .digest("hex"),
    };
  }
  const first = await db.$queryRaw<DeliveryOrderItem[]>(
    Prisma.sql`SELECT * FROM store_sales WHERE pidStore=${ref} OR ext1=${ref} ORDER BY pidStore LIMIT 1`,
  );
  if (!first.length) throw new ShopDeliveryError("Store order not found.", 404);
  const orderId = first[0].ext1 || first[0].pidStore;
  const items = await db.$queryRaw<DeliveryOrderItem[]>(
    Prisma.sql`SELECT pidStore,pidProduct,pidUser,ext1,status,product_name,quantity,total_price,updatedAt FROM store_sales WHERE ${first[0].ext1 ? Prisma.sql`ext1=${orderId}` : Prisma.sql`pidStore=${orderId}`} ORDER BY pidStore ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
  );
  if (!items.length || new Set(items.map((i) => i.pidUser)).size !== 1)
    throw new ShopDeliveryError(
      "This order needs staff review before delivery.",
      409,
    );
  return {
    orderId,
    kind: "STORE" as const,
    source: null,
    relatedReference: null,
    items,
    hash: createHash("sha256")
      .update(
        JSON.stringify(
          items.map((i) => [
            i.pidStore,
            i.pidProduct,
            i.pidUser,
            i.status,
            i.quantity,
            i.total_price,
            i.updatedAt,
          ]),
        ),
      )
      .digest("hex"),
  };
}
export async function deliveryReady(
  db: DeliveryDb,
  orderId: string,
  expectedHash?: string,
) {
  const order = await deliveryOrder(db, orderId, true);
  if (order.source && !order.source.ready)
    throw new ShopDeliveryError(order.source.reason, 409);
  if (
    order.kind === "STORE" &&
    order.items.some((i) => i.status !== "DELIVERED")
  )
    throw new ShopDeliveryError(
      "All products must be marked Arrived before booking delivery.",
      409,
    );
  if (expectedHash && order.hash !== expectedHash)
    throw new ShopDeliveryError(
      "The order changed. Request a new quote before booking.",
      409,
    );
  if (order.kind === "STORE") await assertPhoneImeis(db, order.orderId);
  return order;
}
export async function deliveryEvent(
  db: DeliveryDb,
  jobId: string,
  actorId: string,
  kind: string,
  body: string,
) {
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO shop_fez_events(id,jobId,actorId,kind,body) VALUES(${id},${jobId},${actorId},${kind},${body})`;
  return id;
}
const decode = <T>(v: T | string): T =>
  typeof v === "string" ? JSON.parse(v) : v;
export function shopDeliveryStore(
  db: PrismaClient,
  source: NodeJS.ProcessEnv = process.env,
) {
  function enabled() {
    if (source.FEZ_DELIVERIES_ENABLED !== "1")
      throw new ShopDeliveryError("Shop delivery booking is not enabled.", 404);
  }
  return {
    async read(ref: string) {
      enabled();
      const order = await deliveryOrder(db, ref);
      const jobs = await db.$queryRaw<
        ShopFezJob[]
      >`SELECT * FROM shop_fez_jobs WHERE orderId=${order.orderId} ORDER BY createdAt DESC LIMIT 20`;
      const notices = jobs.length
        ? await db.$queryRaw<
            Array<{
              jobId: string;
              status: string;
              sentAt: Date | null;
              lastError: string | null;
            }>
          >(
            Prisma.sql`SELECT n.jobId,n.status,n.sentAt,n.lastError FROM shop_fez_notifications n WHERE n.status<>'SUPERSEDED' AND n.jobId IN (${Prisma.join(jobs.map((j) => j.id))}) AND NOT EXISTS (SELECT 1 FROM shop_fez_notifications newer WHERE newer.jobId=n.jobId AND newer.status<>'SUPERSEDED' AND newer.noticeOrder>n.noticeOrder)`,
          )
        : [];
      const latestNotice = new Map(notices.map((n) => [n.jobId, n]));
      const serialise = (j: ShopFezJob) => ({
        ...j,
        input: decode(j.input),
        payload: j.payload ? decode(j.payload) : null,
        quoteTotalMinor:
          j.quoteTotalMinor === null ? null : Number(j.quoteTotalMinor),
        authorizedTotalMinor:
          j.authorizedTotalMinor === null
            ? null
            : Number(j.authorizedTotalMinor),
        trackingUrl: j.trackingId ? customerTrackingUrl(j.trackingId) : null,
        notification: latestNotice.get(j.id) || null,
      });
      if (order.kind === "GENERAL")
        return {
          orderId: order.orderId,
          kind: order.kind,
          relatedReference: order.relatedReference,
          source: order.source
            ? {
                type: order.source.type,
                id: order.source.id,
                status: order.source.status,
                ready: order.source.ready,
                reason: order.source.reason,
              }
            : null,
          items: [],
          description: order.source?.description || "",
          recipient: order.source?.recipient || {
            name: "",
            phone: "",
            email: "",
            address: "",
            city: "",
            state: "",
          },
          valueNaira: "",
          bookingEnabled: shopBookingEnabled(source),
          jobs: jobs.map(serialise),
        };
      const customerId = order.items[0].pidUser;
      const users = await db.$queryRaw<
        any[]
      >`SELECT userFirstname,userLastname,userEmail,userPhone,userShippingAddress,userShippingAddress2 FROM users WHERE pidUser=${customerId} LIMIT 1`;
      const checkouts = await db.$queryRaw<
        any[]
      >`SELECT customerName,email,whatsappNumber,shippingAddress FROM shop_checkouts WHERE reference=${order.orderId} UNION ALL SELECT customerName,email,whatsappNumber,shippingAddress FROM invoice_shop_orders WHERE pidInvoice=${order.orderId} LIMIT 1`;
      const c = checkouts[0],
        u = users[0];
      const payments = await db.$queryRaw<
        any[]
      >`SELECT paymentExt1 FROM payments WHERE txRef=${order.orderId} ORDER BY createdAt DESC LIMIT 1`;
      return {
        orderId: order.orderId,
        kind: order.kind,
        relatedReference: null,
        items: order.items.map((i) => ({
          productName: i.product_name,
          quantity: i.quantity,
          status: i.status,
        })),
        recipient: {
          name:
            c?.customerName ||
            [u?.userFirstname, u?.userLastname].filter(Boolean).join(" "),
          email: c?.email || u?.userEmail || "",
          phone: c?.whatsappNumber || u?.userPhone || "",
          address:
            c?.shippingAddress ||
            payments[0]?.paymentExt1 ||
            u?.userShippingAddress2 ||
            u?.userShippingAddress ||
            "",
          city: "",
          state: "",
        },
        valueNaira: order.items
          .reduce((n, i) => n + Number(i.total_price || 0), 0)
          .toFixed(2),
        bookingEnabled: shopBookingEnabled(source),
        jobs: jobs.map(serialise),
      };
    },
    async change(
      ref: string,
      actorId: string,
      canBook: boolean,
      input: Record<string, unknown>,
    ) {
      enabled();
      const action = input.action;
      return db.$transaction(
        async (tx) => {
          if (action === "quote" || action === "requote")
            await lockDeliveryAdmin(tx, actorId);
          const order = await deliveryOrder(tx, ref, true);
          if (action === "quote") {
            if (order.source && !order.source.ready)
              throw new ShopDeliveryError(order.source.reason, 409);
            if (
              order.kind === "STORE" &&
              order.items.some((i) => i.status !== "DELIVERED")
            )
              throw new ShopDeliveryError(
                "Mark all products Arrived before arranging delivery.",
                409,
              );
            const parcel = shopParcel(input.parcel),
              requestKey = deliveryText(
                input.requestKey,
                "request reference",
                100,
              );
            const requestHash = createHash("sha256")
              .update(JSON.stringify(parcel))
              .digest("hex");
            const [same] = await tx.$queryRaw<
              ShopFezJob[]
            >`SELECT * FROM shop_fez_jobs WHERE orderId=${order.orderId} AND requestKey=${requestKey}`;
            if (same) {
              if (same.requestHash !== requestHash)
                throw new ShopDeliveryError(
                  "This request changed. Start a new quote.",
                  409,
                );
              return { id: same.id };
            }
            const [active] = await tx.$queryRaw<
              ShopFezJob[]
            >`SELECT * FROM shop_fez_jobs WHERE activeKey=${order.orderId}`;
            if (active) {
              if (active.requestHash === requestHash) return { id: active.id };
              throw new ShopDeliveryError(
                "A delivery request already exists. Review it before requesting another.",
                409,
              );
            }
            const [duplicate] = await tx.$queryRaw<Array<{ orderId: string }>>`
              SELECT orderId FROM shop_fez_jobs
              WHERE createdBy=${actorId} AND requestHash=${requestHash}
                AND activeKey IS NOT NULL
                AND createdAt>DATE_SUB(NOW(3),INTERVAL 1 DAY) LIMIT 1`;
            if (duplicate)
              throw new ShopDeliveryError(
                "This parcel already has a delivery request. Open " +
                  duplicate.orderId +
                  " from Recent deliveries instead of requesting another quote.",
                409,
              );
            await enforceQuoteCooldown(tx, actorId);
            const id = randomUUID(),
              reference = "SI-SHOP-" + id;
            await tx.$executeRaw`INSERT INTO shop_fez_jobs(id,orderId,activeKey,requestKey,requestHash,orderHash,reference,status,input,createdBy,notificationEmail) VALUES(${id},${order.orderId},${order.orderId},${requestKey},${requestHash},${order.hash},${reference},'QUOTE_QUEUED',${JSON.stringify(parcel)},${actorId},${parcel.recipient.email || null})`;
            await deliveryEvent(
              tx,
              id,
              actorId,
              "QUOTE_REQUESTED",
              "Requested a Fez delivery quote. No shipment created.",
            );
            return { id };
          }
          const id = deliveryText(input.jobId, "delivery request", 36);
          const [j] = await tx.$queryRaw<
            ShopFezJob[]
          >`SELECT * FROM shop_fez_jobs WHERE id=${id} AND orderId=${order.orderId} FOR UPDATE`;
          if (!j)
            throw new ShopDeliveryError("Delivery request not found.", 404);
          if (action === "requote") {
            if (j.attemptedAt || j.trackingId || j.status !== "QUOTED")
              throw new ShopDeliveryError(
                "Only an unbooked quote can be renewed. Check the existing delivery first.",
                409,
              );
            if (j.quoteExpiresAt && j.quoteExpiresAt > new Date())
              return { id: j.id };
            await deliveryReady(tx, order.orderId, j.orderHash);
            await enforceQuoteCooldown(tx, actorId);
            await tx.$executeRaw`UPDATE shop_fez_jobs SET status='QUOTE_QUEUED',quoteTotalMinor=NULL,quoteExpiresAt=NULL,authorizedTotalMinor=NULL,authorizedBy=NULL,authorizedAt=NULL,leaseUntil=NULL,lastError=NULL,attempts=0,availableAt=NOW(3),updatedAt=NOW(3) WHERE id=${j.id}`;
            await deliveryEvent(
              tx,
              j.id,
              actorId,
              "QUOTE_RENEWED",
              "Requested a fresh quote for the same parcel. No booking or debit authorised.",
            );
          } else if (action === "email") {
            if (j.status !== "BOOKED" || !j.trackingId)
              throw new ShopDeliveryError(
                "Tracking emails are available after booking.",
                409,
              );
            const email = deliveryText(
              input.email,
              "customer email address",
              254,
            );
            if (!validDeliveryEmail(email) || input.confirmedEmail !== true)
              throw new ShopDeliveryError(
                "Check and confirm the customer email address.",
              );
            const [sending] = await tx.$queryRaw<
              Array<{ id: string }>
            >`SELECT id FROM shop_fez_notifications WHERE jobId=${j.id} AND status='SENDING' LIMIT 1`;
            if (sending)
              throw new ShopDeliveryError(
                "An email is being sent. Refresh before changing the address.",
                409,
              );
            const carrierStatus = deliveryNoticeStatus(j.providerStatus || "");
            if (!carrierStatus)
              throw new ShopDeliveryError(
                "Check Fez status before emailing the tracking details.",
                409,
              );
            const [same] = await tx.$queryRaw<
              Array<{ id: string }>
            >`SELECT id FROM shop_fez_notifications WHERE jobId=${j.id} AND recipientEmail=${email} AND carrierStatus=${carrierStatus} AND status IN ('PENDING','SENT') LIMIT 1`;
            const [uncertain] = await tx.$queryRaw<
              Array<{ id: string }>
            >`SELECT id FROM shop_fez_notifications WHERE jobId=${j.id} AND recipientEmail=${email} AND carrierStatus=${carrierStatus} AND status='REVIEW' LIMIT 1`;
            if (uncertain && !same)
              throw new ShopDeliveryError(
                "The previous email may already have been sent. Check its outcome with the email provider before sending again.",
                409,
              );
            await tx.$executeRaw`UPDATE shop_fez_jobs SET notificationEmail=${email},updatedAt=NOW(3) WHERE id=${j.id}`;
            await tx.$executeRaw`UPDATE shop_fez_notifications SET status='SUPERSEDED',updatedAt=NOW(3) WHERE jobId=${j.id} AND status IN ('PENDING','NEEDS_EMAIL','FAILED','REVIEW') AND id<>${same?.id || ""}`;
            if (!same) {
              const eventId = await deliveryEvent(
                tx,
                j.id,
                actorId,
                "TRACKING_EMAIL_UPDATED",
                "Saved the customer tracking email and queued current tracking details. Carrier booking and parcel details were not changed.",
              );
              await queueDeliveryNotice(
                tx,
                { ...j, notificationEmail: email },
                "EMAIL:" + eventId,
                "CURRENT",
                carrierStatus,
              );
            }
          } else if (action === "book") {
            if (!canBook)
              throw new ShopDeliveryError(
                "Deliveries or Dashboard & Payments management access is required to approve the courier charge.",
                403,
              );
            if (!shopBookingEnabled(source))
              throw new ShopDeliveryError(
                "Live Fez booking is disabled. Quotes are available.",
                409,
              );
            if (
              j.status === "BOOK_QUEUED" ||
              j.status === "BOOKING" ||
              j.status === "BOOKED" ||
              j.status === "UNCERTAIN"
            )
              return { id: j.id };
            if (
              j.status !== "QUOTED" ||
              !j.quoteExpiresAt ||
              j.quoteExpiresAt < new Date()
            )
              throw new ShopDeliveryError(
                "Request a current Fez quote before booking.",
                409,
              );
            if (
              input.authoriseCharge !== true ||
              input.confirmedParcel !== true ||
              Number(input.authorizedTotalMinor) !== Number(j.quoteTotalMinor)
            )
              throw new ShopDeliveryError(
                "Confirm the full parcel, addresses and exact courier charge.",
                409,
              );
            await deliveryReady(tx, order.orderId, j.orderHash);
            await tx.$executeRaw`UPDATE shop_fez_jobs SET status='BOOK_QUEUED',authorizedTotalMinor=quoteTotalMinor,authorizedBy=${actorId},authorizedAt=NOW(3),availableAt=NOW(3),updatedAt=NOW(3) WHERE id=${j.id}`;
            await deliveryEvent(
              tx,
              id,
              actorId,
              "BOOKING_AUTHORISED",
              "Approved the quoted Fez charge; waiting for carrier confirmation.",
            );
          } else if (action === "cancel") {
            if (
              j.attemptedAt ||
              ["BOOK_QUEUED", "BOOKING", "UNCERTAIN", "BOOKED"].includes(
                j.status,
              )
            )
              throw new ShopDeliveryError(
                "This booking may already be with Fez. Check its status; do not create another.",
                409,
              );
            if (j.status === "QUOTING")
              throw new ShopDeliveryError(
                "The quote is being fetched. Refresh before cancelling.",
                409,
              );
            await tx.$executeRaw`UPDATE shop_fez_jobs SET status='CANCELLED',activeKey=NULL,updatedAt=NOW(3) WHERE id=${id}`;
            await deliveryEvent(
              tx,
              id,
              actorId,
              "QUOTE_CANCELLED",
              "Cancelled an unbooked request. No carrier cancellation requested.",
            );
          } else if (action === "refresh") {
            if (
              !["BOOKED", "UNCERTAIN", "QUOTE_QUEUED", "BOOK_QUEUED"].includes(
                j.status,
              )
            )
              throw new ShopDeliveryError(
                "No carrier update is available for this request.",
                409,
              );
            await tx.$executeRaw`UPDATE shop_fez_jobs SET availableAt=NOW(3),lastCheckedAt=NULL WHERE id=${id}`;
            await deliveryEvent(
              tx,
              id,
              actorId,
              "STATUS_REQUESTED",
              "Requested a carrier status check using the existing reference.",
            );
          } else
            throw new ShopDeliveryError("Choose a supported delivery action.");
          return { id: j.id };
        },
        { timeout: 15000 },
      );
    },
  };
}
