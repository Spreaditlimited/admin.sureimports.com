import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { paymentRange, isPaymentPeriod } from '@/lib/financials/payment-policy';
import { decode, type FinanceRecord } from './store';
export type FinanceParams = {
  period?: string;
  start?: string;
  end?: string;
  view?: string;
  q?: string;
  before?: string;
};
const maybe = <T>(enabled: boolean, work: () => Promise<T[]>): Promise<T[]> =>
  enabled ? work() : Promise.resolve([]);
export async function readFinance(params: FinanceParams) {
  const period = isPaymentPeriod(params.period || '')
    ? (params.period as Parameters<typeof paymentRange>[0])
    : '30d';
  const range = paymentRange(period, new Date(), params.start, params.end),
    view = params.view || 'overview';
  const bounds = range.from
    ? Prisma.sql`j.occurredAt>=${range.from} AND j.occurredAt<${range.to}`
    : Prisma.sql`TRUE`;
  const query = (params.q || '').trim().slice(0, 160),
    cursor = params.before?.split('|');
  let cursorWhere = Prisma.sql`TRUE`;
  if (cursor) {
    const at = new Date(cursor[0]);
    if (
      cursor.length !== 2 ||
      !Number.isFinite(at.getTime()) ||
      !/^[a-f0-9-]{36}$/.test(cursor[1])
    )
      throw new Error('Invalid record cursor.');
    cursorWhere = Prisma.sql`(r.createdAt<${at} OR (r.createdAt=${at} AND r.id<${cursor[1]}))`;
  }
  const filterKind =
    view === 'rates' ? Prisma.sql`r.kind='RATE'` : Prisma.sql`r.kind<>'RATE'`;
  const search = query
    ? Prisma.sql`(r.title LIKE ${'%' + query + '%'} OR r.referenceKey=${query} OR r.id=${query} OR r.caseId=${query} OR JSON_UNQUOTE(JSON_EXTRACT(r.data,'$.sourceId'))=${query})`
    : Prisma.sql`TRUE`;
  const records = await maybe(['rates', 'reconcile'].includes(view), () =>
    prisma.$queryRaw<FinanceRecord[]>(
      Prisma.sql`SELECT r.* FROM finance_records r WHERE ${filterKind} AND ${search} AND ${cursorWhere} ORDER BY r.createdAt DESC,r.id DESC LIMIT 200`,
    ),
  );
  const [
    summary,
    byService,
    monthly,
    balances,
    periods,
    events,
    config,
    sell,
    counts,
    changes,
  ] = await Promise.all([
    maybe(view === 'overview', () =>
      prisma.$queryRaw<Record<string, unknown>[]>(
        Prisma.sql`SELECT COUNT(*) entries,COALESCE(SUM(j.productNgn),0) product,COALESCE(SUM(j.exchangeNgn),0) exchangeMargin,COALESCE(SUM(j.feeNgn),0) fee,COALESCE(SUM(j.domesticNgn),0) domestic,COALESCE(SUM(j.shippingNgn),0) shipping,COALESCE(SUM(j.otherNgn),0) other,COALESCE(SUM(j.overheadNgn),0) overhead,COALESCE(SUM(j.netSalesNgn),0) netSales,COALESCE(SUM(j.contributionNgn),0) contribution FROM finance_journal j WHERE ${bounds}`,
      ),
    ),
    maybe(view === 'overview', () =>
      prisma.$queryRaw<Record<string, unknown>[]>(
        Prisma.sql`SELECT j.category,COUNT(*) entries,SUM(j.netSalesNgn) netSales,SUM(j.contributionNgn) contribution FROM finance_journal j WHERE ${bounds} AND j.category<>'OVERHEAD' GROUP BY j.category ORDER BY contribution DESC`,
      ),
    ),
    maybe(view === 'overview', () =>
      prisma.$queryRaw<Record<string, unknown>[]>(
        Prisma.sql`SELECT DATE_FORMAT(DATE_ADD(j.occurredAt,INTERVAL 1 HOUR),'%Y-%m') month,SUM(j.netSalesNgn) netSales,SUM(j.contributionNgn) contribution,SUM(j.overheadNgn) overhead FROM finance_journal j WHERE ${bounds} GROUP BY month ORDER BY month DESC LIMIT 24`,
      ),
    ),
    maybe(
      ['batches', 'reconcile'].includes(view),
      () =>
        prisma.$queryRaw<
          Record<string, unknown>[]
        >`SELECT b.id,b.title,b.category,b.referenceKey,b.data,b.effectiveAt,CAST(b.quantity AS CHAR) quantity,CAST(b.amountNgn AS CHAR) amountNgn,CAST(COALESCE(SUM(a.quantity),0) AS CHAR) usedQuantity,CAST(COALESCE(SUM(a.amountNgn),0) AS CHAR) usedNgn FROM finance_records b LEFT JOIN finance_records a ON a.parentId=b.id AND a.kind='ALLOCATION' AND a.status='POSTED' WHERE b.kind='BATCH' AND b.status='POSTED' GROUP BY b.id HAVING MAX(b.quantity)>COALESCE(SUM(a.quantity),0) ORDER BY b.effectiveAt DESC LIMIT 200`,
    ),
    maybe(
      view === 'close',
      () =>
        prisma.$queryRaw<
          Record<string, unknown>[]
        >`SELECT * FROM finance_periods ORDER BY month DESC LIMIT 24`,
    ),
    maybe(
      view === 'close',
      () =>
        prisma.$queryRaw<
          Record<string, unknown>[]
        >`SELECT e.id,e.action,e.recordId,e.createdAt,CONCAT(COALESCE(a.userFirstname,''),' ',COALESCE(a.userLastname,'')) actor FROM finance_events e LEFT JOIN admin a ON a.pidUser=e.actorId ORDER BY e.createdAt DESC LIMIT 30`,
    ),
    prisma.$queryRaw<
      Array<{ data: Record<string, unknown> | string; revision: number }>
    >`SELECT data,revision FROM finance_configuration WHERE id=1`,
    prisma.$queryRaw<
      Array<{ exNairaToYuan: string | null; service_charge: string | null }>
    >`SELECT exNairaToYuan,service_charge FROM exchange_rate WHERE id=1`,
    maybe(
      view === 'overview',
      () =>
        prisma.$queryRaw<
          Record<string, unknown>[]
        >`SELECT kind,status,COUNT(*) total FROM finance_records WHERE kind IN ('CASE','BATCH') GROUP BY kind,status`,
    ),
    maybe(
      ['overview', 'reconcile'].includes(view),
      () =>
        prisma.$queryRaw<
          Record<string, unknown>[]
        >`SELECT DISTINCT c.id,c.title,r.pidRefund FROM finance_records c JOIN finance_journal j ON j.recordId=c.id JOIN refund_records r ON (r.pidOrder=JSON_UNQUOTE(JSON_EXTRACT(c.data,'$.sourceId')) OR r.pidOrder=JSON_UNQUOTE(JSON_EXTRACT(c.data,'$.collectionAtConfirmation.canonicalId'))) WHERE c.kind='CASE' AND c.status='POSTED' AND COALESCE(r.updatedAt,r.createdAt)>COALESCE(STR_TO_DATE(LEFT(JSON_UNQUOTE(JSON_EXTRACT(c.data,'$.collectionAtConfirmation.refundLatest')),23),'%Y-%m-%dT%H:%i:%s.%f'),TIMESTAMP('1000-01-01')) ORDER BY c.id LIMIT 50`,
    ),
  ]);
  const growth = view === 'growth' ? await readGrowth(bounds, range) : {};
  const candidates = await maybe(
    view === 'reconcile',
    () => prisma.$queryRaw<Record<string, unknown>[]>`
 SELECT * FROM (
 SELECT 'ORDER' sourceType,o.pidOrder sourceId,COALESCE(o.orderName,o.pidOrder) title,MAX(p.createdAt) paidAt,CAST(ROUND(SUM(p.amount),2) AS CHAR) amount FROM orders o JOIN payments p ON p.serviceID=o.pidOrder WHERE COALESCE(o.orderType,'')<>'ADMIN_TRAINING' AND UPPER(TRIM(p.paymentStatus)) IN ('PAID','SUCCESS','SUCCESSFUL','COMPLETED') AND UPPER(COALESCE(p.currency,'NGN'))='NGN' AND NOT EXISTS(SELECT 1 FROM finance_sale_links l WHERE l.sourceKey=CONCAT('ORDER:',o.pidOrder)) GROUP BY o.pidOrder,o.orderName
 UNION ALL SELECT 'INVOICE',i.pidInvoice,i.invoiceNumber,i.paidAt,CAST(i.amountPaid AS CHAR) FROM invoices i WHERE i.amountPaid>0 AND i.currency='NGN' AND i.status<>'DRAFT' AND NOT EXISTS(SELECT 1 FROM finance_sale_links l WHERE l.sourceKey=CONCAT('INVOICE:',i.pidInvoice) OR l.sourceKey=CONCAT('ORDER:',i.linkedRequestId))
 UNION ALL SELECT 'SHOP',s.reference,s.reference,s.paidAt,CAST(s.amountMinor/100 AS CHAR) FROM shop_checkouts s WHERE s.status='PAID' AND NOT EXISTS(SELECT 1 FROM finance_sale_links l WHERE l.sourceKey=CONCAT('SHOP:',s.reference))
 UNION ALL SELECT 'GROUP_BUY',g.reference,g.reference,g.paidAt,CAST(g.amountMinor/100 AS CHAR) FROM group_buy_purchases g WHERE g.paidAt IS NOT NULL AND g.status NOT IN ('REFUNDED','CANCELLED','EXPIRED') AND NOT EXISTS(SELECT 1 FROM finance_sale_links l WHERE l.sourceKey=CONCAT('GROUP_BUY:',g.reference))
 ) candidates ORDER BY paidAt DESC LIMIT 50`,
  );
  const [purchaseQuote] =
    view === 'rates'
      ? await prisma.$queryRaw<
          Array<{
            data: Record<string, unknown> | string;
            title: string;
            effectiveAt: Date;
          }>
        >`SELECT data,title,effectiveAt FROM finance_records WHERE kind='RATE' AND category='RMB' AND status='POSTED' AND effectiveAt<=NOW(3) ORDER BY effectiveAt DESC,createdAt DESC,id DESC LIMIT 1`
      : [];
  if (!config[0])
    throw new Error(
      'Finance configuration is missing. Install the additive finance migration before using this workspace.',
    );
  const configuration = config[0]
    ? {
        data:
          typeof config[0].data === 'string'
            ? JSON.parse(config[0].data)
            : config[0].data,
        revision: config[0].revision,
      }
    : null;
  return {
    period,
    records: records.map(decode),
    summary: summary[0] || {},
    byService,
    monthly,
    balances,
    periods,
    events,
    configuration,
    sell: sell[0] || null,
    purchaseQuote: purchaseQuote
      ? {
          ...purchaseQuote,
          data:
            typeof purchaseQuote.data === 'string'
              ? JSON.parse(purchaseQuote.data)
              : purchaseQuote.data,
        }
      : null,
    counts,
    changes,
    candidates,
    growth,
    nextCursor:
      records.length === 200
        ? records[records.length - 1].createdAt.toISOString() +
          '|' +
          records[records.length - 1].id
        : null,
  };
}
export function serializable(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_k, v) =>
      typeof v === 'bigint' ? v.toString() : v,
    ),
  );
}
async function readGrowth(
  _bounds: Prisma.Sql,
  range: { from: Date | null; to: Date | null },
) {
  const dates = (field: string) =>
    range.from
      ? Prisma.sql`${Prisma.raw(field)}>=${range.from} AND ${Prisma.raw(field)}<${range.to}`
      : Prisma.sql`TRUE`;
  const [r] = await prisma.$queryRaw<Record<string, unknown>[]>(Prisma.sql`
 WITH paid AS (
 SELECT CONCAT('ORDER:',o.pidOrder) saleKey,o.pidUser,MIN(p.createdAt) paidAt FROM orders o JOIN payments p ON p.serviceID=o.pidOrder WHERE COALESCE(o.orderType,'')<>'ADMIN_TRAINING' AND UPPER(TRIM(p.paymentStatus)) IN ('PAID','SUCCESS','SUCCESSFUL','COMPLETED') GROUP BY o.pidOrder,o.pidUser
 UNION ALL SELECT CONCAT('INVOICE:',i.pidInvoice),i.pidUser,COALESCE((SELECT MIN(ip.paidAt) FROM invoice_payments ip WHERE ip.pidInvoice=i.pidInvoice),i.paidAt) FROM invoices i WHERE i.amountPaid>0 AND i.status<>'DRAFT' AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.pidOrder=i.linkedRequestId)
 UNION ALL SELECT CONCAT('SHOP:',s.reference),s.pidUser,s.paidAt FROM shop_checkouts s WHERE s.paidAt IS NOT NULL AND s.status='PAID'
 UNION ALL SELECT CONCAT('GROUP_BUY:',g.reference),g.pidUser,g.paidAt FROM group_buy_purchases g WHERE g.paidAt IS NOT NULL AND g.status NOT IN ('REFUNDED','CANCELLED','EXPIRED')
 ), customers AS (SELECT pidUser,MIN(paidAt) firstPaid,COUNT(*) orders FROM paid GROUP BY pidUser)
 SELECT (SELECT COUNT(*) FROM training_registrations t WHERE t.status='REGISTERED' AND ${dates('t.createdAt')}) registrations,
 (SELECT COUNT(*) FROM training_registrations t JOIN customers c ON c.pidUser=t.pidUser WHERE t.status='REGISTERED' AND ${dates('t.createdAt')} AND c.firstPaid>=t.createdAt AND c.firstPaid<DATE_ADD(t.createdAt,INTERVAL 30 DAY)) firstOrderConversions,
 (SELECT COUNT(*) FROM training_registrations t WHERE t.status='REGISTERED' AND ${dates('t.createdAt')} AND DATE_ADD(t.createdAt,INTERVAL 30 DAY)>NOW(3)) openWindows,
 (SELECT COUNT(*) FROM paid p WHERE ${dates('p.paidAt')}) paidOrders,
 (SELECT COUNT(DISTINCT p.pidUser) FROM paid p WHERE ${dates('p.paidAt')}) payingCustomers,
 (SELECT COUNT(DISTINCT p.pidUser) FROM paid p WHERE ${dates('p.paidAt')} AND EXISTS(SELECT 1 FROM paid previous WHERE previous.pidUser=p.pidUser AND (previous.paidAt<p.paidAt OR (previous.paidAt=p.paidAt AND previous.saleKey<p.saleKey)))) returningCustomers`);
  return r;
}
