import type { PrismaClient } from '@prisma/client';
import { warehouseAccess, warehouseEvent } from './store';
import { applyWarehouseProjection } from './projection';
export async function syncWarehouseInvoicePayment(
  db: PrismaClient,
  invoiceId: string,
) {
  const [link] = await db.$queryRaw<
    Array<{ workspaceId: string }>
  >`SELECT workspaceId FROM warehouse_invoice_links WHERE invoiceId=${invoiceId}`;
  if (!link) return { ignored: true };
  return db.$transaction(
    async (tx) => {
      const actor = {
        id: 'WAREHOUSE_PAYMENT_SYNC',
        kind: 'REVIEWER' as const,
        superadmin: true,
      };
      const row = await warehouseAccess(tx, actor, link.workspaceId, true),
        status = await applyWarehouseProjection(tx, row, row.document);
      if (status === row.originStatus) return { changed: false };
      const revision = row.revision + 1;
      await tx.$executeRaw`UPDATE warehouse_workspaces SET revision=${revision},updatedAt=NOW(3) WHERE id=${row.id}`;
      await warehouseEvent(
        tx,
        row,
        { id: 'WAREHOUSE_PAYMENT_SYNC', kind: 'SYSTEM' },
        revision,
        'invoice_reconciled',
        'Warehouse order status reconciled with its invoice record.',
        { invoiceId, beforeStatus: row.originStatus, afterStatus: status },
        true,
      );
      return { changed: true };
    },
    { timeout: 20000 },
  );
}
export async function reconcileWarehousePayments(db: PrismaClient) {
  const links = await db.$queryRaw<
    Array<{ invoiceId: string }>
  >`SELECT l.invoiceId FROM warehouse_invoice_links l JOIN warehouse_workspaces w ON w.id=l.workspaceId JOIN invoices i ON i.pidInvoice=l.invoiceId JOIN orders o ON w.originKind='PROCUREMENT' AND o.pidOrder=w.originId WHERE o.status='warehouse-balance-due' AND i.status='PAID' ORDER BY i.paidAt DESC LIMIT 100`;
  for (const link of links)
    await syncWarehouseInvoicePayment(db, link.invoiceId);
  return { checked: links.length };
}
