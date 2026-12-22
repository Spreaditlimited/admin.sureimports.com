import type { DeliveryDb } from "./shop-store";
import { ShopDeliveryError } from "./shop-policy";

// Serialise delivery starts and quote requests by the same admin, including
// requests from multiple tabs. This lock lasts only for the database transaction.
export async function lockDeliveryAdmin(db: DeliveryDb, actorId: string) {
  await db.$queryRaw`SELECT pidUser FROM admin WHERE pidUser=${actorId} FOR UPDATE`;
}

export async function enforceQuoteCooldown(db: DeliveryDb, actorId: string) {
  const [recent] = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM shop_fez_events
    WHERE actorId=${actorId} AND createdAt>DATE_SUB(NOW(3),INTERVAL 60 SECOND)
      AND kind IN ('QUOTE_REQUESTED','QUOTE_RENEWED')
    ORDER BY createdAt DESC LIMIT 1`;
  if (recent)
    throw new ShopDeliveryError(
      "A quote was just requested. Open that delivery or wait one minute before requesting another price.",
      429,
    );
}
