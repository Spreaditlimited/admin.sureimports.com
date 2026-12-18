import type { PrismaClient } from '@prisma/client';
export type WarrantyNotice = {
  to: string;
  subject: string;
  url: string;
  messageId: string;
};
export async function deliverWarrantyNotifications(
  db: PrismaClient,
  send: (notice: WarrantyNotice) => Promise<unknown>,
  teamEmail: string,
) {
  const rows = await db.$queryRaw<
    Array<{ id: bigint; claimId: string; attempts: number }>
  >`SELECT id,claimId,attempts FROM warranty_notifications WHERE (status='PENDING' AND nextAttemptAt<=NOW(3)) OR (status='SENDING' AND leaseUntil<NOW(3)) ORDER BY id LIMIT 3`;
  const results = await Promise.all(
    rows.map(async (row) => {
      const claimed =
        await db.$executeRaw`UPDATE warranty_notifications SET status='SENDING',attempts=attempts+1,leaseUntil=DATE_ADD(NOW(3),INTERVAL 2 MINUTE) WHERE id=${row.id} AND attempts=${row.attempts} AND ((status='PENDING' AND nextAttemptAt<=NOW(3)) OR (status='SENDING' AND leaseUntil<NOW(3)))`;
      if (claimed !== 1) return 'busy';
      try {
        const [notice] = await db.$queryRaw<
          Array<{
            reference: string;
            actorKind: string;
            kind: string;
            userEmail: string | null;
          }>
        >`SELECT c.reference,e.actorKind,e.kind,u.userEmail FROM warranty_notifications n JOIN warranty_claims c ON c.id=n.claimId JOIN warranty_events e ON e.id=n.eventId LEFT JOIN users u ON u.pidUser=c.customerId WHERE n.id=${row.id}`;
        if (!notice) throw Error('Notification unavailable');
        const staff =
          notice.actorKind === 'CUSTOMER' || notice.kind === 'REMINDER';
        const to = staff ? teamEmail : notice.userEmail;
        if (!to) throw Error('Notification recipient unavailable');
        const url = staff
          ? `https://admin.sureimports.com/dashboard/store/warranty?claim=${row.claimId}`
          : `https://www.sureimports.com/dashboard/warranty?claim=${row.claimId}`;
        await send({
          to,
          subject: `Warranty claim ${notice.reference}: ${staff ? 'customer update' : 'case update'}`,
          url,
          messageId: `<warranty-${row.id}@sureimports.com>`,
        });
        await db.$executeRaw`UPDATE warranty_notifications SET status='SENT',sentAt=NOW(3),leaseUntil=NULL WHERE id=${row.id} AND attempts=${row.attempts + 1}`;
        return 'sent';
      } catch {
        const next = row.attempts + 1 >= 5 ? 'FAILED' : 'PENDING';
        const delay = Math.min(1440, 5 * 2 ** row.attempts);
        await db.$executeRaw`UPDATE warranty_notifications SET status=${next},leaseUntil=NULL,nextAttemptAt=DATE_ADD(NOW(3),INTERVAL ${delay} MINUTE) WHERE id=${row.id} AND attempts=${row.attempts + 1}`;
        return 'failed';
      }
    }),
  );
  return {
    processed: rows.length,
    sent: results.filter((x) => x === 'sent').length,
    failed: results.filter((x) => x === 'failed').length,
  };
}

export async function queueWarrantyReminders(db: PrismaClient) {
  const cases = await db.$queryRaw<
    Array<{ id: string }>
  >`SELECT id FROM warranty_claims WHERE stage NOT IN ('DRAFT','RESOLVED','DECLINED','CANCELLED') AND nextUpdateAt<NOW(3) AND (lastReminderAt IS NULL OR lastReminderAt<DATE(NOW(3))) ORDER BY nextUpdateAt LIMIT 5`;
  let queued = 0;
  for (const row of cases)
    await db.$transaction(async (tx) => {
      const updated =
        await tx.$executeRaw`UPDATE warranty_claims SET lastReminderAt=NOW(3) WHERE id=${row.id} AND stage NOT IN ('DRAFT','RESOLVED','DECLINED','CANCELLED') AND nextUpdateAt<NOW(3) AND (lastReminderAt IS NULL OR lastReminderAt<DATE(NOW(3)))`;
      if (updated !== 1) return;
      await tx.$executeRaw`INSERT INTO warranty_events(claimId,actorId,actorKind,kind,stage,body,internal) SELECT id,'warranty-reminder','SYSTEM','REMINDER',stage,'The next customer update is overdue. Review the case and record a confirmed update.',TRUE FROM warranty_claims WHERE id=${row.id}`;
      await tx.$executeRaw`INSERT INTO warranty_notifications(claimId,eventId) SELECT ${row.id},LAST_INSERT_ID()`;
      queued++;
    });
  return { queued };
}
