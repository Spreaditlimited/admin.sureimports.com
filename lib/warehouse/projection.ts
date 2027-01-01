import { Prisma } from '@prisma/client';
import {
  decimalUnits,
  hasUndispatchedGoods,
  type WarehouseDocument,
  type WarehouseDispatch,
  type WarehouseKind,
} from './policy';
export type WarehouseInvoiceState = {
  pidInvoice: string;
  pidUser: string;
  status: string;
  currency: string;
  grandTotal: string;
  balanceDue: string;
};
export function quoteInvoiceSettled(
  dispatch: WarehouseDispatch,
  invoices: WarehouseInvoiceState[],
  pidUser: string,
) {
  const quote = dispatch.quote;
  if (!quote) return false;
  if (decimalUnits(quote.totalRmb, 2) === BigInt(0)) return true;
  const invoice = invoices.find((i) => i.pidInvoice === quote.invoiceId);
  return (
    !!invoice &&
    invoice.pidUser === pidUser &&
    invoice.status === 'PAID' &&
    decimalUnits(invoice.balanceDue, 2) === BigInt(0) &&
    ((invoice.currency === 'NGN' &&
      decimalUnits(invoice.grandTotal, 2) ===
        decimalUnits(quote.totalNgn, 2)) ||
      (invoice.currency === 'USD' &&
        decimalUnits(invoice.grandTotal, 2) ===
          decimalUnits(quote.totalUsd, 2)))
  );
}
export function projectedWarehouseStatus(
  kind: WarehouseKind,
  current: string,
  doc: WarehouseDocument,
  invoices: WarehouseInvoiceState[],
  pidUser: string,
) {
  if (
    [
      'completed',
      'product-delivered',
      'handed-to-shipper',
      'cancelled',
      'request-cancelled',
      'cancelled-request',
    ].includes(current)
  )
    return current;
  const active = doc.dispatches.filter((d) => d.state !== 'CANCELLED');
  if (!active.length)
    return current === 'warehouse-balance-due' ? 'approved' : current;
  const anyDispatched = active.some((d) => d.state === 'DISPATCHED'),
    allDispatched =
      active.every((d) => d.state === 'DISPATCHED') &&
      !hasUndispatchedGoods(doc);
  const allArrived =
      allDispatched &&
      active.every((d) => d.method === 'EXTERNAL' || !!d.arrivedAt),
    allCollected =
      allDispatched &&
      active.every(
        (d) => d.method === 'EXTERNAL' || d.releaseMethod === 'PICKUP',
      );
  const outstanding = active.some(
    (d) =>
      d.state === 'CHANGE_PENDING' ||
      (['ACCEPTED', 'DISPATCHED'].includes(d.state) &&
        !quoteInvoiceSettled(d, invoices, pidUser)),
  );
  if (allCollected && !outstanding)
    return kind === 'PROCUREMENT'
      ? 'completed'
      : active.every((d) => d.method === 'EXTERNAL')
        ? 'handed-to-shipper'
        : 'product-delivered';
  if (kind === 'PROCUREMENT') {
    if (outstanding) return 'warehouse-balance-due';
    if (allArrived) return 'ready-for-pickup';
    if (anyDispatched) return 'in-transit';
    return current === 'warehouse-balance-due' ? 'approved' : current;
  }
  if (allArrived)
    return outstanding
      ? invoices.some((i) => i.status !== 'DRAFT')
        ? 'invoiced'
        : 'product-arrived'
      : 'paid';
  if (anyDispatched) return 'product-shipped';
  return current;
}
export async function applyWarehouseProjection(
  tx: Prisma.TransactionClient,
  row: {
    originKind: WarehouseKind;
    originId: string;
    originStatus: string;
    pidUser: string;
  },
  doc: WarehouseDocument,
) {
  const ids = [
    ...new Set(
      doc.dispatches.flatMap((d) =>
        d.quote?.invoiceId ? [d.quote.invoiceId] : [],
      ),
    ),
  ];
  const invoices = ids.length
    ? await tx.$queryRaw<
        WarehouseInvoiceState[]
      >`SELECT pidInvoice,pidUser,status,currency,CAST(grandTotal AS CHAR) grandTotal,CAST(balanceDue AS CHAR) balanceDue FROM invoices WHERE pidUser=${row.pidUser} AND pidInvoice IN (${Prisma.join(ids)})`
    : [];
  const status = projectedWarehouseStatus(
    row.originKind,
    row.originStatus,
    doc,
    invoices,
    row.pidUser,
  );
  if (status !== row.originStatus) {
    if (row.originKind === 'PROCUREMENT')
      await tx.$executeRaw`UPDATE orders SET status=${status},cancellationLockedAt=IF(${['in-transit', 'ready-for-pickup', 'completed'].includes(status)},COALESCE(cancellationLockedAt,NOW(3)),cancellationLockedAt),updatedAt=NOW(3) WHERE pidOrder=${row.originId} AND status=${row.originStatus}`;
    else
      await tx.$executeRaw`UPDATE shipping_only SET status=${status},updatedAt=NOW(3) WHERE pidShippingOnly=${row.originId} AND status=${row.originStatus}`;
  }
  return status;
}
