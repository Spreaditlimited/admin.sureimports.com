import { InvoiceShopError } from '@/lib/invoicing/shop-products';
import { shippingBasis, shippingLine } from './shipping-invoice-policy';
export async function partnerShippingBasis(
  db: any,
  id: string,
  pidUser: string,
  pidInvoice?: string,
) {
  const request = await db.shipping_only.findUnique({
    where: { pidShippingOnly: id },
    select: { pidUser: true, ext2: true },
  });
  if (request?.ext2 !== 'PARTNER_API') return null;
  if (request.pidUser !== pidUser)
    throw new InvoiceShopError(
      'The partner shipment and invoice customer do not match.',
      409,
    );
  const rows =
    await db.$queryRaw`SELECT quote,payload FROM partner_service_jobs WHERE orderReference=${id} AND pidUser=${pidUser} AND service='SHIPPING_ONLY' LIMIT 1`;
  if (!rows.length)
    throw new InvoiceShopError(
      'The agreed partner shipping quote is unavailable.',
      409,
    );
  const decode = (v: any) => (typeof v === 'string' ? JSON.parse(v) : v),
    quote = decode(rows[0].quote),
    payload = decode(rows[0].payload);
  try {
    return { ...shippingBasis(
      quote,
      pidInvoice ? payload?.invoiceMeasurements?.[pidInvoice] : undefined,
    ),businessContact:payload?.businessContact,receivingAddress:payload?.receivingAddress };
  } catch (error) {
    throw new InvoiceShopError((error as Error).message, 409);
  }
}
export async function validatePartnerShippingInvoice(
  db: any,
  input: {
    id: string;
    pidUser: string;
    pidInvoice?: string;
    currency: string;
    items: any[];
    quantity?: unknown;
  },
) {
  const basis = await partnerShippingBasis(
    db,
    input.id,
    input.pidUser,
    input.pidInvoice,
  );
  if (!basis) return null;
  const quantity = input.quantity ?? basis.quantity;
  let line;
  try {
    line = shippingLine(basis, quantity);
  } catch (error) {
    throw new InvoiceShopError((error as Error).message, 409);
  }
  const first = input.items.find((i) => i.lineNo === 1) || input.items[0];
  if (
    input.currency !== basis.currency ||
    !first ||
    Number(first.quantity) !== 1 ||
    Math.round(Number(first.unitPrice) * 100) !==
      Math.round(line.unitPrice * 100)
  )
    throw new InvoiceShopError(
      'The first invoice line must use the agreed partner rate and final billable quantity. Reload the linked shipment before saving.',
      409,
    );
  return { ...basis, quantity: String(quantity) };
}
export async function savePartnerShippingQuantity(
  tx: any,
  id: string,
  pidUser: string,
  pidInvoice: string,
  quantity: string,
) {
  const path = '$.invoiceMeasurements.' + JSON.stringify(pidInvoice);
  await tx.$executeRaw`UPDATE partner_service_jobs SET payload=JSON_SET(JSON_SET(payload,'$.invoiceMeasurements',COALESCE(JSON_EXTRACT(payload,'$.invoiceMeasurements'),JSON_OBJECT())),${path},${quantity}) WHERE orderReference=${id} AND pidUser=${pidUser} AND service='SHIPPING_ONLY'`;
}
