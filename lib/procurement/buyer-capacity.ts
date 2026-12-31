import type { PrismaClient } from '@prisma/client';

export const DEFAULT_BUYER_CAPACITY = 5;
export const MAX_BUYER_CAPACITY = 100;

export function parseBuyerCapacity(value: unknown): number {
  const number = typeof value === 'string' && /^\d+$/.test(value.trim())
    ? Number(value.trim()) : value;
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1 || number > MAX_BUYER_CAPACITY)
    throw new Error(`Enter a whole number from 1 to ${MAX_BUYER_CAPACITY}.`);
  return number;
}

export async function getBuyerCapacity(db: Pick<PrismaClient, '$queryRaw'>, lock = false) {
  const rows = lock
    ? await db.$queryRaw<Array<{ maxActiveOrders: number; revision: number }>>`SELECT maxActiveOrders,revision FROM procurement_buying_settings WHERE id=1 LOCK IN SHARE MODE`
    : await db.$queryRaw<Array<{ maxActiveOrders: number; revision: number }>>`SELECT maxActiveOrders,revision FROM procurement_buying_settings WHERE id=1`;
  if (!rows[0]) throw new Error('Buyer capacity settings are unavailable. Please contact the Super Admin.');
  return { limit: parseBuyerCapacity(Number(rows[0].maxActiveOrders)), revision: rows[0].revision };
}
