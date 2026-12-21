import { Prisma, type PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { assertDeliveryNotPending } from "./delivery-lock";
import { DeviceError, validateDevices } from "./device-policy";
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type PhoneUnit = {
  id: string;
  saleId: string;
  unitIndex: number;
  imeiCount: number;
  revision: number;
  imei1: string | null;
  imei2: string | null;
};
export async function phoneUnits(db: Db, ids: string[]) {
  if (!ids.length) return [];
  return db.$queryRaw<PhoneUnit[]>(
    Prisma.sql`SELECT d.id,d.saleId,d.unitIndex,d.imeiCount,d.revision,MAX(CASE WHEN i.slot=1 THEN i.imei END) imei1,MAX(CASE WHEN i.slot=2 THEN i.imei END) imei2 FROM shop_phone_devices d LEFT JOIN shop_phone_imeis i ON i.deviceId=d.id WHERE d.saleId IN (${Prisma.join(ids)}) GROUP BY d.id,d.saleId,d.unitIndex,d.imeiCount,d.revision ORDER BY d.saleId,d.unitIndex`,
  );
}
export async function orderPhoneItems(db: Db, orderId: string, lock = false) {
  // Status and device edits lock the same order rows before checking identifiers.
  const sales = await db.$queryRaw<
    Array<{
      pidStore: string;
      pidProduct: string;
      quantity: string;
      status: string;
      product_name: string;
    }>
  >(
    Prisma.sql`SELECT pidStore,pidProduct,quantity,status,product_name FROM store_sales WHERE ext1=${orderId} OR pidStore=${orderId} ORDER BY pidStore ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
  );
  if (!sales.length) throw new DeviceError("Order not found.", 404);
  const ids = [...new Set(sales.map((x) => x.pidProduct))];
  const products = await db.$queryRaw<
    Array<{ pidProduct: string; productCategory: string | null }>
  >(
    Prisma.sql`SELECT pidProduct,productCategory FROM store WHERE pidProduct IN (${Prisma.join(ids)})`,
  );
  const categories = new Map(
    products.map((x) => [x.pidProduct, x.productCategory?.toLowerCase()]),
  );
  return sales.filter(
    (x) =>
      ["phone", "phones", "smartphone", "smartphones"].includes(
        categories.get(x.pidProduct) || "",
      ) ||
      (!categories.get(x.pidProduct) &&
        /iphone|pixel|galaxy|samsung|smartphone/i.test(x.product_name)),
  );
}
export async function assertPhoneImeis(db: Db, orderId: string) {
  const items = await orderPhoneItems(db, orderId, true);
  const units = await phoneUnits(
    db,
    items.map((x) => x.pidStore),
  );
  for (const item of items) {
    try {
      validateDevices(
        units
          .filter((x) => x.saleId === item.pidStore)
          .map((x) => ({
            unit: x.unitIndex,
            imeiCount: x.imeiCount,
            imei1: x.imei1,
            imei2: x.imei2,
          })),
        Number(item.quantity),
      );
    } catch {
      throw new DeviceError(
        `Record the IMEIs for all ${item.quantity} phone(s) in ${item.product_name} before marking this order Arrived or Delivered.`,
        409,
      );
    }
  }
}
export async function savePhoneDevices(
  db: PrismaClient,
  orderId: string,
  saleId: string,
  input: unknown,
  revision: unknown,
  actorId: string,
) {
  return db.$transaction(
    async (tx) => {
      const items = await orderPhoneItems(tx, orderId, true);
      await assertDeliveryNotPending(tx, orderId);
      const item = items.find((x) => x.pidStore === saleId);
      if (!item) throw new DeviceError("Phone order item not found.", 404);
      const data = validateDevices(input, Number(item.quantity));
      const before = await phoneUnits(tx, [saleId]);
      const current = Math.max(0, ...before.map((x) => x.revision));
      if (!Number.isInteger(revision) || revision !== current)
        throw new DeviceError(
          "Device details changed. Reload before saving.",
          409,
        );
      // Global IMEI primary key prevents duplicates, including across IMEI slots.
      await tx.$executeRaw`DELETE i FROM shop_phone_imeis i JOIN shop_phone_devices d ON d.id=i.deviceId WHERE d.saleId=${saleId}`;
      await tx.$executeRaw`DELETE FROM shop_phone_devices WHERE saleId=${saleId}`;
      for (const unit of data) {
        const id = `DEV_${randomUUID()}`;
        await tx.$executeRaw`INSERT INTO shop_phone_devices(id,saleId,unitIndex,imeiCount,revision,updatedBy,updatedAt) VALUES(${id},${saleId},${unit.unit},${unit.imeiCount},${current + 1},${actorId},NOW(3))`;
        await tx.$executeRaw`INSERT INTO shop_phone_imeis(imei,deviceId,slot) VALUES(${unit.imei1},${id},1)`;
        if (unit.imeiCount === 2)
          await tx.$executeRaw`INSERT INTO shop_phone_imeis(imei,deviceId,slot) VALUES(${unit.imei2},${id},2)`;
      }
      await tx.$executeRaw`INSERT INTO shop_phone_device_events(id,saleId,actorId,beforeData,afterData,createdAt) VALUES(${`DEVT_${randomUUID()}`},${saleId},${actorId},${JSON.stringify(before)},${JSON.stringify(data)},NOW(3))`;
      return { revision: current + 1 };
    },
    { timeout: 15000 },
  );
}
