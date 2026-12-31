import { prisma } from "@/lib/prisma";
import transporter from "@/lib/email/config/nodemailerConfig";
import mailTemplate, {
  escapeEmailText as esc,
} from "@/lib/email/temp/mailTemplate2";
import { BUYER_SERVICE, buyerText } from "./buyer-policy";
export async function dispatchBuyerEmails(pidOrder?: string) {
  if (
    process.env.NODE_ENV !== "production" &&
    process.env.PROCUREMENT_BUYER_EMAILS_ENABLED !== "true"
  )
    return { checked: 0, sent: 0, disabled: true };
  const jobs = pidOrder
    ? await prisma.$queryRaw<
        Array<{ id: string; pidOrder: string; buyerId: string }>
      >`SELECT id,pidOrder,buyerId FROM procurement_buyer_emails WHERE pidOrder=${pidOrder} AND status='PENDING' AND availableAt<=NOW(3) LIMIT 20`
    : await prisma.$queryRaw<
        Array<{ id: string; pidOrder: string; buyerId: string }>
      >`SELECT id,pidOrder,buyerId FROM procurement_buyer_emails WHERE status='PENDING' AND availableAt<=NOW(3) ORDER BY availableAt LIMIT 20`;
  let sent = 0;
  for (const job of jobs) {
    const claimed =
      await prisma.$executeRaw`UPDATE procurement_buyer_emails SET status='SENDING',attempts=attempts+1,claimedAt=NOW(3) WHERE id=${job.id} AND status='PENDING' AND availableAt<=NOW(3)`;
    if (!claimed) continue;
    try {
      const [order] = await prisma.$queryRaw<
        Array<{ orderNumber: number; state: string; status: string }>
      >`SELECT p.orderNumber,p.state,o.status FROM procurement_purchasing p JOIN orders o ON o.pidOrder=p.pidOrder WHERE p.pidOrder=${job.pidOrder}`;
      const buyer = await prisma.admin.findUnique({
        where: { pidUser: job.buyerId },
        select: {
          userFirstname: true,
          userEmail: true,
          userStatus: true,
          permissions: {
            where: { serviceKey: BUYER_SERVICE, canView: true, canEdit: true },
            select: { id: true },
          },
        },
      });
      if (
        !order ||
        !["OPEN", "ACTIVE"].includes(order.state) ||
        order.status !== "approved" ||
        !buyer?.permissions.length ||
        !["L2", "L3", "admin"].includes(buyer.userStatus || "")
      ) {
        await prisma.$executeRaw`UPDATE procurement_buyer_emails SET status='CANCELLED',claimedAt=NULL WHERE id=${job.id}`;
        continue;
      }
      const products = await prisma.products.findMany({
        where: { pidOrder: job.pidOrder },
        select: { productName: true, productQuantity: true },
        take: 3,
        orderBy: { id: "asc" },
      });
      const summary = products
        .map(
          (p) =>
            `${esc(buyerText(p.productName))} × ${esc(p.productQuantity || "1")}`,
        )
        .join("<br>");
      const subject = `Order #${order.orderNumber} is ready to claim`;
      const link = `https://admin.sureimports.com/dashboard/procurement?pidOrder=${encodeURIComponent(job.pidOrder)}`;
      const html = mailTemplate({
        zTitle: subject,
        zBodyTitle: subject,
        zBody1: `<p>Hi ${esc(buyer.userFirstname || "there")},</p><p>A reviewer has approved order <strong>#${order.orderNumber}</strong> for purchasing.</p>${summary ? `<p>${summary}</p>` : ""}<p>Open the order to check its products and claim it. Claims are first come, first served. Your dashboard shows your current active-order limit, which the Super Admin can change at any time.</p>`,
        zBody2:
          "<p>If another buyer claims it first, the page will let you know. Keep purchasing updates on the order so the Nigeria team can follow progress.</p>",
        zButtonTitle: "View approved order",
        zButtonLink: link,
        zFooter:
          "This is an operational notification for your Sure Imports Buyer access.",
      });
      const result = await transporter.sendMail({
        from: `"Sure Imports" <${process.env.SMTP_EMAIL}>`,
        to: buyer.userEmail,
        subject,
        html,
        messageId: `<purchasing-${job.id}@sureimports.com>`,
      });
      if (!result.accepted?.length)
        throw Object.assign(new Error("Recipient rejected"), {
          code: "EENVELOPE",
        });
      await prisma.$executeRaw`UPDATE procurement_buyer_emails SET status='SENT',sentAt=NOW(3),claimedAt=NULL WHERE id=${job.id}`;
      sent++;
    } catch (error) {
      const code = (error as { code?: string }).code;
      // Ambiguous SMTP acceptance must be reviewed rather than sending a possible duplicate.
      if (["ECONNECTION", "EDNS", "EAUTH", "EENVELOPE"].includes(code || ""))
        await prisma.$executeRaw`UPDATE procurement_buyer_emails SET status=IF(attempts<5,'PENDING','FAILED'),availableAt=DATE_ADD(NOW(3),INTERVAL 15 MINUTE),claimedAt=NULL WHERE id=${job.id}`;
      else
        await prisma.$executeRaw`UPDATE procurement_buyer_emails SET status='REVIEW_REQUIRED',claimedAt=NULL WHERE id=${job.id}`;
      console.error(
        "Buyer notification needs attention",
        job.id,
        code || "DELIVERY_UNCERTAIN",
      );
    }
  }
  await prisma.$executeRaw`UPDATE procurement_buyer_emails SET status='REVIEW_REQUIRED',claimedAt=NULL WHERE status='SENDING' AND claimedAt<DATE_SUB(NOW(3),INTERVAL 15 MINUTE)`;
  return { checked: jobs.length, sent };
}
