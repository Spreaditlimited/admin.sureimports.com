export type CostCurrency = "CNY" | "USD";
export type ProductSnapshot = {
  id: string;
  name: string;
  link: string | null;
  info: string;
  quantity: string;
  estimatedUnit: string | null;
  currency: string;
};
export type CostLine = {
  productId: string;
  unitPrice: string;
  currency: CostCurrency;
};
export type DomesticCharge = {
  id: string;
  supplier: string;
  productIds?: string[];
  amount: string;
  currency: CostCurrency;
};
export type CostDraft = {
  lines: CostLine[];
  domestic: DomesticCharge[];
  note: string;
};
export type Budget = {
  version: number;
  draft: CostDraft;
  cnyPerUsd: string;
  productsRmb: string;
  domesticRmb: string;
  buyerFeeRmb: string;
  totalRmb: string;
  submittedBy: string;
  submittedAt: string;
  approvedBy?: string;
  approvedAt?: string;
  reviewNote?: string;
};
export type ShipmentItem = { productId: string; quantity: string };
export type Receipt = {
  received: string;
  accepted: string;
  issue: string;
  resolved: boolean;
  resolution: string;
  checkedBy: string;
  checkedAt: string;
};
export type SupplierShipment = {
  id: string;
  supplier: string;
  courier: string;
  tracking: string;
  noTrackingReason: string;
  dispatchedAt: string;
  items: ShipmentItem[];
  receipts: Record<string, Receipt>;
};
export type Measurements = {
  weightKg: string;
  cbm: string;
  billable: string;
  note: string;
  recordedBy: string;
  recordedAt: string;
  extraCharges?: { id: string; reason: string; amountRmb: string }[];
};
export type OperationsDoc = {
  version: 1;
  source: ProductSnapshot[];
  original: {
    domesticEstimateUsd: string;
    shippingEstimateUsd: string | null;
    totalEstimateUsd: string | null;
    currency: string;
    recordedAt: string;
  };
  draft: CostDraft;
  changeRequest?: { by: string; at: string; note: string } | null;
  budgets: Budget[];
  currentVersion: number;
  budgetState: "DRAFT" | "SUBMITTED" | "CHANGES_REQUESTED" | "APPROVED";
  shipments: SupplierShipment[];
  measurements: Measurements | null;
  warehouseVerified: { by: string; at: string; note: string } | null;
  shippingFinalization?: {
    mode: "STANDARD" | "WAREHOUSE";
    at: string;
    extraRmb: string;
  };
  billableUnit: "KG" | "CBM";
  deviceOnly: boolean;
  mixedDevices: boolean;
};
export class OperationsError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
/** Decimal arithmetic: quantities 6dp, input money 4dp, FX 6dp, final money 2dp. */
export function units(value: unknown, scale: number, allowZero = true): bigint {
  if (typeof value !== "string" && typeof value !== "number")
    throw new OperationsError("Enter a valid number.", 400);
  const s = String(value).trim();
  if (!new RegExp(`^\\d{1,10}(?:\\.\\d{1,${scale}})?$`).test(s))
    throw new OperationsError(
      `Use a positive number with at most ${scale} decimal places.`,
      400,
    );
  const [whole, fraction = ""] = s.split(".");
  const n =
    BigInt(whole) * BigInt("10") ** BigInt(scale) +
    BigInt(fraction.padEnd(scale, "0"));
  if (!allowZero && n === BigInt("0"))
    throw new OperationsError("This amount must be greater than zero.", 400);
  return n;
}
export function rounded(n: bigint, d: bigint) {
  return (n + d / BigInt("2")) / d;
}
export function money(cents: bigint) {
  const sign = cents < BigInt("0") ? "-" : "";
  const n = cents < BigInt("0") ? -cents : cents;
  return `${sign}${n / BigInt("100")}.${String(n % BigInt("100")).padStart(2, "0")}`;
}
export function text(value: unknown, max: number, required = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (required && !value.trim())
  )
    throw new OperationsError(
      `Enter ${required ? "the required " : ""}details within ${max} characters.`,
      400,
    );
  return value.trim();
}
export function currency(value: unknown): CostCurrency {
  if (value !== "USD" && value !== "CNY")
    throw new OperationsError("Use RMB or USD for actual costs.", 400);
  return value;
}
export function calculateBudget(
  source: ProductSnapshot[],
  draft: CostDraft,
  rate: string,
) {
  const fx = units(rate, 6, false);
  if (fx > BigInt("100000000"))
    throw new OperationsError("The system RMB/USD rate needs checking.", 503);
  if (
    !Array.isArray(draft.lines) ||
    draft.lines.length !== source.length ||
    !source.length
  )
    throw new OperationsError(
      "Confirm the actual price for every ordered product.",
      400,
    );
  if (
    !Array.isArray(draft.domestic) ||
    !draft.domestic.length ||
    draft.domestic.length > 200
  )
    throw new OperationsError(
      "Record domestic transport, including an explicit zero for free delivery.",
      400,
    );
  const seen = new Set<string>();
  let products = BigInt("0"),
    domestic = BigInt("0");
  for (const line of draft.lines) {
    const product = source.find((p) => p.id === line.productId);
    if (!product || seen.has(line.productId))
      throw new OperationsError(
        "Each ordered product must appear exactly once.",
        400,
      );
    seen.add(line.productId);
    const rate = currency(line.currency) === "USD" ? fx : BigInt("1000000");
    products += rounded(
      units(line.unitPrice, 4) * units(product.quantity, 6, false) * rate,
      BigInt("100000000000000"),
    );
  }
  const chargeIds = new Set<string>();
  for (const charge of draft.domestic) {
    text(charge.id, 80, true);
    if (chargeIds.has(charge.id))
      throw new OperationsError(
        "Remove duplicate domestic transport charges.",
        400,
      );
    chargeIds.add(charge.id);
    text(charge.supplier, 160, true);
    if (
      charge.productIds !== undefined &&
      (!Array.isArray(charge.productIds) ||
        !charge.productIds.length ||
        new Set(charge.productIds).size !== charge.productIds.length ||
        charge.productIds.some((id) => !source.some((p) => p.id === id)))
    )
      throw new OperationsError(
        "Select the ordered products covered by each delivery charge.",
        400,
      );
    domestic += rounded(
      units(charge.amount, 4) *
        (currency(charge.currency) === "USD" ? fx : BigInt("1000000")),
      BigInt("100000000"),
    );
  }
  if (
    draft.domestic.some((c) => c.productIds !== undefined) &&
    source.some(
      (p) => !draft.domestic.some((c) => c.productIds?.includes(p.id)),
    )
  )
    throw new OperationsError(
      "Record delivery charges for every product, including zero for free delivery.",
      400,
    );
  text(draft.note, 2000);
  const fee = rounded(products * BigInt("5"), BigInt("100")),
    total = products + domestic + fee;
  if (total > BigInt("999999999999") || total === BigInt("0"))
    throw new OperationsError("Check the total purchasing amount.", 400);
  return {
    productsRmb: money(products),
    domesticRmb: money(domestic),
    buyerFeeRmb: money(fee),
    totalRmb: money(total),
  };
}
/** Compare like-for-like supplier costs in RMB; excludes buyer fees and international shipping. */
export function compareCustomerCosts(
  source: ProductSnapshot[],
  domesticEstimateUsd: string,
  draft: CostDraft,
  rate: string,
) {
  const actual = calculateBudget(source, draft, rate);
  const fx = units(rate, 6, false);
  let estimatedProducts = BigInt("0");
  const products = source.map((product) => {
    const originalCurrency =
      product.currency === "RMB" ? "CNY" : product.currency;
    const line = draft.lines.find((item) => item.productId === product.id)!;
    const quantity = units(product.quantity, 6, false);
    const convert = (amount: string, costCurrency: string) =>
      rounded(
        units(amount, 4) *
          quantity *
          (currency(costCurrency) === "USD" ? fx : BigInt("1000000")),
        BigInt("100000000000000"),
      );
    if (product.estimatedUnit === null)
      throw new OperationsError(
        "The customer’s original product price is unavailable.",
        400,
      );
    const estimated = convert(product.estimatedUnit, originalCurrency);
    const confirmed = convert(line.unitPrice, line.currency);
    estimatedProducts += estimated;
    return {
      productId: product.id,
      name: product.name,
      estimatedRmb: money(estimated),
      actualRmb: money(confirmed),
      differenceRmb: money(confirmed - estimated),
    };
  });
  const estimatedDomestic = rounded(
    units(domesticEstimateUsd, 4) * fx,
    BigInt("100000000"),
  );
  const actualProducts = units(actual.productsRmb, 2);
  const actualDomestic = units(actual.domesticRmb, 2);
  const row = (estimated: bigint, confirmed: bigint) => ({
    estimatedRmb: money(estimated),
    actualRmb: money(confirmed),
    differenceRmb: money(confirmed - estimated),
  });
  return {
    products,
    productTotal: row(estimatedProducts, actualProducts),
    domestic: row(estimatedDomestic, actualDomestic),
    total: row(
      estimatedProducts + estimatedDomestic,
      actualProducts + actualDomestic,
    ),
  };
}
export function budgetFor(doc: OperationsDoc) {
  return doc.budgets.find((b) => b.version === doc.currentVersion) || null;
}
export function receiptTotals(doc: OperationsDoc) {
  return doc.source.map((product) => {
    let expected = BigInt("0"),
      received = BigInt("0"),
      accepted = BigInt("0"),
      rejected = BigInt("0");
    for (const shipment of doc.shipments)
      for (const item of shipment.items.filter(
        (i) => i.productId === product.id,
      )) {
        expected += units(item.quantity, 6);
        const receipt = shipment.receipts[product.id];
        if (receipt) {
          received += units(receipt.received, 6);
          accepted += units(receipt.accepted, 6);
          rejected +=
            (units(item.quantity, 6) > units(receipt.received, 6)
              ? units(item.quantity, 6)
              : units(receipt.received, 6)) - units(receipt.accepted, 6);
        }
      }
    return {
      productId: product.id,
      ordered: units(product.quantity, 6),
      expected,
      received,
      accepted,
      rejected,
    };
  });
}
export function fundingState(doc: OperationsDoc, netCents: bigint) {
  const b = budgetFor(doc);
  if (doc.budgetState !== "APPROVED" || !b) return "AWAITING_BUDGET";
  const due = units(b.totalRmb, 2) - netCents;
  return due > BigInt("0")
    ? "AWAITING_FUNDS"
    : due < BigInt("0")
      ? "RETURN_DUE"
      : "FUNDED";
}
export function canChangeBuyer(doc: OperationsDoc | null, fundedCount: number) {
  return (
    !fundedCount &&
    (!doc ||
      (!doc.shipments.length &&
        !["APPROVED", "SUBMITTED"].includes(doc.budgetState)))
  );
}
export function assertWarehouseReady(doc: OperationsDoc, netCents: bigint) {
  if (fundingState(doc, netCents) !== "FUNDED")
    throw new OperationsError(
      "Approve and reconcile the complete buyer funding before final warehouse confirmation.",
    );
  if (!doc.shipments.length)
    throw new OperationsError(
      "Record supplier dispatches and their warehouse receipts first.",
    );
  if (
    doc.shipments.some(
      (s) =>
        s.items.some((i) => !s.receipts[i.productId]) ||
        Object.values(s.receipts).some((r) => r.issue && !r.resolved),
    )
  )
    throw new OperationsError(
      "Every shipment needs a receipt check and all issues must be resolved.",
    );
  for (const total of receiptTotals(doc))
    if (total.accepted !== total.ordered)
      throw new OperationsError(
        "The warehouse must confirm the full ordered quantity of every product, matching the specifications.",
      );
  if (!doc.measurements)
    throw new OperationsError("Record the final packed measurements first.");
  const full = units(
      doc.billableUnit === "CBM"
        ? doc.measurements.cbm
        : doc.measurements.weightKg,
      6,
      false,
    ),
    billable = units(doc.measurements.billable, 6);
  if (
    doc.deviceOnly
      ? billable !== BigInt("0")
      : billable === BigInt("0") || billable > full
  )
    throw new OperationsError("Check the billable shipping measurement.");
}

/** A line is a complete delivery charge, never a per-unit amount. */
export function initialDomesticCharges(
  source: Pick<ProductSnapshot, "id" | "name">[],
): DomesticCharge[] {
  return source.map((p, i) => ({
    id: `product-delivery-${i + 1}`,
    supplier: p.name.slice(0, 160),
    productIds: [p.id],
    amount: "",
    currency: "CNY",
  }));
}
export function cleanExtraCharges(
  input: unknown,
): NonNullable<Measurements["extraCharges"]> {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 50)
    throw new OperationsError("Use at most 50 additional charges.", 400);
  const ids = new Set<string>();
  return input.map((raw) => {
    if (!raw || typeof raw !== "object")
      throw new OperationsError("Check the additional charge.", 400);
    const id = text(raw.id, 80, true);
    if (ids.has(id))
      throw new OperationsError("Remove duplicate additional charges.", 400);
    ids.add(id);
    const amount = units(raw.amountRmb, 2, false);
    if (amount > BigInt("9999999999"))
      throw new OperationsError("Check the additional charge amount.", 400);
    return {
      id,
      reason: text(raw.reason, 400, true),
      amountRmb: money(amount),
    };
  });
}
export function extraChargesTotal(
  charges: NonNullable<Measurements["extraCharges"]>,
) {
  return money(
    charges.reduce((total, c) => total + units(c.amountRmb, 2), BigInt(0)),
  );
}
