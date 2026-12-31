import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { paymentRange, isPaymentPeriod } from '@/lib/financials/payment-policy';
import { FinanceError } from './policy';
export function csvCell(value: unknown) {
  let s = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(s) && !/^-[0-9]+(?:\.[0-9]+)?$/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
export async function exportFinance(params: Record<string, string>) {
  const period = isPaymentPeriod(params.period || '')
    ? (params.period as Parameters<typeof paymentRange>[0])
    : '30d';
  const range = paymentRange(period, new Date(), params.start, params.end);
  const where = range.from
    ? Prisma.sql`j.occurredAt>=${range.from} AND j.occurredAt<${range.to}`
    : Prisma.sql`TRUE`;
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>(
    Prisma.sql`SELECT j.id,j.recordId,j.reversalOf,j.category,j.occurredAt,r.title,JSON_UNQUOTE(JSON_EXTRACT(r.data,'$.sourceId')) sourceReference,j.productNgn,j.exchangeNgn,j.feeNgn,j.domesticNgn,j.shippingNgn,j.otherNgn,j.overheadNgn,j.netSalesNgn,j.contributionNgn,j.evidence,j.recordedBy FROM finance_journal j JOIN finance_records r ON r.id=j.recordId WHERE ${where} ORDER BY j.occurredAt,j.id LIMIT 10001`,
  );
  if (rows.length > 10000)
    throw new FinanceError(
      'Choose a smaller period to export no more than 10,000 entries.',
    );
  const headers = [
    'id',
    'recordId',
    'reversalOf',
    'category',
    'occurredAt',
    'title',
    'sourceReference',
    'productNgn',
    'exchangeNgn',
    'feeNgn',
    'domesticNgn',
    'shippingNgn',
    'otherNgn',
    'overheadNgn',
    'netSalesNgn',
    'contributionNgn',
    'evidence',
    'recordedBy',
  ];
  return (
    '\uFEFF' +
    [
      headers,
      ...rows.map((r) =>
        headers.map((k) =>
          r[k] instanceof Date ? (r[k] as Date).toISOString() : r[k],
        ),
      ),
    ]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n') +
    '\r\n'
  );
}
