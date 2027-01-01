import {
  decimalUnits,
  WarehouseError,
  warehouseText,
  type WarehouseDocument,
} from './policy';
export type ExpectedProduct = {
  id: string;
  name: string;
  quantity: string;
  info: string;
};
export type SupplierParcel = {
  id: string;
  supplier: string;
  courier: string;
  tracking: string;
  items: Array<{ productId: string; quantity: string }>;
  dispatchedAt: string;
  recordedBy: string;
  warehouseReceived?: boolean;
};
/** Compare complete references only; never fuzzy-match or silently correct OCR digits. */
export function trackingKey(value: string) {
  return value
    .trim()
    .replace(/[\s-]+/g, '')
    .toUpperCase();
}
export function checkedTracking(value: unknown) {
  const tracking = warehouseText(value, 'the supplier tracking number', 160);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._\/-]{3,159}$/.test(tracking))
    throw new WarehouseError(
      'Enter a valid supplier tracking number (4–160 characters).',
      400,
    );
  return tracking;
}
export function cleanExpectedProducts(
  raw: unknown,
  makeId: () => string,
  previous: ExpectedProduct[] = [],
): ExpectedProduct[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > 100)
    throw new WarehouseError('Add between 1 and 100 expected products.', 400);
  const ids = new Set<string>();
  return raw.map((p) => {
    if (!p || typeof p !== 'object')
      throw new WarehouseError('Enter valid product details.', 400);
    if (p.id && !previous.some((old) => old.id === p.id))
      throw new WarehouseError(
        'Choose a product belonging to this request.',
        400,
      );
    const id = p.id || makeId();
    if (ids.has(id))
      throw new WarehouseError('Each product should appear once.', 400);
    ids.add(id);
    const quantity = String(p.quantity);
    decimalUnits(quantity, 6, false);
    return {
      id,
      name: warehouseText(p.name, 'the product name', 240),
      quantity,
      info: warehouseText(
        p.info || '',
        'sizes, colours or other specifications',
        2000,
        false,
      ),
    };
  });
}
export function validateParcel(
  parcel: SupplierParcel,
  products: ExpectedProduct[],
  parcels: SupplierParcel[],
  doc: WarehouseDocument,
) {
  if (!parcel.items.length || parcel.items.length > 100)
    throw new WarehouseError('Select the products in this parcel.', 400);
  if (
    parcels.some(
      (p) =>
        p.id !== parcel.id &&
        trackingKey(p.tracking) === trackingKey(parcel.tracking),
    )
  )
    throw new WarehouseError(
      'That tracking number already belongs to a parcel on this request. Edit that parcel instead.',
    );
  const seen = new Set<string>();
  for (const item of parcel.items) {
    const product = products.find((p) => p.id === item.productId);
    if (!product || seen.has(item.productId))
      throw new WarehouseError('Select each expected product once.', 400);
    seen.add(item.productId);
    let dispatched = decimalUnits(item.quantity, 6, false);
    for (const p of parcels)
      if (p.id !== parcel.id)
        for (const i of p.items)
          if (i.productId === item.productId)
            dispatched += decimalUnits(i.quantity);
    const rejected = doc.receipts
      .flatMap((r) => r.lines)
      .filter((l) => l.productId === item.productId)
      .reduce((sum, l) => {
        const rejected =
          decimalUnits(l.received) -
          decimalUnits(l.accepted) -
          decimalUnits(l.overage?.quantity || '0');
        return sum + (rejected > BigInt(0) ? rejected : BigInt(0));
      }, BigInt(0));
    if (dispatched > decimalUnits(product.quantity) + rejected)
      throw new WarehouseError(
        `Dispatched quantities exceed the expected quantity for ${product.name}.`,
      );
  }
}
/** Physical receipt balances, including private inspections and rejected goods. */
export function parcelArrivalBalances(
  doc: WarehouseDocument,
  parcel: SupplierParcel,
  excludeReceipt?: string,
) {
  const decimal = (value: bigint) => {
    const whole = value / BigInt(1000000),
      fraction = (value % BigInt(1000000))
        .toString()
        .padStart(6, '0')
        .replace(/0+$/, '');
    return whole.toString() + (fraction ? '.' + fraction : '');
  };
  return parcel.items.map((item) => {
    const received = doc.receipts
      .filter((r) => r.sourceId === parcel.id && r.id !== excludeReceipt)
      .flatMap((r) => r.lines)
      .filter((line) => line.productId === item.productId)
      .reduce((total, line) => total + decimalUnits(line.received), BigInt(0));
    const sent = decimalUnits(item.quantity),
      remaining = sent > received ? sent - received : BigInt(0);
    return {
      ...item,
      received: decimal(received),
      remaining: decimal(remaining),
      complete: remaining === BigInt(0),
    };
  });
}
function decimalQuantity(value: bigint) {
  const fraction = (value % BigInt(1000000))
    .toString()
    .padStart(6, '0')
    .replace(/0+$/, '');
  return (
    (value / BigInt(1000000)).toString() + (fraction ? '.' + fraction : '')
  );
}
export function parcelArrivalExcess(
  doc: WarehouseDocument,
  parcel: SupplierParcel,
  productId: string,
  received: string,
  excludeReceipt?: string,
) {
  const balance = parcelArrivalBalances(doc, parcel, excludeReceipt).find(
    (item) => item.productId === productId,
  );
  if (!balance)
    throw new WarehouseError(
      'Choose a product recorded in this supplier parcel.',
      400,
    );
  const previous = doc.receipts
    .find((r) => r.id === excludeReceipt)
    ?.lines.find((line) => line.productId === productId);
  const priorExpected = previous
    ? decimalUnits(previous.received) -
      decimalUnits(previous.overage?.quantity || '0')
    : BigInt(0);
  const remaining = decimalUnits(balance.remaining);
  const allowed = priorExpected > remaining ? priorExpected : remaining;
  const entered = decimalUnits(received, 6, false);
  return decimalQuantity(entered > allowed ? entered - allowed : BigInt(0));
}
export function parcelArrivalLine(
  doc: WarehouseDocument,
  parcel: SupplierParcel,
  productId: string,
  received: string,
  excludeReceipt?: string,
  confirmation?: { confirmed?: unknown; reason?: unknown },
) {
  const excess = parcelArrivalExcess(
    doc,
    parcel,
    productId,
    received,
    excludeReceipt,
  );
  if (decimalUnits(excess) === BigInt(0)) return undefined;
  if (confirmation?.confirmed !== true)
    throw new WarehouseError(
      'Received quantity exceeds the quantity recorded for this parcel. Confirm the extra quantity and give a reason before saving.',
    );
  return {
    quantity: excess,
    reason: warehouseText(
      confirmation.reason,
      'why the supplier sent extra units',
      1000,
    ),
  };
}
export function expectedReceiptProgress(doc: WarehouseDocument) {
  return (doc.expectedProducts || []).map((product) => {
    const sum = (values: string[]) =>
      values.reduce((n, v) => n + decimalUnits(v), BigInt(0));
    const lines = doc.receipts
      .flatMap((r) => r.lines)
      .filter((l) => l.productId === product.id);
    const expected = decimalUnits(product.quantity),
      received = sum(lines.map((l) => l.received)),
      passed = sum(lines.map((l) => l.accepted));
    const dispatched = sum(
      (doc.supplierParcels || [])
        .flatMap((p) => p.items)
        .filter((i) => i.productId === product.id)
        .map((i) => i.quantity),
    );
    const short = (total: bigint) =>
      decimalQuantity(expected > total ? expected - total : BigInt(0));
    return {
      id: product.id,
      name: product.name,
      expected: product.quantity,
      dispatched: decimalQuantity(dispatched),
      received: decimalQuantity(received),
      passed: decimalQuantity(passed),
      remaining: short(received),
      notDispatched: short(dispatched),
      inspectionShortfall: short(passed),
    };
  });
}
export function assertExpectedGoodsReceived(doc: WarehouseDocument) {
  if (!doc.expectedProducts?.length) return; // Historical receipts keep their existing workflow.
  if (!doc.supplierParcels?.length)
    throw new WarehouseError(
      'Record the supplier dispatches before completing the receipt check.',
    );
  for (const product of expectedReceiptProgress(doc)) {
    if (product.remaining !== '0')
      throw new WarehouseError(
        `Still waiting for ${product.remaining} ${product.name}: ${product.received} of ${product.expected} received.${product.notDispatched !== '0' ? ` Supplier dispatch details are missing for ${product.notDispatched} units.` : ''}`,
      );
    if (product.inspectionShortfall !== '0')
      throw new WarehouseError(
        `All ${product.expected} ${product.name} are received, but ${product.inspectionShortfall} units still need to pass inspection or be resolved.`,
      );
  }
  for (const parcel of doc.supplierParcels)
    for (const item of parcel.items) {
      const received = doc.receipts
        .filter((r) => r.sourceId === parcel.id)
        .flatMap((r) => r.lines)
        .filter((l) => l.productId === item.productId)
        .reduce((sum, l) => sum + decimalUnits(l.received), BigInt(0));
      if (received < decimalUnits(item.quantity))
        throw new WarehouseError(
          `Supplier parcel ${parcel.tracking} has not been fully received.`,
        );
    }
}
