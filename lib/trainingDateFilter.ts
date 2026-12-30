import { Prisma } from "@prisma/client";
import {
  isPaymentPeriod,
  paymentRange,
  paymentPeriodLabels,
} from "@/lib/financials/payment-policy";
export type TrainingFilters = {
  q?: string;
  period?: string;
  start?: string;
  end?: string;
};
export function trainingDateFilter(params: TrainingFilters, now = new Date()) {
  const period = isPaymentPeriod(params.period || "all")
    ? params.period || "all"
    : "all";
  const q = String(params.q || "")
    .trim()
    .slice(0, 80);
  let range: ReturnType<typeof paymentRange> = { from: null, to: null };
  let error = "";
  try {
    range = paymentRange(
      period as Parameters<typeof paymentRange>[0],
      now,
      params.start,
      params.end,
    );
  } catch (cause) {
    error = (cause as Error).message;
  }
  const where = Prisma.sql`r.programmeId='china-import-training'
    ${error ? Prisma.sql`AND 1=0` : Prisma.empty}
    ${range.from ? Prisma.sql`AND r.createdAt >= ${range.from}` : Prisma.empty}
    ${range.to ? Prisma.sql`AND r.createdAt < ${range.to}` : Prisma.empty}
    ${q ? Prisma.sql`AND (r.fullName LIKE ${"%" + q + "%"} OR r.email LIKE ${"%" + q + "%"})` : Prisma.empty}`;
  return {
    period,
    q,
    where,
    error,
    label: error
      ? "Invalid date range"
      : period === "custom"
        ? params.start + " – " + params.end
        : paymentPeriodLabels[period as keyof typeof paymentPeriodLabels],
  };
}
