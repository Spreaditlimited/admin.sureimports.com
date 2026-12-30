import { assertBuyerChangeAllowed } from "./operations-store";
import { OperationsError } from "./operations-policy";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
/** Caller locks the admin row first, matching the claim transaction's lock order. */
export async function releaseBuyerAssignments(
  tx: Prisma.TransactionClient,
  buyerId: string,
  actorId: string,
) {
  const orders = await tx.$queryRaw<
    Array<{ pidOrder: string }>
  >`SELECT pidOrder FROM procurement_purchasing WHERE buyerId=${buyerId} AND state='ACTIVE' ORDER BY pidOrder`;
  for (const order of orders) {
    await tx.$queryRaw`SELECT pidOrder FROM orders WHERE pidOrder=${order.pidOrder} FOR UPDATE`;
    try {
      await assertBuyerChangeAllowed(tx, order.pidOrder);
    } catch (e) {
      if (!(e instanceof OperationsError)) throw e;
      await tx.$executeRaw`INSERT INTO procurement_purchasing_events (id,pidOrder,actorId,kind,buyerId,note) VALUES (${randomUUID()},${order.pidOrder},${actorId},'ACCESS_REVOKED',${buyerId},'Buyer access removed. Existing goods and funding remain assigned until warehouse verification.')`;
      continue;
    }
    const changed =
      await tx.$executeRaw`UPDATE procurement_purchasing SET buyerId=NULL,claimedAt=NULL,state='OPEN',revision=revision+1 WHERE pidOrder=${order.pidOrder} AND buyerId=${buyerId} AND state='ACTIVE'`;
    if (changed)
      await tx.$executeRaw`INSERT INTO procurement_purchasing_events (id,pidOrder,actorId,kind,buyerId,note) VALUES (${randomUUID()},${order.pidOrder},${actorId},'RELEASED',${buyerId},'Buyer access removed; released for reassignment.')`;
  }
  await tx.$executeRaw`UPDATE procurement_buyer_emails SET status='CANCELLED' WHERE buyerId=${buyerId} AND status='PENDING'`;
}
