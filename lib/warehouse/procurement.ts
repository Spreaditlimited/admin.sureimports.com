import { readShippingIntake } from './intake';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import {
  WarehouseError,
  emptyWarehouseDocument,
  resetReceiptReview,
  assertReceiptEditable,
  type WarehouseDocument,
  type WarehouseActor,
  type WarehouseReceipt,
} from './policy';
import { warehouseEvent, type WarehouseRow } from './store';
type SupplierDoc = {
  source: Array<{ id: string; name: string }>;
  shipments: Array<{
    id: string;
    supplier: string;
    tracking: string;
    receipts: Record<
      string,
      {
        received: string;
        accepted: string;
        issue: string;
        resolution: string;
        resolved: boolean;
        checkedAt: string;
      }
    >;
  }>;
};
/** Called inside the existing receipt transaction; procurement remains the quantity source of truth. */
export async function syncProcurementReceipts(
  tx: Prisma.TransactionClient,
  actor: WarehouseActor,
  originId: string,
  source: SupplierDoc,
) {
  const arrivals = source.shipments.filter(
    (s) => Object.keys(s.receipts).length,
  );
  if (!arrivals.length) return;
  const [origin] = await tx.$queryRaw<
    Array<{ pidUser: string; orderType: string | null }>
  >`SELECT pidUser,orderType FROM orders WHERE pidOrder=${originId}`;
  if (origin?.orderType === 'PARTNER_API') return;
  if (!origin?.pidUser) throw new WarehouseError('Order owner unavailable.');
  const initial = emptyWarehouseDocument();
  initial.intake = await readShippingIntake(tx, 'PROCUREMENT', originId);
  await tx.$executeRaw`INSERT IGNORE INTO warehouse_workspaces(id,originKind,originId,pidUser,data) VALUES(${randomUUID()},'PROCUREMENT',${originId},${origin.pidUser},${JSON.stringify(initial)})`;
  const [row] = await tx.$queryRaw<
    WarehouseRow[]
  >`SELECT * FROM warehouse_workspaces WHERE originKind='PROCUREMENT' AND originId=${originId} FOR UPDATE`;
  const doc = JSON.parse(row.data) as WarehouseDocument;
  let changed = false,
    customerUpdate = false;
  for (const arrival of arrivals) {
    // Keep earlier grouped records intact: their photos/reviews cannot be guessed onto products.
    // New receipts are independent product inspections even when the courier parcel is shared.
    const existing = doc.receipts.filter((r) => r.sourceId === arrival.id);
    const legacy = existing.filter((r) => r.lines.length > 1);
    const groupedProducts = new Set(
      legacy.flatMap((r) => r.lines.map((l) => l.productId)),
    );
    const groups = [
      ...legacy.map((old) => ({
        old,
        productIds: old.lines
          .map((l) => l.productId)
          .filter((id) => !!arrival.receipts[id]),
      })),
      ...Object.keys(arrival.receipts)
        .filter((id) => !groupedProducts.has(id))
        .map((productId) => ({
          old: existing.find(
            (r) => r.lines.length === 1 && r.lines[0].productId === productId,
          ),
          productIds: [productId],
        })),
    ];
    for (const { old, productIds } of groups) {
      if (!productIds.length) continue;
      const lines = Object.entries(arrival.receipts)
        .filter(([productId]) => productIds.includes(productId))
        .map(([productId, receipt]) => ({
          id:
            old?.lines.find((l) => l.productId === productId)?.id ||
            randomUUID(),
          productId,
          name:
            source.source.find((p) => p.id === productId)?.name ||
            'Ordered product',
          received: receipt.received,
          accepted: receipt.accepted,
          note: [receipt.issue, receipt.resolved ? receipt.resolution : '']
            .filter(Boolean)
            .join('\n'),
        }));
      const compare = (r: {
        supplier: string;
        tracking: string;
        lines: unknown;
      }) =>
        JSON.stringify({
          supplier: r.supplier,
          tracking: r.tracking,
          lines: r.lines,
        });
      const receipt: WarehouseReceipt = {
        ...(!old || old.lines.length === 1
          ? { inspectionScope: 'PRODUCT' as const }
          : {}),
        id: old?.id || randomUUID(),
        supplier: arrival.supplier,
        tracking: arrival.tracking,
        sourceId: arrival.id,
        receivedAt:
          Object.entries(arrival.receipts)
            .filter(([productId]) => productIds.includes(productId))
            .map(([, r]) => r.checkedAt)
            .sort()
            .at(-1) || new Date().toISOString(),
        lines,
        photoIds: old?.photoIds || [],
        revision: old?.revision || 0,
        published: old?.published || false,
        review: old?.review || { state: 'PENDING', revision: 0 },
      };
      if (old && compare(old) === compare(receipt)) continue;
      if (old) assertReceiptEditable(doc, old.id);
      customerUpdate = customerUpdate || !!old?.published;
      resetReceiptReview(receipt);
      if (old) doc.receipts[doc.receipts.indexOf(old)] = receipt;
      else doc.receipts.push(receipt);
      changed = true;
    }
  }
  if (!changed) return;
  const revision = Number(row.revision) + 1;
  await tx.$executeRaw`UPDATE warehouse_workspaces SET revision=${revision},data=${JSON.stringify(doc)},updatedAt=NOW(3) WHERE id=${row.id}`;
  await warehouseEvent(
    tx,
    row,
    actor,
    revision,
    'receipt_sync',
    'Warehouse receipt checks updated.',
    { before: row.data, after: doc },
    customerUpdate,
    customerUpdate,
    false,
  );
}
