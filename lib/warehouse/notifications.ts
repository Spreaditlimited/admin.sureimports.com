import { warehouseStaffRecipients } from './recipients';
import type { WarehouseKind } from './policy';
import type { PrismaClient } from '@prisma/client';
import transporter from '@/lib/email/config/nodemailerConfig';
import mailTemplate, {
  escapeEmailText as esc,
} from '@/lib/email/temp/mailTemplate2';
export async function dispatchWarehouseEmails(
  db: PrismaClient,
  send = transporter.sendMail.bind(transporter),
) {
  if (
    process.env.NODE_ENV !== 'production' &&
    process.env.WAREHOUSE_EMAILS_ENABLED !== 'true'
  )
    return { disabled: true, sent: 0 };
  const jobs = await db.$queryRaw<
    Array<{
      id: string;
      workspaceId: string;
      recipientId: string;
      recipientKind: string;
      summary: string;
      originId: string;
      originKind: string;
      pidUser: string;
    }>
  >`SELECT n.id,n.workspaceId,n.recipientId,n.recipientKind,e.summary,w.originId,w.originKind,w.pidUser FROM warehouse_notifications n JOIN warehouse_events e ON e.id=n.eventId JOIN warehouse_workspaces w ON w.id=n.workspaceId WHERE n.status='PENDING' AND n.availableAt<=NOW(3) ORDER BY n.createdAt LIMIT 40`;
  let sent = 0;
  for (const job of jobs) {
    const claim =
      await db.$executeRaw`UPDATE warehouse_notifications SET status='SENDING',attempts=attempts+1,claimedAt=NOW(3) WHERE id=${job.id} AND status='PENDING'`;
    if (!claim) continue;
    try {
      if (
        job.recipientKind === 'ADMIN' &&
        !(
          await warehouseStaffRecipients(db, job.originKind as WarehouseKind)
        ).includes(job.recipientId)
      ) {
        await db.$executeRaw`UPDATE warehouse_notifications SET status='CANCELLED',claimedAt=NULL WHERE id=${job.id}`;
        continue;
      }
      const recipients =
        job.recipientKind === 'CUSTOMER'
          ? await db.$queryRaw<
              Array<{ email: string; name: string }>
            >`SELECT userEmail email,userFirstname name FROM users WHERE pidUser=${job.recipientId} AND pidUser=${job.pidUser}`
          : await db.$queryRaw<
              Array<{ email: string; name: string }>
            >`SELECT a.userEmail email,a.userFirstname name FROM admin a WHERE a.pidUser=${job.recipientId} AND a.userStatus IN ('L1','superadmin','L2','L3','admin')`;
      const recipient = recipients[0];
      if (!recipient?.email) {
        await db.$executeRaw`UPDATE warehouse_notifications SET status='CANCELLED',claimedAt=NULL WHERE id=${job.id}`;
        continue;
      }
      const link =
        job.recipientKind === 'CUSTOMER'
          ? `https://www.sureimports.com/dashboard/warehouse/${encodeURIComponent(job.workspaceId)}`
          : `https://admin.sureimports.com/dashboard/warehouse?record=${encodeURIComponent(job.workspaceId)}`;
      const subject = `Warehouse update · ${job.originId}`;
      const result = await send({
        from: `"Sure Imports" <${process.env.SMTP_EMAIL}>`,
        to: recipient.email,
        subject,
        text: `Hello ${recipient.name || 'there'},\n\n${job.summary}\n\nOrder: ${job.originId}\nView and respond: ${link}\n\nYour warehouse updates and responses are recorded in your Sure Imports account.`,
        html: mailTemplate({
          zTitle: subject,
          zBodyTitle: 'Your China warehouse update',
          zBody1: `<p>Hello ${esc(recipient.name || 'there')},</p><p>${esc(job.summary)}</p>`,
          zBody2: `<p>Reference: <strong>${esc(job.originId)}</strong></p><p>Open your record to see the received goods, inspection photos, shipping plans and any action needed. Updates and responses are kept in your account.</p>`,
          zButtonTitle: 'View warehouse update',
          zButtonLink: link,
          zFooter: 'An operational update for your Sure Imports order.',
        }),
        messageId: `<warehouse-${job.id}@sureimports.com>`,
      });
      if (!result.accepted?.length)
        throw Object.assign(new Error('Recipient rejected'), {
          code: 'EENVELOPE',
        });
      const provider = String(result.messageId || '').slice(0, 255);
      await db.$executeRaw`UPDATE warehouse_notifications SET status='ACCEPTED',providerId=${provider},sentAt=NOW(3),claimedAt=NULL WHERE id=${job.id}`;
      sent++;
    } catch (error) {
      const code = String(
        (error as { code?: string }).code || 'DELIVERY_UNCERTAIN',
      ).slice(0, 80);
      const retry = ['ECONNECTION', 'EDNS', 'EAUTH', 'EENVELOPE'].includes(
        code,
      );
      await db.$executeRaw`UPDATE warehouse_notifications SET status=IF(${retry} AND attempts<5,'PENDING','REVIEW_REQUIRED'),errorCode=${code},availableAt=DATE_ADD(NOW(3),INTERVAL 15 MINUTE),claimedAt=NULL WHERE id=${job.id}`;
    }
  }
  await db.$executeRaw`UPDATE warehouse_notifications SET status='REVIEW_REQUIRED',errorCode='WORKER_INTERRUPTED',claimedAt=NULL WHERE status='SENDING' AND claimedAt<DATE_SUB(NOW(3),INTERVAL 15 MINUTE)`;
  return { sent, checked: jobs.length };
}
