export const paymentPeriods = [
  "all",
  "today",
  "7d",
  "30d",
  "60d",
  "90d",
  "ytd",
  "custom",
] as const;
export type PaymentPeriod = (typeof paymentPeriods)[number];
export type VolumePeriod = "all" | "7d" | "30d" | "60d" | "90d" | "ytd";
export const volumePeriods: VolumePeriod[] = [
  "7d",
  "30d",
  "60d",
  "90d",
  "ytd",
  "all",
];
export const paymentPeriodLabels: Record<PaymentPeriod, string> = {
  all: "All time",
  today: "Today",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "60d": "Last 60 days",
  "90d": "Last 90 days",
  ytd: "Year to date",
  custom: "Custom range",
};
export type PaymentRange = { from: Date | null; to: Date | null };
const day = 86400000,
  watOffset = 3600000;
export function isPaymentPeriod(value: string): value is PaymentPeriod {
  return (paymentPeriods as readonly string[]).includes(value);
}
function watDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("Choose valid start and end dates.");
  const date = new Date(value + "T00:00:00+01:00");
  if (
    !Number.isFinite(date.getTime()) ||
    new Date(date.getTime() + watOffset).toISOString().slice(0, 10) !== value
  )
    throw new Error("Choose valid start and end dates.");
  return date;
}
/** Rolling day ranges; calendar dates and year boundaries use Nigeria (WAT). End is exclusive. */
export function paymentRange(
  period: PaymentPeriod,
  now = new Date(),
  start?: string | null,
  end?: string | null,
): PaymentRange {
  if (!isPaymentPeriod(period))
    throw new Error("Choose a valid payment period.");
  const local = new Date(now.getTime() + watOffset);
  if (period === "all") return { from: null, to: null };
  if (period === "custom") {
    if (!start || !end) throw new Error("Choose both start and end dates.");
    const from = watDate(start),
      last = watDate(end);
    if (last < from)
      throw new Error("End date must be on or after start date.");
    return { from, to: new Date(last.getTime() + day) };
  }
  if (period === "today")
    return { from: watDate(local.toISOString().slice(0, 10)), to: now };
  if (period === "ytd")
    return { from: watDate(local.getUTCFullYear() + "-01-01"), to: now };
  return {
    from: new Date(now.getTime() - Number(period.slice(0, -1)) * day),
    to: now,
  };
}
export function normalizedPaymentStatus(value: string | null | undefined) {
  const s = String(value || "")
    .trim()
    .toUpperCase();
  if (["PAID", "SUCCESS", "SUCCESSFUL", "COMPLETED"].includes(s))
    return "COMPLETED";
  if (s === "CANCELED") return "CANCELLED";
  if (
    [
      "FAILED",
      "REFUNDED",
      "REVERSED",
      "DISPUTED",
      "CHARGEBACK",
      "CANCELLED",
    ].includes(s)
  )
    return s;
  return "PENDING";
}
export type PaymentRates = { ngnPerUsd: number; cnyPerUsd: number };
export type PaidVolume = {
  count: number;
  totalNgn: number | null;
  byCurrency: Record<string, number>;
  unconverted: number;
};
export type VolumeRow = {
  status: string;
  direction?: "IN" | "OUT";
  amount: number;
  currency: string;
  settlementAmount?: number | null;
  settlementCurrency?: string | null;
};
export function effectivePaymentMoney(row: VolumeRow) {
  const settled =
    row.settlementAmount !== null &&
    row.settlementAmount !== undefined &&
    Number.isFinite(row.settlementAmount) &&
    !!row.settlementCurrency?.trim();
  return {
    amount: settled ? row.settlementAmount! : row.amount,
    currency: String((settled ? row.settlementCurrency : row.currency) || "NGN")
      .trim()
      .toUpperCase(),
  };
}
export function nairaEquivalent(
  amount: number,
  currency: string,
  rates: PaymentRates,
): number | null {
  if (!Number.isFinite(amount)) return null;
  if (currency === "NGN") return amount;
  if (currency === "USD" && rates.ngnPerUsd > 0)
    return amount * rates.ngnPerUsd;
  if (
    ["CNY", "RMB"].includes(currency) &&
    rates.ngnPerUsd > 0 &&
    rates.cnyPerUsd > 0
  )
    return (amount / rates.cnyPerUsd) * rates.ngnPerUsd;
  return null;
}
/** Gross completed money in. Refund payouts, pending claims and failed/reversed payments are excluded. */
export function summarizePaidVolume(
  rows: VolumeRow[],
  rates: PaymentRates,
): PaidVolume {
  const result: PaidVolume = {
    count: 0,
    totalNgn: 0,
    byCurrency: {},
    unconverted: 0,
  };
  let total = 0;
  for (const row of rows) {
    if (
      row.direction === "OUT" ||
      normalizedPaymentStatus(row.status) !== "COMPLETED"
    )
      continue;
    const { amount, currency } = effectivePaymentMoney(row);
    if (!Number.isFinite(amount)) continue;
    result.count++;
    result.byCurrency[currency] = (result.byCurrency[currency] || 0) + amount;
    const converted = nairaEquivalent(amount, currency, rates);
    if (converted === null) result.unconverted++;
    else total += converted;
  }
  result.totalNgn = result.unconverted
    ? null
    : Math.round((total + Number.EPSILON) * 100) / 100;
  return result;
}
/** Per-instance, bounded snapshot. Concurrent callers share a load; failures are never cached. */
export function createSnapshotCache<T>(
  ttlMs: number,
  clock: () => number = Date.now,
) {
  let value: { data: T; expires: number } | undefined;
  let pending: Promise<T> | undefined;
  return (loader: () => Promise<T>) => {
    if (value && value.expires > clock()) return Promise.resolve(value.data);
    if (pending) return pending;
    pending = Promise.resolve()
      .then(loader)
      .then((data) => {
        value = { data, expires: clock() + ttlMs };
        return data;
      })
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}
