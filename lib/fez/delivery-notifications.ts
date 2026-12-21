import type { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import {
  deliveryEmail,
  type DeliveryNoticeStatus,
} from "./delivery-email-template";
import { validDeliveryEmail } from "./tracking-link";
import type { DeliveryDb, ShopFezJob } from "./shop-store";
export type DeliveryMail = ReturnType<typeof deliveryEmail>;
export async function queueDeliveryNotice(
  tx: DeliveryDb,
  j: ShopFezJob,
  eventKey: string,
  kind: "BOOKED" | "STATUS" | "CURRENT",
  carrierStatus: DeliveryNoticeStatus,
) {
  if (!j.trackingId) throw Error("Tracking reference required");
  const p = typeof j.input === "string" ? JSON.parse(j.input) : j.input;
  const candidate = j.notificationEmail || p.recipient.email || "";
  const email = validDeliveryEmail(candidate) ? candidate : null;
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO shop_fez_notifications(id,jobId,eventKey,kind,carrierStatus,recipientEmail,recipientName,trackingId,status) VALUES(${id},${j.id},${eventKey},${kind},${carrierStatus},${email},${p.recipient.name},${j.trackingId},${email ? "PENDING" : "NEEDS_EMAIL"}) ON DUPLICATE KEY UPDATE id=id`;
  return id;
}
async function defaultSend(mail: DeliveryMail) {
  const { default: transporter } = await import(
    "../email/config/nodemailerConfig"
  );
  const info = await transporter.sendMail({
    from: `"Sure Imports" <${process.env.SMTP_EMAIL}>`,
    ...mail,
  });
  if (
    !info.accepted?.some(
      (v: unknown) =>
        typeof v === "string" && v.toLowerCase() === mail.to.toLowerCase(),
    )
  ) {
    const error = new Error(
      "Delivery notification recipient rejected",
    ) as Error & { code: string };
    error.code = "EENVELOPE";
    throw error;
  }
}
function safeFailure(error: unknown) {
  const e = error as { code?: string; command?: string; responseCode?: number };
  // Only retry failures that establish that SMTP did not accept the message.
  if (e?.code === "EENVELOPE" || e?.code === "EMESSAGE") return "FAILED";
  if (
    e?.code === "EAUTH" ||
    e?.code === "ECONNECTION" ||
    e?.code === "EDNS" ||
    e?.code === "ECONNREFUSED" ||
    (["ETIMEDOUT", "ESOCKET"].includes(e?.code || "") &&
      ["CONN", "AUTH"].includes(e?.command || ""))
  )
    return "RETRY";
  if (e?.command === "DATA" && e.responseCode && e.responseCode >= 400)
    return e.responseCode >= 500 ? "FAILED" : "RETRY";
  return "REVIEW";
}
export async function deliverDeliveryNotifications(
  db: PrismaClient,
  options: {
    source?: NodeJS.ProcessEnv;
    send?: (mail: DeliveryMail) => Promise<unknown>;
    jobId?: string;
  } = {},
) {
  const source = options.source || process.env;
  if (source.FEZ_DELIVERY_EMAILS_ENABLED !== "1")
    return { disabled: true, checked: 0, sent: 0, failed: 0 };
  if (!options.send && (!source.SMTP_EMAIL || !source.SMTP_PASSWORD))
    return { disabled: true, checked: 0, sent: 0, failed: 0 };
  // A crashed/expired send may already have reached SMTP. Never blindly resend it.
  await db.$executeRaw`UPDATE shop_fez_notifications SET status='REVIEW',lastError='EMAIL_OUTCOME_UNCONFIRMED',leaseToken=NULL,leaseUntil=NULL,updatedAt=NOW(3) WHERE status='SENDING' AND leaseUntil<NOW(3)`;
  const rows = options.jobId
    ? await db.$queryRaw<
        Array<{ id: string; jobId: string }>
      >`SELECT n.id,n.jobId FROM shop_fez_notifications n WHERE n.jobId=${options.jobId} AND n.status='PENDING' AND n.availableAt<=NOW(3) AND NOT EXISTS(SELECT 1 FROM shop_fez_notifications older WHERE older.jobId=n.jobId AND older.status IN ('PENDING','SENDING') AND older.noticeOrder<n.noticeOrder) ORDER BY n.noticeOrder LIMIT 2`
    : await db.$queryRaw<
        Array<{ id: string; jobId: string }>
      >`SELECT n.id,n.jobId FROM shop_fez_notifications n WHERE n.status='PENDING' AND n.availableAt<=NOW(3) AND NOT EXISTS(SELECT 1 FROM shop_fez_notifications older WHERE older.jobId=n.jobId AND older.status IN ('PENDING','SENDING') AND older.noticeOrder<n.noticeOrder) ORDER BY n.availableAt,n.noticeOrder LIMIT 2`;
  const results = await Promise.all(
    rows.map(async (row) => {
      const token = randomUUID();
      const notice = await db.$transaction(async (tx) => {
        // Same lock order as edits to the tracking email: job first, then notice.
        await tx.$queryRaw`SELECT id FROM shop_fez_jobs WHERE id=${row.jobId} FOR UPDATE`;
        const claimed =
          await tx.$executeRaw`UPDATE shop_fez_notifications SET status='SENDING',attempts=attempts+1,leaseToken=${token},leaseUntil=DATE_ADD(NOW(3),INTERVAL 2 MINUTE),updatedAt=NOW(3) WHERE id=${row.id} AND status='PENDING' AND availableAt<=NOW(3)`;
        if (claimed !== 1) return null;
        const [n] = await tx.$queryRaw<
          Array<{
            id: string;
            jobId: string;
            recipientEmail: string;
            recipientName: string;
            trackingId: string;
            kind: string;
            carrierStatus: DeliveryNoticeStatus;
            attempts: number;
          }>
        >`SELECT id,jobId,recipientEmail,recipientName,trackingId,kind,carrierStatus,attempts FROM shop_fez_notifications WHERE id=${row.id}`;
        return n;
      });
      if (!notice) return "busy";
      try {
        if (!notice.recipientEmail)
          throw Object.assign(new Error("Recipient required"), {
            code: "EENVELOPE",
          });
        await (options.send || defaultSend)(
          deliveryEmail({
            id: notice.id,
            to: notice.recipientEmail,
            name: notice.recipientName,
            trackingId: notice.trackingId,
            kind: notice.kind,
            carrierStatus: notice.carrierStatus,
          }),
        );
        const saved =
          await db.$executeRaw`UPDATE shop_fez_notifications SET status='SENT',sentAt=NOW(3),lastError=NULL,leaseToken=NULL,leaseUntil=NULL,updatedAt=NOW(3) WHERE id=${notice.id} AND status='SENDING' AND leaseToken=${token}`;
        if (saved !== 1) throw Error("Email acceptance could not be recorded");
        return "sent";
      } catch (error) {
        const outcome = safeFailure(error),
          retry = outcome === "RETRY" && notice.attempts < 5;
        const state = retry
          ? "PENDING"
          : outcome === "REVIEW"
            ? "REVIEW"
            : "FAILED";
        await db.$executeRaw`UPDATE shop_fez_notifications SET status=${state},lastError=${outcome === "REVIEW" ? "EMAIL_OUTCOME_UNCONFIRMED" : outcome === "FAILED" ? "EMAIL_RECIPIENT_OR_MESSAGE_REJECTED" : "EMAIL_SEND_UNAVAILABLE"},leaseToken=NULL,leaseUntil=NULL,availableAt=DATE_ADD(NOW(3),INTERVAL ${Math.min(120, 5 * 2 ** (notice.attempts - 1))} MINUTE),updatedAt=NOW(3) WHERE id=${notice.id} AND leaseToken=${token}`;
        return "failed";
      }
    }),
  );
  return {
    checked: rows.length,
    sent: results.filter((r) => r === "sent").length,
    failed: results.filter((r) => r === "failed").length,
  };
}
