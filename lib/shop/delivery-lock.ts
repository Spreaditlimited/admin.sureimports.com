import type { Prisma } from "@prisma/client";
import { DeviceError } from "./device-policy";
export async function assertDeliveryNotPending(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  orderId: string,
) {
  if (process.env.FEZ_DELIVERIES_ENABLED !== "1") return;
  const rows = await db.$queryRaw<
    any[]
  >`SELECT id FROM shop_fez_jobs WHERE (orderId=${orderId} OR orderId=(SELECT COALESCE(NULLIF(ext1,''),pidStore) FROM store_sales WHERE pidStore=${orderId} LIMIT 1)) AND status IN ('BOOK_QUEUED','BOOKING','UNCERTAIN') LIMIT 1`;
  if (rows.length)
    throw new DeviceError(
      "A Fez booking is being confirmed or needs checking. Resolve it before changing this order or its phone IMEIs.",
      409,
    );
}
