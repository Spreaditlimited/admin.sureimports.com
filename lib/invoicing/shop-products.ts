import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { soldWarranty } from "@/lib/warranty/snapshot.mjs";

type Tx = Prisma.TransactionClient;
export class InvoiceShopError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export type InvoiceShopSnapshot = {
  pidProduct: string;
  productName: string;
  productImage: string;
  productCategory: string;
  condition: string;
  warrantySnapshot: ReturnType<typeof soldWarranty>;
  catalogUnitMinor: number;
  unitMinor: number;
};
export const hasShopLines = (items: Array<{ shopProductId?: string | null }>) =>
  items.some((i) => Boolean(i?.shopProductId));
const minor = (value: unknown) => {
  const n = Number(value);
  const result = Math.round(n * 100);
  if (
    !Number.isFinite(n) ||
    n < 0 ||
    !Number.isSafeInteger(result) ||
    Math.abs(n * 100 - result) > 0.00001
  )
    throw new InvoiceShopError(
      "Use a valid price with no more than two decimal places.",
    );
  return result;
};
export function assertShopInvoiceAmounts(
  items: Array<{ shopProductId?: string | null; lineTotal: string }>,
  discount: unknown,
  tax: unknown,
) {
  if (!hasShopLines(items)) return;
  const subtotal = items.reduce((sum, item) => sum + minor(item.lineTotal), 0),
    d = minor(discount),
    t = minor(tax);
  if (
    d > subtotal ||
    subtotal - d + t <= 0 ||
    !Number.isSafeInteger(subtotal - d + t)
  )
    throw new InvoiceShopError(
      "Check the discount, tax and total for this shop invoice.",
    );
}
export async function prepareInvoiceItems(
  tx: Tx,
  input: unknown,
  currency: string,
  linked: boolean,
  existing: any[] = [],
) {
  if (!Array.isArray(input) || !input.length || input.length > 100)
    throw new InvoiceShopError("Add between 1 and 100 invoice items.");
  if (
    input.some(
      (item) => !item || typeof item !== "object" || Array.isArray(item),
    )
  )
    throw new InvoiceShopError("Check the invoice items.");
  const ids = input
    .map((i) => String(i.shopProductId || "").trim())
    .filter(Boolean);
  if (ids.length && (currency !== "NGN" || linked))
    throw new InvoiceShopError(
      "Shop products need a Naira invoice without another linked service or quotation.",
    );
  if (new Set(ids).size !== ids.length)
    throw new InvoiceShopError(
      "Add each shop product once and adjust its quantity.",
    );
  const products = ids.length
    ? await tx.store.findMany({
        where: { pidProduct: { in: ids } },
        select: {
          pidProduct: true,
          productName: true,
          productCategory: true,
          productImage: true,
          productCondition: true,
          warrantyPeriod: true,
          productVisibility: true,
          productStatus: true,
          productPrice: true,
          productMOQ: true,
          xStatus: true,
        },
      })
    : [];
  const used = new Set<string>();
  return input.map((item, index) => {
    const previous = existing.find(
      (x) => x.pidInvoiceItem === item.pidInvoiceItem,
    );
    if (item.pidInvoiceItem && !previous)
      throw new InvoiceShopError(
        "An invoice item could not be matched. Refresh before saving.",
      );
    const pidInvoiceItem = previous?.pidInvoiceItem || `IVI-${randomUUID()}`;
    if (used.has(pidInvoiceItem))
      throw new InvoiceShopError("An invoice item was repeated.");
    used.add(pidInvoiceItem);
    const description = String(item.description || "").trim(),
      quantity = Number(item.quantity),
      unitMinor = minor(item.unitPrice);
    if (
      !description ||
      description.length > 3000 ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      Math.abs(quantity * 100 - Math.round(quantity * 100)) > 0.00001
    )
      throw new InvoiceShopError(
        `Check the description and quantity on item ${index + 1}.`,
      );
    const shopProductId = String(item.shopProductId || "").trim() || null;
    let shopSnapshot: InvoiceShopSnapshot | null = null;
    if (shopProductId) {
      if (!Number.isSafeInteger(quantity) || quantity > 999 || unitMinor <= 0)
        throw new InvoiceShopError(
          "Shop quantities must be whole numbers from 1 to 999, with a positive unit price.",
        );
      const product = products.find((p) => p.pidProduct === shopProductId);
      if (previous?.shopProductId === shopProductId && previous.shopSnapshot) {
        shopSnapshot = {
          ...(previous.shopSnapshot as InvoiceShopSnapshot),
          unitMinor,
        };
      } else {
        if (
          !product?.productVisibility ||
          (product.productStatus &&
            product.productStatus.toLowerCase() !== "available") ||
          product.xStatus === "deleted"
        )
          throw new InvoiceShopError(
            "This shop product is not currently available. Select another product.",
            409,
          );
        if (quantity < Math.max(1, Math.ceil(product.productMOQ || 1)))
          throw new InvoiceShopError(
            `Minimum quantity for ${product.productName} is ${Math.ceil(product.productMOQ || 1)}.`,
          );
        const catalogUnitMinor = minor(product.productPrice);
        if (catalogUnitMinor <= 0)
          throw new InvoiceShopError(
            "This product needs a valid shop price before it can be invoiced.",
          );
        shopSnapshot = {
          pidProduct: shopProductId,
          productName: (product.productName || description).replace(
            /\brefurbished\b/gi,
            "Pre-owned",
          ),
          productImage: product.productImage || "",
          productCategory: product.productCategory || "",
          condition: product.productCondition || "",
          warrantySnapshot: soldWarranty(
            product.productCategory,
            product.productCondition,
            product.warrantyPeriod,
          ),
          catalogUnitMinor,
          unitMinor,
        };
      }
    }
    const lineMinor = Math.round(unitMinor * quantity);
    if (!Number.isSafeInteger(lineMinor))
      throw new InvoiceShopError("Invoice amount is too large.");
    return {
      pidInvoiceItem,
      lineNo: index + 1,
      description,
      quantity: quantity.toFixed(2),
      unitPrice: (unitMinor / 100).toFixed(2),
      lineTotal: (lineMinor / 100).toFixed(2),
      shopProductId,
      shopSnapshot: shopSnapshot
        ? (shopSnapshot as unknown as Prisma.InputJsonValue)
        : undefined,
    };
  });
}
/** Called inside the same locked transaction as the invoice payment. Never writes payments/debits. */
export async function fulfilPaidInvoiceShopItems(tx: Tx, pidInvoice: string) {
  const invoice = await tx.invoices.findUniqueOrThrow({
    where: { pidInvoice },
    include: { items: true, payments: true },
  });
  const linked = invoice.items.filter((i) => i.shopProductId);
  if (!linked.length) return [];
  if (invoice.status !== "PAID") return [];
  const total = minor(invoice.grandTotal),
    paid = minor(invoice.amountPaid);
  if (
    invoice.currency !== "NGN" ||
    total <= 0 ||
    paid !== total ||
    minor(invoice.balanceDue) !== 0 ||
    invoice.payments.some((p) => p.currency !== "NGN") ||
    invoice.payments.reduce((sum, p) => sum + minor(p.amount), 0) !== total
  )
    throw new InvoiceShopError(
      "The invoice payment needs reconciliation before shop fulfilment.",
      409,
    );
  await tx.invoice_shop_orders.upsert({
    where: { pidInvoice },
    create: {
      pidInvoice,
      pidUser: invoice.pidUser,
      customerName: invoice.customerContactName || invoice.customerName,
      email: invoice.customerEmail,
      whatsappNumber: invoice.customerPhone,
      shippingAddress: invoice.customerAddress,
    },
    update: {},
  });
  const sales = [];
  for (const item of linked) {
    const snapshot = item.shopSnapshot as unknown as InvoiceShopSnapshot;
    if (
      !snapshot ||
      snapshot.pidProduct !== item.shopProductId ||
      !Number.isSafeInteger(Number(item.quantity)) ||
      Number(item.quantity) < 1
    )
      throw new InvoiceShopError(
        "The saved shop product needs review before fulfilment.",
        409,
      );
    const pidStore = `SALE_INV_${item.pidInvoiceItem}`;
    const sale = await tx.store_sales.upsert({
      where: { pidStore },
      create: {
        pidStore,
        pidProduct: item.shopProductId!,
        pidUser: invoice.pidUser,
        product_name: item.description,
        unit_price: String(item.unitPrice),
        total_price: String(item.lineTotal),
        quantity: String(Number(item.quantity)),
        status: "PAID",
        ext1: invoice.pidInvoice,
        ext2: "INVOICE_PAID",
      },
      update: {},
    });
    if (
      sale.pidUser !== invoice.pidUser ||
      sale.pidProduct !== item.shopProductId ||
      sale.ext1 !== pidInvoice
    )
      throw new InvoiceShopError(
        "Existing shop order linkage needs review.",
        409,
      );
    await tx.invoice_items.update({
      where: { pidInvoiceItem: item.pidInvoiceItem },
      data: { shopSaleId: sale.pidStore },
    });
    sales.push(sale.pidStore);
  }
  return sales;
}
