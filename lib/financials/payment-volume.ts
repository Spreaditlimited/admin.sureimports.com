import { Prisma } from "@prisma/client";
import {
  paymentRange,
  volumePeriods,
  type VolumePeriod,
} from "./payment-policy";

type VolumeResult = {
  totalNgn: number | null;
  count: number;
  unconverted: number;
};
/** One aggregate over the three authoritative sources, for every dashboard period together. */
export function paidVolumeQuery(now: Date) {
  const paid = Prisma.sql`UPPER(TRIM(p.paymentStatus)) IN ('PAID','SUCCESS','SUCCESSFUL','COMPLETED')`;
  const pending = Prisma.sql`UPPER(TRIM(p.paymentStatus)) NOT IN ('PAID','SUCCESS','SUCCESSFUL','COMPLETED','FAILED','REFUNDED','REVERSED','DISPUTED','CHARGEBACK','CANCELLED','CANCELED') OR p.paymentStatus IS NULL`;
  const buckets = volumePeriods.map((period) => {
    const range = paymentRange(period, now);
    const where = range.from
      ? Prisma.sql`occurredAt >= ${range.from} AND occurredAt < ${range.to}`
      : Prisma.sql`TRUE`;
    return Prisma.sql`
    COALESCE(SUM(CASE WHEN isPaid=1 AND ${where} THEN ngn ELSE 0 END),0) AS ${Prisma.raw("total_" + period)},
    COALESCE(SUM(CASE WHEN isPaid=1 AND ${where} THEN 1 ELSE 0 END),0) AS ${Prisma.raw("count_" + period)},
    COALESCE(SUM(CASE WHEN isPaid=1 AND ngn IS NULL AND ${where} THEN 1 ELSE 0 END),0) AS ${Prisma.raw("unknown_" + period)}`;
  });
  return Prisma.sql`SELECT ${Prisma.join(buckets)}, COALESCE(SUM(isPending),0) pendingCount FROM (
    SELECT n.*, CASE UPPER(TRIM(COALESCE(n.currency,'NGN')))
      WHEN 'NGN' THEN n.amount
      WHEN 'USD' THEN n.amount*(CASE WHEN fx.exNairaToDollar>0 THEN fx.exNairaToDollar ELSE NULL END)
      WHEN 'CNY' THEN n.amount/(CASE WHEN fx.exYuanToDollar>0 THEN fx.exYuanToDollar ELSE NULL END)*(CASE WHEN fx.exNairaToDollar>0 THEN fx.exNairaToDollar ELSE NULL END)
      WHEN 'RMB' THEN n.amount/(CASE WHEN fx.exYuanToDollar>0 THEN fx.exYuanToDollar ELSE NULL END)*(CASE WHEN fx.exNairaToDollar>0 THEN fx.exNairaToDollar ELSE NULL END)
      ELSE NULL END ngn
    FROM (
      SELECT p.createdAt occurredAt,p.amount,p.currency,CASE WHEN ${paid} THEN 1 ELSE 0 END isPaid,CASE WHEN ${pending} THEN 1 ELSE 0 END isPending FROM payments p
      UNION ALL
      SELECT i.paidAt,i.amount,i.currency,1,0 FROM invoice_payments i WHERE NOT EXISTS (SELECT 1 FROM payments p WHERE p.txID=i.pidInvoicePayment)
      UNION ALL
      SELECT l.occurredAt,CASE WHEN l.settlementAmount IS NOT NULL AND TRIM(COALESCE(l.settlementCurrency,''))<>'' THEN l.settlementAmount ELSE l.originalAmount END,
      CASE WHEN l.settlementAmount IS NOT NULL AND TRIM(COALESCE(l.settlementCurrency,''))<>'' THEN l.settlementCurrency ELSE l.originalCurrency END,
      CASE WHEN UPPER(TRIM(l.status))='COMPLETED' THEN 1 ELSE 0 END,CASE WHEN UPPER(TRIM(l.status))='PENDING' THEN 1 ELSE 0 END FROM payment_ledger_entries l WHERE l.sourceSystem='LINESCOUT'
    ) n LEFT JOIN exchange_rate fx ON fx.id=1
  ) v`;
}
export async function readPaidVolumes(
  db: { $queryRaw<T>(query: Prisma.Sql): Promise<T> },
  now = new Date(),
) {
  const [row] = await db.$queryRaw<Record<string, unknown>[]>(
    paidVolumeQuery(now),
  );
  const periods = {} as Record<VolumePeriod, VolumeResult>;
  for (const period of volumePeriods) {
    const unconverted = Number(row?.["unknown_" + period] || 0);
    periods[period] = {
      count: Number(row?.["count_" + period] || 0),
      totalNgn: unconverted
        ? null
        : Math.round(Number(row?.["total_" + period] || 0) * 100) / 100,
      unconverted,
    };
  }
  return {
    periods,
    pendingCount: Number(row?.pendingCount || 0),
    asOf: now.toISOString(),
  };
}
