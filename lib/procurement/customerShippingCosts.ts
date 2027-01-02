/** Public order-cost projection: never expose buyer funding or the buyer's fee. */
export type CustomerShippingCosts = {
  deliveries: {
    description: string;
    products: string[];
    amount: string;
    currency: string;
  }[];
  extras: { reason: string; amountRmb: string }[];
  extraRmb: string;
};
export function customerShippingCosts(
  data: unknown,
): CustomerShippingCosts | null {
  const doc = (typeof data === "string" ? JSON.parse(data) : data) as {
    warehouseVerified?: unknown;
    shippingFinalization?: { mode: string; extraRmb: string };
    currentVersion: number;
    source: { id: string; name: string }[];
    budgets: {
      version: number;
      approvedAt?: string;
      draft: {
        domestic: {
          supplier: string;
          amount: string;
          currency: string;
          productIds?: string[];
        }[];
      };
    }[];
    measurements?: { extraCharges?: { reason: string; amountRmb: string }[] };
  } | null;
  if (!doc?.warehouseVerified || doc.shippingFinalization?.mode !== "STANDARD")
    return null;
  const budget = doc.budgets.find(
    (b) => b.version === doc.currentVersion && b.approvedAt,
  );
  if (!budget) throw new Error("Confirmed purchasing costs are unavailable.");
  if (!/^\d+\.\d{2}$/.test(doc.shippingFinalization.extraRmb))
    throw new Error("Invalid confirmed additional charges.");
  return {
    deliveries: budget.draft.domestic.map((c) => ({
      description: c.supplier,
      amount: c.amount,
      currency: c.currency === "CNY" ? "RMB" : "USD",
      products: (c.productIds || []).map(
        (id) => doc.source.find((p) => p.id === id)?.name || "Ordered product",
      ),
    })),
    extras: (doc.measurements?.extraCharges || []).map((c) => ({
      reason: c.reason,
      amountRmb: c.amountRmb,
    })),
    extraRmb: doc.shippingFinalization.extraRmb,
  };
}
