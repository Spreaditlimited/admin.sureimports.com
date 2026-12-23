import { type PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { phoneUnits } from './devices';
import { DeviceError } from './device-policy';
export type ReceiptData = {
  number: string;
  orderKey: string;
  customerId: string;
  customerName: string;
  email: string;
  address: string;
  paidAt: string;
  currency: string;
  totalMinor: number;
  paymentMethod: string;
  paymentReferences: string[];
  sourceInvoice: string | null;
  invoiceBreakdown?: {
    otherItems: Array<{
      name: string;
      quantity: number;
      unitMinor: number;
      totalMinor: number;
    }>;
    discountMinor: number;
    taxMinor: number;
  };
  items: Array<{
    saleId: string;
    name: string;
    quantity: number;
    unitMinor: number;
    totalMinor: number;
  }>;
};
type ReceiptRow = {
  id: string;
  orderKey: string;
  customerId: string;
  payload: ReceiptData | string;
  emailSentAt: Date | null;
};
export function receiptPayload(row: ReceiptRow): ReceiptData {
  return typeof row.payload === 'string'
    ? JSON.parse(row.payload)
    : row.payload;
}
export async function ensureShopReceipt(
  db: PrismaClient,
  saleId: string,
  ownerId?: string,
) {
  const sale = await db.store_sales.findUnique({ where: { pidStore: saleId } });
  if (!sale || (ownerId && sale.pidUser !== ownerId))
    throw new DeviceError('Order not found.', 404);
  const key = sale.ext1 || sale.pidStore;
  const rows = await db.$queryRaw<
    ReceiptRow[]
  >`SELECT * FROM shop_order_receipts WHERE orderKey=${key} LIMIT 1`;
  if (rows[0]) {
    if (rows[0].customerId !== sale.pidUser)
      throw new DeviceError('Receipt ownership mismatch.', 409);
    return receiptPayload(rows[0]);
  }
  const items = await db.store_sales.findMany({
    where: sale.ext1 ? { ext1: key } : { pidStore: key },
    orderBy: { pidStore: 'asc' },
  });
  if (
    items.some(
      (x) =>
        x.pidUser !== sale.pidUser ||
        !['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'COMPLETED'].includes(
          x.status,
        ),
    )
  )
    throw new DeviceError(
      'A confirmed purchase is required for a receipt.',
      409,
    );
  const lines = items.map((x) => ({
    saleId: x.pidStore,
    name: x.product_name,
    quantity: Number(x.quantity),
    unitMinor: Math.round(Number(x.unit_price) * 100),
    totalMinor: Math.round(Number(x.total_price) * 100),
  }));
  if (
    lines.some(
      (x) =>
        !Number.isSafeInteger(x.quantity) ||
        x.quantity < 1 ||
        !Number.isSafeInteger(x.unitMinor) ||
        x.unitMinor < 0 ||
        !Number.isSafeInteger(x.totalMinor) ||
        x.totalMinor <= 0 ||
        Math.abs(x.totalMinor - x.unitMinor * x.quantity) >
          Math.floor(x.quantity / 2),
    )
  )
    throw new DeviceError(
      'Order prices need reconciliation before a receipt can be issued.',
      409,
    );
  let totalMinor = lines.reduce((n, x) => n + x.totalMinor, 0);
  const user = await db.users.findUnique({ where: { pidUser: sale.pidUser } });
  const [checkout] = await db.$queryRaw<
    Array<{
      pidUser: string;
      customerName: string;
      email: string;
      shippingAddress: string;
      status: string;
      amountMinor: number;
    }>
  >`SELECT pidUser,customerName,email,shippingAddress,status,amountMinor FROM shop_checkouts WHERE reference=${key} LIMIT 1`;
  if (checkout && checkout.pidUser !== sale.pidUser)
    throw new DeviceError('Checkout ownership mismatch.', 409);
  const payments = await db.payments.findMany({
    where: {
      txRef: key,
      pidUser: sale.pidUser,
      paymentStatus: { in: ['PAID', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'] },
    },
    orderBy: { createdAt: 'asc' },
  });
  let paidMinor = payments.reduce(
    (n, x) => n + Math.round(Number(x.amount) * 100),
    0,
  );
  let currency = payments[0]?.currency || 'NGN';
  let paidAt = payments.at(-1)?.createdAt;
  let sourceInvoice: string | null = null;
  let paymentMethod =
    payments[0]?.paymentType || sale.ext2 || 'Confirmed payment';
  let customerName =
    checkout?.customerName ||
    `${user?.userFirstname || ''} ${user?.userLastname || ''}`.trim();
  let email = checkout?.email || user?.userEmail || '';
  let address =
    checkout?.shippingAddress ||
    user?.userShippingAddress2 ||
    user?.userShippingAddress ||
    '';
  let paymentReferences = payments.map((x) => x.txRef || x.pidPayment);
  let invoiceBreakdown: ReceiptData['invoiceBreakdown'];
  if (sale.ext2 === 'INVOICE_PAID') {
    const [invoice] = await db.$queryRaw<
      Array<{
        pidUser: string;
        status: string;
        currency: string;
        grandTotal: string;
        subtotal: string;
        discountTotal: string;
        taxTotal: string;
        amountPaid: string;
        balanceDue: string;
        invoiceNumber: string;
        customerName: string | null;
        customerEmail: string | null;
        customerAddress: string | null;
        paidAt: Date;
      }>
    >`SELECT * FROM invoices WHERE pidInvoice=${key} LIMIT 1`;
    const invoicePayments = await db.$queryRaw<
      Array<{ pidInvoicePayment: string; amount: string; currency: string }>
    >`SELECT pidInvoicePayment,amount,currency FROM invoice_payments WHERE pidInvoice=${key}`;
    const invoiceItems = await db.$queryRaw<
      Array<{
        shopProductId: string | null;
        shopSaleId: string | null;
        description: string;
        quantity: string;
        unitPrice: string;
        lineTotal: string;
      }>
    >`SELECT shopProductId,shopSaleId,description,quantity,unitPrice,lineTotal FROM invoice_items WHERE pidInvoice=${key} ORDER BY lineNo`;
    const mapped = invoiceItems.filter((item) => item.shopProductId);
    let expectedTotal = totalMinor;
    if (mapped.length) {
      if (
        mapped.length !== lines.length ||
        mapped.some(
          (item) =>
            !lines.some(
              (line) =>
                line.saleId === item.shopSaleId &&
                line.quantity === Number(item.quantity) &&
                line.unitMinor === Math.round(Number(item.unitPrice) * 100) &&
                line.totalMinor === Math.round(Number(item.lineTotal) * 100),
            ),
        )
      )
        throw new DeviceError('Invoice shop items need reconciliation.', 409);
      const subtotal = invoiceItems.reduce(
        (sum, item) => sum + Math.round(Number(item.lineTotal) * 100),
        0,
      );
      const discountMinor = Math.round(
          Number(invoice?.discountTotal || 0) * 100,
        ),
        taxMinor = Math.round(Number(invoice?.taxTotal || 0) * 100);
      expectedTotal = subtotal - discountMinor + taxMinor;
      if (subtotal !== Math.round(Number(invoice?.subtotal) * 100))
        throw new DeviceError('Invoice subtotal needs reconciliation.', 409);
      invoiceBreakdown = {
        otherItems: invoiceItems
          .filter((item) => !item.shopProductId)
          .map((item) => ({
            name: item.description,
            quantity: Number(item.quantity),
            unitMinor: Math.round(Number(item.unitPrice) * 100),
            totalMinor: Math.round(Number(item.lineTotal) * 100),
          })),
        discountMinor,
        taxMinor,
      };
    }
    if (
      !invoice ||
      invoice.pidUser !== sale.pidUser ||
      invoice.status !== 'PAID' ||
      invoice.currency !== 'NGN' ||
      Number(invoice.balanceDue) !== 0 ||
      Math.round(Number(invoice.grandTotal) * 100) !== expectedTotal ||
      Math.round(Number(invoice.amountPaid) * 100) !== expectedTotal ||
      invoicePayments.some((x) => x.currency !== invoice.currency)
    )
      throw new DeviceError('The linked invoice needs reconciliation.', 409);
    totalMinor = expectedTotal;
    paidMinor = invoicePayments.reduce(
      (n, x) => n + Math.round(Number(x.amount) * 100),
      0,
    );
    currency = invoice.currency;
    paidAt = invoice.paidAt;
    sourceInvoice = invoice.invoiceNumber;
    paymentMethod = 'Invoice payment';
    customerName = invoice.customerName || customerName;
    email = invoice.customerEmail || email;
    address = invoice.customerAddress || address;
    paymentReferences = invoicePayments.map((x) => x.pidInvoicePayment);
  } else if (
    checkout &&
    (checkout.status !== 'PAID' ||
      Math.round(checkout.amountMinor) !== totalMinor)
  )
    throw new DeviceError('Checkout payment needs reconciliation.', 409);
  if (
    !paidAt ||
    totalMinor <= 0 ||
    paidMinor !== totalMinor ||
    currency !== 'NGN' ||
    payments.some((x) => x.currency !== 'NGN')
  )
    throw new DeviceError(
      'Payment needs reconciliation before a receipt can be issued.',
      409,
    );
  const data: ReceiptData = {
    number: `SIR-${randomUUID().toUpperCase()}`,
    orderKey: key,
    customerId: sale.pidUser,
    customerName: customerName || 'Customer',
    email,
    address,
    paidAt: paidAt.toISOString(),
    currency,
    totalMinor,
    paymentMethod,
    paymentReferences: [...new Set(paymentReferences)],
    sourceInvoice,
    ...(invoiceBreakdown ? { invoiceBreakdown } : {}),
    items: lines,
  };
  // Unique orderKey makes retries and simultaneous downloads use the same receipt.
  await db.$executeRaw`INSERT INTO shop_order_receipts(id,orderKey,customerId,payload,createdAt) VALUES(${data.number},${key},${sale.pidUser},${JSON.stringify(data)},NOW(3)) ON DUPLICATE KEY UPDATE orderKey=VALUES(orderKey)`;
  const [saved] = await db.$queryRaw<
    ReceiptRow[]
  >`SELECT * FROM shop_order_receipts WHERE orderKey=${key}`;
  return receiptPayload(saved);
}
export async function receiptDevices(db: PrismaClient, data: ReceiptData) {
  return phoneUnits(
    db,
    data.items.map((x) => x.saleId),
  );
}
