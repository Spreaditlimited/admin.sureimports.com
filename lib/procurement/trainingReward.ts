import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
type Db = Prisma.TransactionClient;
// One indexed lookup per editable estimate, independent of training page rendering.
export async function procurementTrainingReward(
  pidOrder: string,
  pidUser: string,
  db: Db = prisma,
) {
  const [row] = await db.$queryRaw<
    Array<{ pidOrder: string | null; status: string }>
  >`SELECT pidOrder,status FROM training_rewards WHERE pidUser=${pidUser}`;
  return {
    discounted:
      row?.pidOrder === pidOrder && ['RESERVED', 'USED'].includes(row.status),
    blocked: row?.status === 'RESERVED' && row.pidOrder !== pidOrder,
  };
}
export async function reservedTrainingOrder(pidUser: string, db: Db = prisma) {
  const [row] = await db.$queryRaw<
    Array<{ pidOrder: string }>
  >`SELECT pidOrder FROM training_rewards WHERE pidUser=${pidUser} AND status='RESERVED'`;
  return row?.pidOrder || null;
}
// Part of the successful money-recording transaction; a rollback restores reservation.
export async function consumeTrainingReward(tx: Db, pidOrder: string) {
  await tx.$executeRaw`UPDATE training_rewards SET status='USED',usedAt=COALESCE(usedAt,NOW(3)) WHERE pidOrder=${pidOrder} AND status='RESERVED'`;
  await tx.$executeRaw`UPDATE training_rewards r JOIN orders o ON o.pidUser=r.pidUser SET r.status='INELIGIBLE' WHERE o.pidOrder=${pidOrder} AND r.pidOrder IS NULL AND r.status IN ('AVAILABLE','PAUSED')`;
}
