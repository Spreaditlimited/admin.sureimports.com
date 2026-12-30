import { prisma } from "@/lib/prisma";
import transporter from "@/lib/email/config/nodemailerConfig";
import mailTemplate, {
  escapeEmailText as esc,
} from "@/lib/email/temp/mailTemplate2";
import { queueOperationsNotice } from "./operations-notifications";
const labels: Record<string, string> = {
  COSTS_SUBMITTED: "Buyer costing ready for review",
  COSTS_APPROVED: "Approved buyer budget needs funding",
  COSTS_RETURNED: "Purchasing costs need an update",
  FUNDING_RECORDED: "Buyer funding record updated",
  SUPPLIER_DISPATCHED: "Supplier shipment ready for warehouse tracking",
  WAREHOUSE_ISSUE: "A warehouse receipt needs attention",
  WAREHOUSE_VERIFIED: "All ordered goods verified at the China warehouse",
  FUNDING_24: "Buyer funding target: 24 hours",
  FUNDING_48: "Buyer funding overdue: 48 hours",
};
export async function queueFundingReminders(now = new Date()) {
  const rows = await prisma.$queryRaw<
    Array<{
      pidOrder: string;
      buyerId: string;
      claimedAt: Date;
      budgetState: string | null;
      fundingState: string | null;
    }>
  >`SELECT p.pidOrder,p.buyerId,p.claimedAt,o.budgetState,o.fundingState FROM procurement_purchasing p LEFT JOIN procurement_operations o ON o.pidOrder=p.pidOrder WHERE p.state='ACTIVE' AND p.buyerId IS NOT NULL AND p.claimedAt IS NOT NULL AND p.claimedAt<=DATE_SUB(${now},INTERVAL 24 HOUR) AND COALESCE(o.fundingState,'AWAITING_BUDGET')<>'FUNDED' LIMIT 200`;
  for (const row of rows) {
    const hours = (now.getTime() - new Date(row.claimedAt).getTime()) / 3600000;
    const targets =
      row.budgetState === "SUBMITTED"
        ? ["procurement", "super"]
        : row.budgetState === "APPROVED"
          ? ["procurement_funding", "super"]
          : ["buyer"];
    await prisma.$transaction(async (tx) => {
      await queueOperationsNotice(
        tx,
        row.pidOrder,
        "FUNDING_24",
        `${row.buyerId}:${new Date(row.claimedAt).toISOString()}:${row.budgetState}`,
        targets,
        row.buyerId,
      );
      if (hours >= 48)
        await queueOperationsNotice(
          tx,
          row.pidOrder,
          "FUNDING_48",
          `${row.buyerId}:${new Date(row.claimedAt).toISOString()}:${row.budgetState}`,
          ["procurement", "super", ...targets],
          row.buyerId,
        );
    });
  }
  return rows.length;
}
export async function dispatchOperationsEmails(pidOrder?: string) {
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.PROCUREMENT_BUYER_EMAILS_ENABLED !== "true"
  )
    return { checked: 0, sent: 0, disabled: true };
  const jobs = pidOrder
    ? await prisma.$queryRaw<
        Array<{
          id: string;
          pidOrder: string;
          recipientId: string;
          kind: string;
        }>
      >`SELECT id,pidOrder,recipientId,kind FROM procurement_operations_emails WHERE pidOrder=${pidOrder} AND status='PENDING' AND availableAt<=NOW(3) ORDER BY availableAt LIMIT 20`
    : await prisma.$queryRaw<
        Array<{
          id: string;
          pidOrder: string;
          recipientId: string;
          kind: string;
        }>
      >`SELECT id,pidOrder,recipientId,kind FROM procurement_operations_emails WHERE status='PENDING' AND availableAt<=NOW(3) ORDER BY availableAt LIMIT 20`;
  let sent = 0;
  for (const job of jobs) {
    const claim =
      await prisma.$executeRaw`UPDATE procurement_operations_emails SET status='SENDING',attempts=attempts+1,claimedAt=NOW(3) WHERE id=${job.id} AND status='PENDING' AND availableAt<=NOW(3)`;
    if (!claim) continue;
    try {
      const [order] = await prisma.$queryRaw<
        Array<{
          orderNumber: number;
          buyerId: string | null;
          state: string;
          fundingState: string | null;
          budgetState: string | null;
          warehouseState: string | null;
        }>
      >`SELECT p.orderNumber,p.buyerId,p.state,o.fundingState,o.budgetState,o.warehouseState FROM procurement_purchasing p LEFT JOIN procurement_operations o ON o.pidOrder=p.pidOrder WHERE p.pidOrder=${job.pidOrder}`;
      const recipient = await prisma.admin.findUnique({
        where: { pidUser: job.recipientId },
        select: {
          userFirstname: true,
          userEmail: true,
          userStatus: true,
          permissions: {
            where: {
              canView: true,
              serviceKey: {
                in: [
                  "procurement",
                  "procurement_warehouse",
                  "procurement_funding",
                  "procurement_buying",
                ],
              },
            },
            select: { serviceKey: true },
          },
        },
      });
      const superadmin =
          !!recipient &&
          ["L1", "superadmin"].includes(recipient.userStatus || ""),
        buyer = recipient?.permissions.some(
          (p) => p.serviceKey === "procurement_buying",
        );
      if (
        !order ||
        !recipient ||
        (!superadmin && !recipient.permissions.length) ||
        (buyer && order.buyerId !== job.recipientId) ||
        (job.kind.startsWith("FUNDING_") &&
          (order.state !== "ACTIVE" || order.fundingState === "FUNDED")) ||
        (job.kind === "COSTS_SUBMITTED" && order.budgetState !== "SUBMITTED") ||
        (job.kind === "COSTS_APPROVED" && order.budgetState !== "APPROVED") ||
        (job.kind === "COSTS_RETURNED" &&
          order.budgetState !== "CHANGES_REQUESTED") ||
        (job.kind === "WAREHOUSE_ISSUE" && order.warehouseState !== "ISSUES")
      ) {
        await prisma.$executeRaw`UPDATE procurement_operations_emails SET status='CANCELLED',claimedAt=NULL WHERE id=${job.id}`;
        continue;
      }
      const title = labels[job.kind] || "Procurement order update",
        subject = `Order #${order.orderNumber}: ${title}`;
      const link =
        buyer && job.kind === "WAREHOUSE_VERIFIED"
          ? "https://admin.sureimports.com/dashboard/procurement"
          : `https://admin.sureimports.com/dashboard/procurement?status=approved&pidOrder=${encodeURIComponent(job.pidOrder)}`;
      const html = mailTemplate({
        zTitle: subject,
        zBodyTitle: title,
        zBody1: `<p>Hi ${esc(recipient.userFirstname || "there")},</p><p>There is an operational update for <strong>order #${order.orderNumber}</strong>.</p><p>${esc(title)}.</p>`,
        zBody2:
          "<p>Open the current order record for confirmed costs, funding, supplier tracking and warehouse checks. Any funding entry records a transfer; it does not initiate one.</p>",
        zButtonTitle: "Open procurement",
        zButtonLink: link,
        zFooter:
          "Operational notification for your assigned Sure Imports admin service.",
      });
      const result = await transporter.sendMail({
        from: `"Sure Imports" <${process.env.SMTP_EMAIL}>`,
        to: recipient.userEmail,
        subject,
        html,
        messageId: `<procurement-operations-${job.id}@sureimports.com>`,
      });
      if (!result.accepted?.length)
        throw Object.assign(new Error("Recipient rejected"), {
          code: "EENVELOPE",
        });
      await prisma.$executeRaw`UPDATE procurement_operations_emails SET status='SENT',sentAt=NOW(3),claimedAt=NULL WHERE id=${job.id}`;
      sent++;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (["ECONNECTION", "EDNS", "EAUTH", "EENVELOPE"].includes(code || ""))
        await prisma.$executeRaw`UPDATE procurement_operations_emails SET status=IF(attempts<5,'PENDING','FAILED'),availableAt=DATE_ADD(NOW(3),INTERVAL 15 MINUTE),claimedAt=NULL WHERE id=${job.id}`;
      else
        await prisma.$executeRaw`UPDATE procurement_operations_emails SET status='REVIEW_REQUIRED',claimedAt=NULL WHERE id=${job.id}`;
      console.error(
        "Procurement operations email needs attention",
        job.id,
        code || "DELIVERY_UNCERTAIN",
      );
    }
  }
  await prisma.$executeRaw`UPDATE procurement_operations_emails SET status='REVIEW_REQUIRED',claimedAt=NULL WHERE status='SENDING' AND claimedAt<DATE_SUB(NOW(3),INTERVAL 15 MINUTE)`;
  return { checked: jobs.length, sent };
}
