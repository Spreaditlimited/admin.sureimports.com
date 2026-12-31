import {
  ensureOperations,
  assertBuyerChangeAllowed,
  verifiedShippingActuals,
} from "./operations-store";
import { OperationsError } from "./operations-policy";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { BUYER_SERVICE } from "./buyer-policy";
import { getBuyerCapacity } from "./buyer-capacity";
type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
type Database = Pick<PrismaClient, "$transaction">;
export type Purchasing = {
  pidOrder: string;
  orderNumber: number;
  buyerId: string | null;
  claimedAt: Date | null;
  handedOverAt: Date | null;
  state: string;
  revision: number;
  approvedAt: Date;
};
export class PurchasingError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
async function event(
  tx: Tx,
  pidOrder: string,
  actorId: string,
  kind: string,
  buyerId: string | null,
  note: string | null = null,
) {
  await tx.$executeRaw`INSERT INTO procurement_purchasing_events (id,pidOrder,actorId,kind,buyerId,note) VALUES (${randomUUID()},${pidOrder},${actorId},${kind},${buyerId},${note})`;
}
/** Caller must hold the order row lock. Allocation and notices commit with approval. */
export async function registerApprovedOrder(
  tx: Tx,
  pidOrder: string,
  actorId: string,
  notify = true,
) {
  const [existing] = await tx.$queryRaw<
    Purchasing[]
  >`SELECT * FROM procurement_purchasing WHERE pidOrder=${pidOrder}`;
  if (existing) return existing.orderNumber;
  const [counter] = await tx.$queryRaw<
    Array<{ nextNumber: number }>
  >`SELECT nextNumber FROM procurement_order_counter WHERE id=1 FOR UPDATE`;
  if (!counter)
    throw new PurchasingError(
      "Purchasing numbering needs to be configured.",
      503,
    );
  await tx.$executeRaw`INSERT INTO procurement_purchasing (pidOrder,orderNumber) VALUES (${pidOrder},${counter.nextNumber})`;
  await tx.$executeRaw`UPDATE procurement_order_counter SET nextNumber=nextNumber+1 WHERE id=1`;
  await ensureOperations(tx, pidOrder);
  await event(tx, pidOrder, actorId, "APPROVED", null);
  if (notify) {
    const buyers = await tx.$queryRaw<
      Array<{ pidUser: string }>
    >`SELECT a.pidUser FROM admin a JOIN admin_permissions p ON p.pidUser=a.pidUser WHERE p.serviceKey=${BUYER_SERVICE} AND p.canView=1 AND p.canEdit=1 AND COALESCE(a.userStatus,'') IN ('L2','L3','admin')`;
    for (const buyer of buyers) {
      const id = createHash("sha256")
        .update(pidOrder + ":" + buyer.pidUser)
        .digest("hex");
      await tx.$executeRaw`INSERT IGNORE INTO procurement_buyer_emails (id,pidOrder,buyerId) VALUES (${id},${pidOrder},${buyer.pidUser})`;
    }
  }
  return counter.nextNumber;
}
/** Import old Approved orders without exposing potentially purchased goods for a second purchase. */
export async function registerLegacyApprovedOrder(
  tx: Tx,
  pidOrder: string,
  actorId: string,
) {
  const [existing] = await tx.$queryRaw<
    Purchasing[]
  >`SELECT * FROM procurement_purchasing WHERE pidOrder=${pidOrder}`;
  if (existing) return existing.orderNumber;
  const number = await registerApprovedOrder(tx, pidOrder, actorId, false);
  await tx.$executeRaw`UPDATE procurement_purchasing SET state='LEGACY_REVIEW',revision=revision+1 WHERE pidOrder=${pidOrder}`;
  await event(
    tx,
    pidOrder,
    actorId,
    "LEGACY_REVIEW",
    null,
    "Existing approved order: excluded from the new purchasing workflow. Continue the original reviewer-led process. No funds, receipts or supplier purchases have been inferred.",
  );
  return number;
}
/** Existing cutover approvals stay on their original processing path. */
export async function usesPurchasingWorkflow(tx: Tx, pidOrder: string) {
  const [record] = await tx.$queryRaw<Array<{ state: string }>>
    `SELECT state FROM procurement_purchasing WHERE pidOrder=${pidOrder}`;
  return !!record && record.state !== "LEGACY_REVIEW";
}
/** Keep reservations through holds; downstream handover/closure frees a purchasing slot. */
export async function syncPurchasingStage(
  tx: Tx,
  pidOrder: string,
  status: string,
  actorId: string,
) {
  if (
    ![
      "pay-for-shipping",
      "in-transit",
      "ready-for-pickup",
      "completed",
      "cancelled",
    ].includes(status)
  )
    return;
  const [p] = await tx.$queryRaw<
    Purchasing[]
  >`SELECT * FROM procurement_purchasing WHERE pidOrder=${pidOrder} FOR UPDATE`;
  if (!p || p.state === "LEGACY_REVIEW") return;
  if (status === "cancelled") {
    if (p.state === "ACTIVE") await assertBuyerChangeAllowed(tx, pidOrder);
    await tx.$executeRaw`UPDATE procurement_purchasing SET state='CLOSED',revision=revision+1 WHERE pidOrder=${pidOrder}`;
    await event(tx, pidOrder, actorId, "CLOSED", p.buyerId);
    return;
  }
  await verifiedShippingActuals(tx, pidOrder);
  if (p.state !== "HANDOVER")
    throw new OperationsError(
      "Only warehouse verification can release the buyer and hand this order to shipping.",
    );
}
export function purchasingStore(db: Database) {
  return {
    async act(input: {
      pidOrder: string;
      actorId: string;
      reviewer: boolean;
      action: string;
      buyerId?: string;
      revision: number;
      note?: string;
    }) {
      return db.$transaction(
        async (tx) => {
          const { pidOrder, actorId, reviewer, action } = input;
          const targetId = action === "assign" ? input.buyerId : actorId;
          if (!reviewer && !["claim", "note"].includes(action))
            throw new PurchasingError(
              "Only reviewers can change purchasing assignments.",
              403,
            );
          if (!reviewer && action !== "claim") {
            await tx.$queryRaw`SELECT pidUser FROM admin WHERE pidUser=${actorId} FOR UPDATE`;
            const [permission] = await tx.$queryRaw<
              Array<{ canView: number; canEdit: number }>
            >`SELECT canView,canEdit FROM admin_permissions WHERE pidUser=${actorId} AND serviceKey=${BUYER_SERVICE} FOR UPDATE`;
            if (!permission?.canView || !permission.canEdit)
              throw new PurchasingError("Buyer access has been revoked.", 403);
          }
          const capacity = ["claim", "assign"].includes(action)
            ? await getBuyerCapacity(tx, true) : null;
          // Lock the buyer before the order: concurrent claims of DIFFERENT orders still share one cap.
          if (["claim", "assign"].includes(action)) {
            if (!targetId) throw new PurchasingError("Choose a buyer.", 400);
            const [admin] = await tx.$queryRaw<
              Array<{ pidUser: string }>
            >`SELECT pidUser FROM admin WHERE pidUser=${targetId} FOR UPDATE`;
            const [permission] = await tx.$queryRaw<
              Array<{ canView: number; canEdit: number }>
            >`SELECT canView,canEdit FROM admin_permissions WHERE pidUser=${targetId} AND serviceKey=${BUYER_SERVICE} FOR UPDATE`;
            if (!admin || !permission?.canView || !permission.canEdit)
              throw new PurchasingError(
                "This buyer no longer has purchasing access.",
                403,
              );
          }
          const [order] = await tx.$queryRaw<
            Array<{ status: string }>
          >`SELECT status FROM orders WHERE pidOrder=${pidOrder} FOR UPDATE`;
          const [p] = await tx.$queryRaw<
            Purchasing[]
          >`SELECT * FROM procurement_purchasing WHERE pidOrder=${pidOrder} FOR UPDATE`;
          if (!order || !p)
            throw new PurchasingError("Approved order not found.", 404);
          if (p.state === "LEGACY_REVIEW")
            throw new PurchasingError(
              "This existing approval is excluded from the new purchasing workflow.",
            );
          if (p.revision !== input.revision)
            throw new PurchasingError(
              "This order changed. Refresh before trying again.",
            );
          if (["claim", "assign"].includes(action)) {
            if (action === "assign" && !reviewer)
              throw new PurchasingError(
                "Only a reviewer can assign a buyer.",
                403,
              );
            if (order.status !== "approved")
              throw new PurchasingError(
                "This order is not available for purchasing.",
              );
            if (action === "claim" && p.state !== "OPEN")
              throw new PurchasingError(
                "Another buyer has already claimed this order.",
              );
            if (action === "assign" && !["OPEN", "ACTIVE"].includes(p.state))
              throw new PurchasingError(
                "Reopen purchasing before assigning this order.",
              );
            const [count] = await tx.$queryRaw<
              Array<{ total: bigint }>
            >`SELECT COUNT(*) total FROM procurement_purchasing WHERE buyerId=${targetId!} AND state='ACTIVE' AND pidOrder<>${pidOrder}`;
            if (Number(count.total) >= capacity!.limit)
              throw new PurchasingError(
                `This buyer has reached the active order limit (${capacity!.limit}). Complete warehouse verification or ask the Super Admin to review the limit.`,
              );
            if (
              action === "assign" &&
              p.state === "ACTIVE" &&
              p.buyerId === targetId
            )
              throw new PurchasingError(
                "This order is already assigned to that buyer.",
              );
            if (action === "assign" && p.buyerId && p.buyerId !== targetId)
              await assertBuyerChangeAllowed(tx, pidOrder);
            await ensureOperations(tx, pidOrder);
            await tx.$executeRaw`UPDATE procurement_purchasing SET buyerId=${targetId!},claimedAt=NOW(3),handedOverAt=NULL,state='ACTIVE',revision=revision+1 WHERE pidOrder=${pidOrder}`;
            await event(
              tx,
              pidOrder,
              actorId,
              action === "claim" ? "CLAIMED" : "ASSIGNED",
              targetId!,
            );
          } else if (action === "release") {
            await assertBuyerChangeAllowed(tx, pidOrder);
            if (!reviewer)
              throw new PurchasingError(
                "Ask a reviewer to release or reassign this order.",
                403,
              );
            if (p.state !== "ACTIVE")
              throw new PurchasingError(
                "This order does not have an active claim.",
              );
            if (!input.note?.trim())
              throw new PurchasingError(
                "Add a reason for releasing this claim.",
                400,
              );
            await tx.$executeRaw`UPDATE procurement_purchasing SET buyerId=NULL,claimedAt=NULL,state='OPEN',revision=revision+1 WHERE pidOrder=${pidOrder}`;
            await event(
              tx,
              pidOrder,
              actorId,
              "RELEASED",
              p.buyerId,
              input.note.trim(),
            );
          } else if (action === "handover") {
            throw new PurchasingError(
              "The Warehouse Manager must verify every item and the packed measurements before this buyer is released.",
            );
          } else if (action === "reopen") {
            await assertBuyerChangeAllowed(tx, pidOrder);
            if (!reviewer)
              throw new PurchasingError(
                "Only a reviewer can reopen purchasing.",
                403,
              );
            if (
              order.status !== "approved" ||
              !["HANDOVER", "CLOSED"].includes(p.state)
            )
              throw new PurchasingError(
                "Return this order to Approved before reopening purchasing.",
              );
            if (!input.note?.trim())
              throw new PurchasingError(
                "Add a reason for reopening purchasing.",
                400,
              );
            await tx.$executeRaw`UPDATE procurement_purchasing SET buyerId=NULL,claimedAt=NULL,handedOverAt=NULL,state='OPEN',revision=revision+1 WHERE pidOrder=${pidOrder}`;
            await event(
              tx,
              pidOrder,
              actorId,
              "REOPENED",
              p.buyerId,
              input.note.trim(),
            );
          } else if (action === "note") {
            if (!reviewer && (p.buyerId !== actorId || p.state !== "ACTIVE"))
              throw new PurchasingError(
                "You can only update your own active purchasing orders.",
                403,
              );
            if (!input.note?.trim())
              throw new PurchasingError("Write an update first.", 400);
            await event(
              tx,
              pidOrder,
              actorId,
              "UPDATE",
              p.buyerId,
              input.note.trim(),
            );
            await tx.$executeRaw`UPDATE procurement_purchasing SET revision=revision+1 WHERE pidOrder=${pidOrder}`;
          } else throw new PurchasingError("Unknown purchasing action.", 400);
          const [result] = await tx.$queryRaw<
            Purchasing[]
          >`SELECT * FROM procurement_purchasing WHERE pidOrder=${pidOrder}`;
          return result;
        },
        { timeout: 15000 },
      );
    },
  };
}
