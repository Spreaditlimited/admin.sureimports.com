import type { ExpectedProduct, SupplierParcel } from './parcels';
/** Shared warehouse policy: both apps use the same quantities, review and release rules. */
export type WarehouseKind = 'PROCUREMENT' | 'SHIPPING_ONLY';
export type WarehouseActor = {
  id: string;
  kind: 'CUSTOMER' | 'WAREHOUSE' | 'REVIEWER';
  superadmin?: boolean;
  canEdit?: boolean;
  scopes?: WarehouseKind[];
};
export type WarehouseLine = {
  overage?: { quantity: string; reason: string; by: string; at: string };
  id: string;
  productId: string;
  name: string;
  received: string;
  accepted: string;
  note: string;
};
export type ReceiptReview = {
  state: 'PENDING' | 'CONFIRMED' | 'FLAGGED' | 'OVERRIDDEN';
  revision: number;
  by?: string;
  at?: string;
  note?: string;
  agreement?: string;
};
export type WarehouseReceipt = {
  inspectionScope?: 'PRODUCT';
  id: string;
  createKey?: string;
  createFingerprint?: string;
  supplier: string;
  tracking: string;
  receivedAt: string;
  sourceId: string | null;
  lines: WarehouseLine[];
  photoIds: string[];
  revision: number;
  published: boolean;
  review: ReceiptReview;
};
export type Allocation = {
  receiptId: string;
  lineId: string;
  quantity: string;
};
export type FeeSettings = {
  revision: number;
  consolidationRmb: string | null;
  checkingRmb: string | null;
};
export type WarehouseCharge = {
  label: string;
  quantity: string;
  unitRmb: string;
};
export type FxSnapshot = { ngnPerRmb: string; rmbPerUsd: string };
export type DispatchQuote = {
  id: string;
  revision: number;
  lines: WarehouseCharge[];
  fx: FxSnapshot;
  totalRmb: string;
  totalNgn: string;
  totalUsd: string;
  issuedBy: string;
  issuedAt: string;
  acceptedBy?: string;
  acceptedAt?: string;
  invoiceId?: string;
  refundId?: string;
};
export type WarehouseDispatch = {
  id: string;
  method: 'AIR' | 'SEA' | 'EXTERNAL';
  planId: string | null;
  countryName?: string;
  arrivedAt?: string;
  arrivedBy?: string;
  releasedAt?: string;
  releasedBy?: string;
  releaseMethod?: 'PICKUP' | 'WAYBILL';
  releaseReference?: string;
  proposedCharges?: WarehouseCharge[];
  forwardingRmb?: string | null;
  arrangement?: 'REQUESTED' | 'SPLIT' | 'EXTERNAL';
  arrangementNote?: string;
  allocations: Allocation[];
  measurement: string;
  unit: 'KG' | 'CBM';
  state:
    | 'DRAFT'
    | 'QUOTED'
    | 'ACCEPTED'
    | 'CHANGE_PENDING'
    | 'DISPATCHED'
    | 'CANCELLED';
  quote: DispatchQuote | null;
  shipper: string;
  destination: string;
  tracking: string;
  dispatchedAt: string | null;
  dispatchedBy: string | null;
  note: string;
};
export type WarehouseDocument = {
  version: 1;
  publicRequestFingerprint?: string;
  expectedProducts?: ExpectedProduct[];
  supplierParcels?: SupplierParcel[];
  intake?: {
    preference: 'MIXED' | 'EXTERNAL';
    note: string;
    createdAt?: string;
  };
  receipts: WarehouseReceipt[];
  dispatches: WarehouseDispatch[];
  completedReceiptCheck?: {
    by: string;
    at: string;
    note: string;
    receiptVersions: Record<string, number>;
  };
  requests: Array<{
    kind?: 'PARCEL_ISSUE';
    tracking?: string;
    resolutionNote?: string;
    id: string;
    by: string;
    at: string;
    text: string;
    resolvedAt?: string;
    resolvedBy?: string;
  }>;
};
export class WarehouseError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export function warehouseText(
  value: unknown,
  label: string,
  max = 2000,
  required = true,
) {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (required && !value.trim()) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    throw new WarehouseError(`Enter ${label} within ${max} characters.`, 400);
  return value.trim();
}
export function decimalUnits(value: unknown, scale = 6, zero = true): bigint {
  if (
    typeof value !== 'string' ||
    !new RegExp(`^\\d{1,9}(?:\\.\\d{1,${scale}})?$`).test(value.trim())
  )
    throw new WarehouseError('Enter a valid positive decimal number.', 400);
  const [whole, fraction = ''] = value.trim().split('.');
  const units =
    BigInt(whole) * BigInt(10) ** BigInt(scale) +
    BigInt(fraction.padEnd(scale, '0'));
  if (!zero && units === BigInt(0))
    throw new WarehouseError('Enter an amount greater than zero.', 400);
  return units;
}
export function warehouseMoney(cents: bigint) {
  return `${cents / BigInt(100)}.${String(cents % BigInt(100)).padStart(2, '0')}`;
}
function roundDivide(n: bigint, d: bigint) {
  return (n + d / BigInt(2)) / d;
}
export function quoteAmounts(lines: WarehouseCharge[], fx: FxSnapshot) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 30)
    throw new WarehouseError('Add between 1 and 30 itemised charges.', 400);
  const ngn = decimalUnits(fx.ngnPerRmb, 6, false),
    usd = decimalUnits(fx.rmbPerUsd, 6, false);
  let scaled = BigInt(0);
  for (const line of lines) {
    warehouseText(line.label, 'a charge description', 240);
    scaled +=
      decimalUnits(line.quantity, 6, false) * decimalUnits(line.unitRmb, 4);
  }
  // Quantity 6dp × RMB 4dp = RMB 10dp; round only at the currency total.
  return {
    totalRmb: warehouseMoney(roundDivide(scaled, BigInt(100000000))),
    totalNgn: warehouseMoney(
      roundDivide(scaled * ngn, BigInt(100000000000000)),
    ),
    totalUsd: warehouseMoney(roundDivide(scaled, usd * BigInt(100))),
  };
}
export function emptyWarehouseDocument(): WarehouseDocument {
  return { version: 1, receipts: [], dispatches: [], requests: [] };
}
export function receiptApproved(receipt: WarehouseReceipt) {
  return (
    receipt.published &&
    receipt.review.revision === receipt.revision &&
    ['CONFIRMED', 'OVERRIDDEN'].includes(receipt.review.state)
  );
}
export function resetReceiptReview(receipt: WarehouseReceipt) {
  receipt.revision++;
  receipt.published = false;
  receipt.review = { state: 'PENDING', revision: receipt.revision };
}
export function checkAllocations(
  doc: WarehouseDocument,
  candidate: WarehouseDispatch,
  requireConfirmation = false,
) {
  if (!candidate.allocations.length || candidate.allocations.length > 300)
    throw new WarehouseError('Choose the goods for this dispatch.');
  const seen = new Set<string>();
  for (const allocation of candidate.allocations) {
    const key = allocation.receiptId + ':' + allocation.lineId;
    if (seen.has(key))
      throw new WarehouseError('Choose each received item only once.');
    seen.add(key);
    const receipt = doc.receipts.find((r) => r.id === allocation.receiptId),
      line = receipt?.lines.find((l) => l.id === allocation.lineId);
    if (!receipt || !line)
      throw new WarehouseError('This received item is unavailable.');
    if (requireConfirmation && !receiptApproved(receipt))
      throw new WarehouseError(
        'Customer confirmation is required for every received item in this dispatch.',
      );
    let allocated = decimalUnits(allocation.quantity, 6, false);
    for (const dispatch of doc.dispatches) {
      if (dispatch.id === candidate.id || dispatch.state === 'CANCELLED')
        continue;
      for (const other of dispatch.allocations)
        if (
          other.receiptId === allocation.receiptId &&
          other.lineId === allocation.lineId
        )
          allocated += decimalUnits(other.quantity);
    }
    if (allocated > decimalUnits(line.accepted))
      throw new WarehouseError(
        'The allocated quantity exceeds the accepted goods available.',
      );
  }
}
export function assertReceiptEditable(doc: WarehouseDocument, id: string) {
  if (
    doc.dispatches.some(
      (d) =>
        d.state === 'DISPATCHED' &&
        d.allocations.some((a) => a.receiptId === id),
    )
  )
    throw new WarehouseError(
      'Dispatched goods are locked. Record a separate correction or replacement receipt.',
    );
}
export function assertDispatchReady(
  doc: WarehouseDocument,
  dispatch: WarehouseDispatch,
  invoiceSettled: boolean,
  paymentRequired = true,
) {
  if (
    !doc.completedReceiptCheck ||
    Object.keys(doc.completedReceiptCheck.receiptVersions).length !==
      doc.receipts.length ||
    doc.receipts.some(
      (r) =>
        doc.completedReceiptCheck!.receiptVersions[r.id] !== r.revision ||
        !receiptApproved(r),
    )
  )
    throw new WarehouseError(
      'The warehouse must confirm all goods have arrived and all receipt reviews are complete before dispatch.',
    );
  if (dispatch.state !== 'ACCEPTED' || !dispatch.quote?.acceptedAt)
    throw new WarehouseError(
      'The customer must accept the dispatch and charges first.',
    );
  if (doc.requests.some((r) => !r.resolvedAt))
    throw new WarehouseError(
      'Resolve the customer’s shipping change request before dispatch.',
    );
  checkAllocations(doc, dispatch, true);
  decimalUnits(dispatch.measurement, 6, false);
  if (!dispatch.tracking.trim())
    throw new WarehouseError('Record the tracking or handover reference.');
  if (
    dispatch.method === 'EXTERNAL' &&
    (!dispatch.shipper.trim() || !dispatch.destination.trim())
  )
    throw new WarehouseError(
      'Record the nominated shipper and handover address.',
    );
  if (
    paymentRequired &&
    decimalUnits(dispatch.quote.totalRmb, 2) > BigInt(0) &&
    !invoiceSettled
  )
    throw new WarehouseError(
      'The linked invoice must be settled before dispatch.',
    );
}
export function feeLines(settings: FeeSettings, forwardingRmb?: string | null) {
  if (settings.consolidationRmb === null || settings.checkingRmb === null)
    throw new WarehouseError(
      'Outside-shipper fees are not configured. Ask a reviewer to prepare an itemised quote.',
    );
  if (forwardingRmb === undefined || forwardingRmb === null)
    throw new WarehouseError(
      'The warehouse manager must record the actual forwarding cost for this dispatch first.',
    );
  decimalUnits(forwardingRmb, 4);
  return [
    {
      label: 'Consolidation for nominated shipper',
      quantity: '1',
      unitRmb: settings.consolidationRmb!,
    },
    {
      label: 'Goods checks for nominated shipper',
      quantity: '1',
      unitRmb: settings.checkingRmb!,
    },
    {
      label: 'Forwarding to nominated shipper',
      quantity: '1',
      unitRmb: forwardingRmb,
    },
  ];
}

export function hasUndispatchedGoods(doc: WarehouseDocument) {
  return doc.receipts.some((r) =>
    r.lines.some((line) => {
      const shipped = doc.dispatches
        .filter((d) => d.state === 'DISPATCHED')
        .flatMap((d) => d.allocations)
        .filter((a) => a.receiptId === r.id && a.lineId === line.id)
        .reduce((sum, a) => sum + decimalUnits(a.quantity), BigInt(0));
      return decimalUnits(line.accepted) > shipped;
    }),
  );
}

export function availableWarehouseQuantity(
  dispatches: WarehouseDispatch[],
  receiptId: string,
  lineId: string,
  accepted: string,
) {
  const reserved = dispatches
    .filter((d) => d.state !== 'CANCELLED')
    .flatMap((d) => d.allocations)
    .filter((a) => a.receiptId === receiptId && a.lineId === lineId)
    .reduce((n, a) => n + decimalUnits(a.quantity), BigInt(0));
  const value = decimalUnits(accepted) - reserved;
  if (value <= BigInt(0)) return '0';
  return `${value / BigInt(1000000)}.${String(value % BigInt(1000000)).padStart(6, '0')}`.replace(
    /\.?0+$/,
    '',
  );
}

export function paymentRequiredBeforeChinaDispatch(
  kind: WarehouseKind,
  country: string | undefined,
  method: WarehouseDispatch['method'],
) {
  if (method === 'EXTERNAL') return true;
  if (kind === 'PROCUREMENT') return false;
  return country?.trim().toLowerCase() !== 'nigeria';
}
