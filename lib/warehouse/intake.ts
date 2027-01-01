import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { WarehouseError, warehouseText, type WarehouseKind } from './policy';
export type ShippingIntake = {
  preference: 'MIXED' | 'EXTERNAL';
  note: string;
  createdAt?: string;
};
export function parseShippingIntake(
  preference: unknown,
  note: unknown,
): ShippingIntake | null {
  if (
    preference === undefined ||
    preference === '' ||
    preference === 'SELECTED'
  )
    return null;
  if (preference !== 'MIXED' && preference !== 'EXTERNAL')
    throw new WarehouseError('Choose a valid shipping preference.', 400);
  return {
    preference,
    note: warehouseText(
      note,
      'which goods should use each route or your nominated shipper details',
      2000,
    ),
  };
}
export async function saveShippingIntake(
  tx: Prisma.TransactionClient,
  kind: WarehouseKind,
  reference: string,
  intake: ShippingIntake | null,
) {
  if (!intake) return;
  await tx.$executeRaw`INSERT INTO warehouse_intake(id,pidOrder,pidShippingOnly,preference,note) VALUES(${randomUUID()},${kind === 'PROCUREMENT' ? reference : null},${kind === 'SHIPPING_ONLY' ? reference : null},${intake.preference},${intake.note})`;
}
export async function readShippingIntake(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  kind: WarehouseKind,
  reference: string,
) {
  const rows =
    kind === 'PROCUREMENT'
      ? await tx.$queryRaw<
          ShippingIntake[]
        >`SELECT preference,note,createdAt FROM warehouse_intake WHERE pidOrder=${reference}`
      : await tx.$queryRaw<
          ShippingIntake[]
        >`SELECT preference,note,createdAt FROM warehouse_intake WHERE pidShippingOnly=${reference}`;
  return rows[0] || undefined;
}
