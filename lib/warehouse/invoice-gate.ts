import type { Prisma } from '@prisma/client';
import { WarehouseError, type WarehouseDocument } from './policy';
export async function assertWarehouseInvoiceIssuePolicy(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  invoiceId: string,
) {
  const [row] = await db.$queryRaw<
    Array<{ originKind: string; data: string; dispatchId: string }>
  >`SELECT w.originKind,w.data,l.dispatchId FROM warehouse_invoice_links l JOIN warehouse_workspaces w ON w.id=l.workspaceId WHERE l.invoiceId=${invoiceId}`;
  if (!row) return false;
  const dispatch = (JSON.parse(row.data) as WarehouseDocument).dispatches.find(
    (d) => d.id === row.dispatchId,
  );
  if (
    !dispatch ||
    !dispatch.quote ||
    dispatch.quote.invoiceId !== invoiceId ||
    ['CANCELLED', 'CHANGE_PENDING'].includes(dispatch.state)
  )
    throw new WarehouseError(
      'This warehouse plan is no longer available for invoicing.',
    );
  if (
    row.originKind === 'SHIPPING_ONLY' &&
    dispatch.countryName?.trim().toLowerCase() === 'nigeria' &&
    dispatch.method !== 'EXTERNAL' &&
    !dispatch.arrivedAt
  )
    throw new WarehouseError(
      'Nigeria Ship With Us charges are payable after Lagos arrival. Keep this invoice as a draft until this consignment arrives.',
    );
  return true;
}
