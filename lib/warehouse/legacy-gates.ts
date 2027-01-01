import { Prisma } from '@prisma/client';
import {
  WarehouseError,
  hasUndispatchedGoods,
  type WarehouseDocument,
  type WarehouseKind,
} from './policy';
import { quoteInvoiceSettled, type WarehouseInvoiceState } from './projection';
export async function assertLegacyWarehouseGate(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  kind: WarehouseKind,
  originId: string,
  action: 'SHIPPING_PAYMENT' | 'DISPATCH' | 'ARRIVAL' | 'READY' | 'COMPLETE',
  courierCompletion = false,
) {
  const [row] = await db.$queryRaw<
    Array<{ data: string; pidUser: string }>
  >`SELECT data,pidUser FROM warehouse_workspaces WHERE originKind=${kind} AND originId=${originId}`;
  if (!row) return;
  const doc = JSON.parse(row.data) as WarehouseDocument,
    active = doc.dispatches.filter((d) => d.state !== 'CANCELLED');
  if (
    courierCompletion &&
    action === 'COMPLETE' &&
    new Set(
      active
        .filter((d) => d.releaseMethod === 'WAYBILL')
        .map((d) => d.releaseReference || d.id),
    ).size > 1
  )
    throw new WarehouseError(
      'This order has separate onward deliveries. A reviewer must confirm every delivery before completing the whole order.',
    );
  if (action === 'SHIPPING_PAYMENT' && active.length)
    throw new WarehouseError(
      'This order has warehouse shipping plans. Reconcile the agreed charges in Warehouse instead of using the single-route shipping calculation.',
    );
  if (action === 'SHIPPING_PAYMENT') return;
  if (
    !doc.completedReceiptCheck ||
    !active.length ||
    active.some((d) => d.state !== 'DISPATCHED') ||
    hasUndispatchedGoods(doc)
  )
    throw new WarehouseError(
      'Complete receipt reviews and record every dispatch in Warehouse before advancing the whole shipment.',
    );
  if (
    ['ARRIVAL', 'READY', 'COMPLETE'].includes(action) &&
    active.some((d) => d.method !== 'EXTERNAL' && !d.arrivedAt)
  )
    throw new WarehouseError(
      'Record each consignment’s arrival in Warehouse first.',
    );
  if (
    action === 'COMPLETE' &&
    active.some((d) => d.method !== 'EXTERNAL' && !d.releasedAt)
  )
    throw new WarehouseError(
      'Record collection or onward handover for every consignment before completing the whole order.',
    );
  if (action === 'READY' || action === 'COMPLETE') {
    const ids = [
      ...new Set(
        active.flatMap((d) => (d.quote?.invoiceId ? [d.quote.invoiceId] : [])),
      ),
    ];
    const invoices = ids.length
      ? await db.$queryRaw<
          WarehouseInvoiceState[]
        >`SELECT pidInvoice,pidUser,status,currency,CAST(grandTotal AS CHAR) grandTotal,CAST(balanceDue AS CHAR) balanceDue FROM invoices WHERE pidUser=${row.pidUser} AND pidInvoice IN (${Prisma.join(ids)})`
      : [];
    if (active.some((d) => !quoteInvoiceSettled(d, invoices, row.pidUser)))
      throw new WarehouseError(
        'Settle all agreed warehouse balances before collection or onward delivery.',
      );
  }
}
