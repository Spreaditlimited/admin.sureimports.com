import { Prisma } from "@prisma/client";
import {
  paymentRange,
  volumePeriods,
  type VolumePeriod,
} from "./payment-policy";

export type OverviewActivity = {
  customers: number;
  verifiedCustomers: number;
  orders: number;
  activeOrders: number;
  invoices: number;
  affiliates: number;
  plans: number;
  completedPlans: number;
  products: number;
  pendingClaims: number;
};
// Each source is scanned once; all six reporting windows are aggregated together.
export function overviewActivityQuery(now: Date) {
  const sources = [
    {
      table: "users",
      alias: "u",
      date: "createdAt",
      fields: { customers: "TRUE", verifiedCustomers: "userCid='VERIFIED'" },
    },
    {
      table: "orders",
      alias: "o",
      date: "createdAt",
      fields: {
        orders: "TRUE",
        activeOrders:
          "status IN ('pending','approved','pay-for-shipping','in-transit','ready-for-pickup')",
      },
    },
    {
      table: "invoices",
      alias: "i",
      date: "issuedAt",
      fields: { invoices: "issuedAt IS NOT NULL" },
    },
    {
      table: "affiliate_accounts",
      alias: "a",
      date: "createdAt",
      fields: { affiliates: "TRUE" },
    },
    {
      table: "paysmallsmall",
      alias: "m",
      date: "createdAt",
      fields: { plans: "TRUE", completedPlans: "status='COMPLETED'" },
    },
    {
      table: "store",
      alias: "s",
      date: "createdAt",
      fields: { products: "TRUE" },
    },
    {
      table: "invoice_payment_claims",
      alias: "c",
      date: "claimedAt",
      fields: { pendingClaims: "status='PENDING_CONFIRMATION'" },
    },
  ];
  const selects = sources.map((source) => {
    const fields = volumePeriods.flatMap((period) => {
      const range = paymentRange(period, now);
      const bounds = range.from
        ? Prisma.sql`${Prisma.raw(source.date)} >= ${range.from} AND ${Prisma.raw(source.date)} < ${range.to}`
        : Prisma.sql`TRUE`;
      return Object.entries(source.fields).map(
        ([key, predicate]) =>
          Prisma.sql`COALESCE(SUM(CASE WHEN (${Prisma.raw(predicate)}) AND ${bounds} THEN 1 ELSE 0 END),0) AS ${Prisma.raw(key + "_" + period)}`,
      );
    });
    // Visibility is a present-state inventory measure, never dated as an event.
    if (source.table === "store")
      fields.push(
        Prisma.sql`COALESCE(SUM(productVisibility=TRUE),0) liveProducts`,
      );
    return Prisma.sql`(SELECT ${Prisma.join(fields)} FROM ${Prisma.raw(source.table)}) ${Prisma.raw(source.alias)}`;
  });
  return Prisma.sql`SELECT * FROM ${Prisma.join(selects, " CROSS JOIN ")}`;
}
export async function readOverviewActivity(
  db: { $queryRaw<T>(query: Prisma.Sql): Promise<T> },
  now: Date,
) {
  const [row] = await db.$queryRaw<Record<string, unknown>[]>(
    overviewActivityQuery(now),
  );
  const fields = [
    "customers",
    "verifiedCustomers",
    "orders",
    "activeOrders",
    "invoices",
    "affiliates",
    "plans",
    "completedPlans",
    "products",
    "pendingClaims",
  ] as const;
  const periods = {} as Record<VolumePeriod, OverviewActivity>;
  for (const period of volumePeriods) {
    periods[period] = Object.fromEntries(
      fields.map((key) => [key, Number(row?.[key + "_" + period] || 0)]),
    ) as OverviewActivity;
  }
  return { periods, liveProducts: Number(row?.liveProducts || 0) };
}
