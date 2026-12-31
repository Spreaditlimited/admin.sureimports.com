import { randomUUID, createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  FinanceError,
  object,
  text,
  uuid,
  choice,
  date,
  month,
  monthRange,
  units,
  decimal,
  allocate,
  caseInput,
  contribution,
  categories,
  type CaseData,
  type Category,
  type Allocation,
} from './policy';
type Tx = Prisma.TransactionClient;
export type FinanceRecord = {
  id: string;
  kind: string;
  status: string;
  category: string;
  referenceKey: string;
  title: string;
  effectiveAt: Date;
  parentId: string | null;
  caseId: string | null;
  quantity: Prisma.Decimal | null;
  amountNgn: Prisma.Decimal | null;
  data: Record<string, unknown>;
  revision: number;
  recordedBy: string;
  createdAt: Date;
};
export function decode(row: FinanceRecord): FinanceRecord {
  return {
    ...row,
    data: typeof row.data === 'string' ? JSON.parse(row.data) : row.data,
  };
}
async function record(tx: Tx, id: string) {
  const [r] = await tx.$queryRaw<
    FinanceRecord[]
  >`SELECT * FROM finance_records WHERE id=${uuid(id)}`;
  if (!r) throw new FinanceError('The finance record was not found.', 404);
  return decode(r);
}
async function openPeriod(tx: Tx, at: Date) {
  const [p] = await tx.$queryRaw<
    Array<{ status: string }>
  >`SELECT status FROM finance_periods WHERE month=${month(at)}`;
  if (p?.status === 'CLOSED')
    throw new FinanceError(
      'This month is closed. A super admin must reopen it before changes are recorded.',
      409,
    );
}
function past(at: Date) {
  if (at.getTime() > Date.now() + 60000)
    throw new FinanceError(
      'Actual transactions cannot be recorded in the future.',
    );
}
async function insert(
  tx: Tx,
  actor: string,
  v: {
    kind: string;
    category: string;
    referenceKey: string;
    title: string;
    effectiveAt: Date;
    data: Record<string, unknown>;
    status?: string;
    parentId?: string;
    caseId?: string;
    quantity?: string;
    amountNgn?: string;
  },
) {
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO finance_records(id,kind,status,category,referenceKey,title,effectiveAt,parentId,caseId,quantity,amountNgn,data,recordedBy) VALUES(${id},${v.kind},${v.status || 'POSTED'},${v.category},${v.referenceKey},${v.title},${v.effectiveAt},${v.parentId || null},${v.caseId || null},${v.quantity || null},${v.amountNgn || null},${JSON.stringify(v.data)},${actor})`;
  return id;
}
async function sourceCore(
  tx: Tx,
  type: CaseData['sourceType'],
  id: string,
): Promise<{
  key: string;
  title: string;
  grossNgn: string;
  foreign: number;
  paid: boolean;
}> {
  if (type === 'INVOICE') {
    const [r] = await tx.$queryRaw<
      Array<{
        invoiceNumber: string;
        linkedRequestId: string | null;
        currency: string;
        amountPaid: string;
        status: string;
        paidAt: Date | null;
      }>
    >`SELECT invoiceNumber,linkedRequestId,currency,CAST(amountPaid AS CHAR) amountPaid,status,paidAt FROM invoices WHERE pidInvoice=${id}`;
    if (!r) throw new FinanceError('Invoice reference not found.');
    const [linked] = r.linkedRequestId
      ? await tx.$queryRaw<
          Array<{ pidOrder: string }>
        >`SELECT pidOrder FROM orders WHERE pidOrder=${r.linkedRequestId}`
      : [];
    return {
      key: linked ? 'ORDER:' + linked.pidOrder : 'INVOICE:' + id,
      title: r.invoiceNumber,
      grossNgn: r.currency === 'NGN' ? r.amountPaid : '0.00',
      foreign: r.currency === 'NGN' ? 0 : 1,
      paid: (Number(r.amountPaid) > 0 || !!r.paidAt) && r.status !== 'DRAFT',
    };
  }
  if (type === 'SHOP') {
    const [invoice] = await tx.$queryRaw<
      Array<{ pidInvoice: string }>
    >`SELECT pidInvoice FROM invoice_shop_orders WHERE pidInvoice=${id}`;
    if (invoice) return sourceCore(tx, 'INVOICE', id);
    const [r] = await tx.$queryRaw<
      Array<{ status: string; amount: string; paidAt: Date | null }>
    >`SELECT status,paidAt,CAST(amountMinor/100 AS CHAR) amount FROM shop_checkouts WHERE reference=${id}`;
    if (!r) throw new FinanceError('Shop payment reference not found.');
    return {
      key: 'SHOP:' + id,
      title: id,
      grossNgn: r.amount,
      foreign: 0,
      paid: r.status === 'PAID' || !!r.paidAt,
    };
  }
  if (type === 'GROUP_BUY') {
    const [r] = await tx.$queryRaw<
      Array<{
        reference: string;
        status: string;
        paidAt: Date | null;
        amount: string;
      }>
    >`SELECT reference,status,paidAt,CAST(amountMinor/100 AS CHAR) amount FROM group_buy_purchases WHERE reference=${id} OR id=${id}`;
    if (!r) throw new FinanceError('Group Buy purchase not found.');
    return {
      key: 'GROUP_BUY:' + r.reference,
      title: r.reference,
      grossNgn: r.amount,
      foreign: 0,
      paid: !!r.paidAt,
    };
  }
  if (type === 'ORDER') {
    const [o] = await tx.$queryRaw<
      Array<{ orderName: string | null; orderType: string | null }>
    >`SELECT orderName,orderType FROM orders WHERE pidOrder=${id}`;
    if (!o || o.orderType === 'ADMIN_TRAINING')
      throw new FinanceError('Choose a real procurement order.');
  } else {
    const [v] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM vehicle_orders WHERE id=${id}`;
    if (!v) throw new FinanceError('Vehicle order not found.');
  }
  const [p] = await tx.$queryRaw<
    Array<{ total: string; foreignCount: bigint; paidCount: bigint }>
  >`SELECT CAST(COALESCE(SUM(CASE WHEN UPPER(COALESCE(currency,'NGN'))='NGN' THEN amount ELSE 0 END),0) AS CHAR) total,COALESCE(SUM(UPPER(COALESCE(currency,'NGN'))<>'NGN'),0) foreignCount,COUNT(*) paidCount FROM payments WHERE serviceID=${id} AND UPPER(TRIM(paymentStatus)) IN ('PAID','SUCCESS','SUCCESSFUL','COMPLETED')`;
  return {
    key: type + ':' + id,
    title: id,
    grossNgn: Number(p?.total || 0).toFixed(2),
    foreign: Number(p?.foreignCount || 0),
    paid: Number(p?.paidCount || 0) > 0,
  };
}
export async function sourceInfo(
  tx: Tx,
  type: CaseData['sourceType'],
  id: string,
) {
  const source = await sourceCore(tx, type, id),
    canonicalId = source.key.slice(source.key.indexOf(':') + 1);
  const [refund] = await tx.$queryRaw<
    Array<{ count: bigint; latest: Date | null }>
  >`SELECT COUNT(*) count,MAX(COALESCE(updatedAt,createdAt)) latest FROM refund_records WHERE pidOrder=${id} OR pidOrder=${canonicalId}`;
  return {
    ...source,
    canonicalId,
    refundCount: String(refund.count),
    refundLatest: refund.latest?.toISOString() || null,
  };
}
function verifyCollections(
  d: CaseData,
  source: Awaited<ReturnType<typeof sourceInfo>>,
) {
  if (!source.paid)
    throw new FinanceError(
      'A recorded customer payment is needed before confirmation.',
      409,
    );
  if (source.foreign) {
    if (!d.grossSettlementNgn || !d.settlementEvidence)
      throw new FinanceError(
        'Record the actual gross NGN value and settlement evidence for the foreign-currency receipts. Current exchange rates cannot substitute for actual settlement.',
        409,
      );
    const settled = units(d.grossSettlementNgn, 2, true);
    if (settled < units(source.grossNgn) || units(d.netCollected) > settled)
      throw new FinanceError(
        'Check the actual gross settlement against the recorded NGN receipts and net collections.',
      );
  } else if (units(d.netCollected) > units(source.grossNgn))
    throw new FinanceError(
      'Net collections exceed the recorded customer payments.',
      409,
    );
}
async function verifySaleIdentity(
  tx: Tx,
  c: FinanceRecord,
  source: Awaited<ReturnType<typeof sourceInfo>>,
) {
  const original = object(c.data.sourceAtReview);
  const [link] = await tx.$queryRaw<
    Array<{ caseId: string }>
  >`SELECT caseId FROM finance_sale_links WHERE sourceKey=${source.key}`;
  if (original.key !== source.key || link?.caseId !== c.id)
    throw new FinanceError(
      'The underlying sale linkage changed. Resolve its identity before confirming.',
      409,
    );
}
function reviewHash(
  c: FinanceRecord,
  source: Awaited<ReturnType<typeof sourceInfo>>,
  costs: Allocation[],
) {
  return createHash('sha256')
    .update(
      JSON.stringify({ revision: c.revision, data: c.data, source, costs }),
    )
    .digest('hex');
}
export async function previewFinance(id: string) {
  return prisma.$transaction(async (tx) => {
    const c = await record(tx, uuid(id));
    if (c.kind !== 'CASE')
      throw new FinanceError('Choose a sale reconciliation.');
    const costs = await allocations(tx, c.id);
    try {
      await openPeriod(tx, c.effectiveAt);
      const d = caseInput(c.data),
        source = await sourceInfo(tx, d.sourceType, d.sourceId);
      await verifySaleIdentity(tx, c, source);
      verifyCollections(d, source);
      return {
        id: c.id,
        revision: c.revision,
        ready: c.status === 'DRAFT',
        calculated: contribution(d, costs, c.category as Category),
        allocations: costs,
        reviewHash: reviewHash(c, source, costs),
        missing: null,
      };
    } catch (e) {
      if (!(e instanceof FinanceError)) throw e;
      return {
        id: c.id,
        revision: c.revision,
        ready: false,
        calculated: null,
        allocations: costs,
        reviewHash: null,
        missing: e.message,
      };
    }
  });
}
async function allocations(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    Array<{
      category: string;
      quantity: Prisma.Decimal;
      amountNgn: Prisma.Decimal;
    }>
  >`
 WITH RECURSIVE lineage AS (
 SELECT id,parentId FROM finance_records WHERE id=${id} AND kind='CASE'
 UNION ALL SELECT p.id,p.parentId FROM finance_records p JOIN lineage l ON p.id=l.parentId WHERE p.kind='CASE'
 ) SELECT a.category,a.quantity,a.amountNgn FROM finance_records a JOIN lineage l ON a.caseId=l.id WHERE a.kind='ALLOCATION' AND a.status='POSTED' ORDER BY a.id`;
  return rows.map((r) => ({
    role: r.category,
    quantity: r.quantity.toFixed(6),
    amountNgn: r.amountNgn.toFixed(2),
  }));
}
export async function mutateFinance(
  actor: { pidUser: string; userStatus: string | null },
  raw: unknown,
) {
  const b = object(raw),
    requestKey = uuid(b.requestKey),
    action = text(b.action, 30),
    hash = createHash('sha256').update(JSON.stringify(b)).digest('hex');
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM finance_control WHERE id=1 FOR UPDATE`;
      const [prior] = await tx.$queryRaw<
        Array<{
          recordId: string | null;
          details: Record<string, unknown> | string;
        }>
      >`SELECT recordId,details FROM finance_events WHERE requestKey=${requestKey}`;
      if (prior) {
        const detail =
          typeof prior.details === 'string'
            ? JSON.parse(prior.details)
            : prior.details;
        if (detail.hash !== hash)
          throw new FinanceError(
            'This request was already used for different details.',
            409,
          );
        return { id: prior.recordId, replayed: true };
      }
      const data = object(b.data || {});
      let id: string | null = null,
        before: unknown = null,
        after: unknown = null;
      if (action === 'rate') {
        const kind = choice(data.type, ['RMB', 'AIR', 'SEA']),
          currency = choice(data.currency, ['NGN', 'USD', 'CNY']),
          rate = decimal(units(data.rate, 6, true), 6),
          effectiveAt = date(data.effectiveAt),
          provider = text(data.provider, 160),
          route = kind === 'RMB' ? 'RMB acquisition' : text(data.route, 160);
        if (kind === 'RMB' && currency !== 'NGN')
          throw new FinanceError(
            'RMB purchase rates must be entered as NGN per RMB.',
          );
        const minimum = decimal(units(data.minimum || '0')),
          surcharge = decimal(units(data.surcharge || '0'));
        id = await insert(tx, actor.pidUser, {
          kind: 'RATE',
          category: kind,
          referenceKey: requestKey,
          title: provider,
          effectiveAt,
          data: {
            provider,
            route,
            currency,
            rate,
            minimum,
            surcharge,
            clearing: kind === 'RMB' ? null : data.clearing === true,
            notes: text(data.notes || '', 2000, false),
          },
        });
      } else if (action === 'batch') {
        const kind = choice(data.type, ['RMB', 'AIR', 'SEA']),
          at = date(data.effectiveAt);
        past(at);
        await openPeriod(tx, at);
        const quantity = decimal(units(data.quantity, 6, true), 6),
          amountNgn = decimal(units(data.amountNgn, 2, true)),
          reference = text(data.reference),
          provider = text(data.provider, 160),
          notes = text(data.notes, 2000);
        const currency = choice(data.currency, ['NGN', 'USD', 'CNY']),
          originalAmount = decimal(units(data.originalAmount, 2, true));
        if (currency === 'NGN' && originalAmount !== amountNgn)
          throw new FinanceError(
            'For an NGN bill, the original amount must match the actual NGN cost.',
          );
        id = await insert(tx, actor.pidUser, {
          kind: 'BATCH',
          category: kind,
          referenceKey: reference,
          title: provider,
          effectiveAt: at,
          quantity,
          amountNgn,
          data: {
            currency,
            originalAmount,
            notes,
            clearing: kind === 'RMB' ? null : data.clearing === true,
            route: kind === 'RMB' ? 'RMB funding' : text(data.route, 160),
          },
        });
      } else if (action === 'case') {
        const d = caseInput(data, false),
          category = choice(data.category, categories),
          at = date(data.effectiveAt);
        past(at);
        await openPeriod(tx, at);
        if (d.sourceType === 'GROUP_BUY' && category !== 'GROUP_BUY')
          throw new FinanceError(
            'Group Buy purchases must use the Group Buy service.',
          );
        if (category === 'GROUP_BUY' && d.buyerMode !== 'NONE')
          throw new FinanceError('Group Buy does not deduct buyer commission.');
        const source = await sourceInfo(tx, d.sourceType, d.sourceId);
        if (data.id) {
          const current = await record(tx, uuid(data.id));
          if (
            current.kind !== 'CASE' ||
            current.status !== 'DRAFT' ||
            current.revision !== data.revision
          )
            throw new FinanceError(
              'This draft changed. Refresh before editing.',
              409,
            );
          await openPeriod(tx, current.effectiveAt);
          const oldSource = await sourceInfo(
            tx,
            current.data.sourceType as CaseData['sourceType'],
            String(current.data.sourceId),
          );
          if (oldSource.key !== source.key)
            throw new FinanceError(
              'A draft must keep the same underlying sale.',
            );
          const [a] = await tx.$queryRaw<
            Array<{ n: bigint }>
          >`SELECT COUNT(*) n FROM finance_records WHERE caseId=${current.id} AND status='POSTED'`;
          if (Number(a.n) && current.effectiveAt.getTime() !== at.getTime())
            throw new FinanceError(
              'Withdraw the allocations before changing the contribution date.',
            );
          id = current.id;
          before = current;
          after = { ...d, sourceAtReview: source };
          await tx.$executeRaw`UPDATE finance_records SET category=${category},data=${JSON.stringify(after)},effectiveAt=${at},revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
        } else {
          const [linked] = await tx.$queryRaw<
            Array<{ caseId: string; status: string }>
          >`SELECT l.caseId,r.status FROM finance_sale_links l JOIN finance_records r ON r.id=l.caseId WHERE l.sourceKey=${source.key}`;
          if (linked && !['VOID', 'REVERSED'].includes(linked.status))
            throw new FinanceError(
              'This sale already has a reconciliation. Open that record instead.',
              409,
            );
          id = await insert(tx, actor.pidUser, {
            kind: 'CASE',
            parentId: linked?.caseId,
            status: 'DRAFT',
            category,
            referenceKey: requestKey,
            title: source.title,
            effectiveAt: at,
            data: { ...d, sourceAtReview: source },
          });
          await tx.$executeRaw`INSERT INTO finance_sale_links(sourceKey,caseId) VALUES(${source.key},${id}) ON DUPLICATE KEY UPDATE caseId=${id},updatedAt=NOW(3)`;
        }
      } else if (action === 'allocate') {
        const batchReference = text(data.batchId);
        const [batchRow] = await tx.$queryRaw<
          FinanceRecord[]
        >`SELECT * FROM finance_records WHERE kind='BATCH' AND (id=${batchReference} OR referenceKey=${batchReference})`;
        if (!batchRow)
          throw new FinanceError(
            'RMB funding batch or freight bill not found.',
          );
        const batch = decode(batchRow),
          c = await record(tx, uuid(data.caseId));
        if (
          batch.kind !== 'BATCH' ||
          batch.status !== 'POSTED' ||
          c.kind !== 'CASE' ||
          c.status !== 'DRAFT'
        )
          throw new FinanceError(
            'Choose an active batch and an unconfirmed reconciliation.',
            409,
          );
        await openPeriod(tx, c.effectiveAt);
        const role = choice(
          data.role,
          batch.category === 'RMB'
            ? ['PRODUCT', 'BUYER', 'DOMESTIC']
            : ['FREIGHT'],
        );
        if (role === 'BUYER' && c.category === 'GROUP_BUY')
          throw new FinanceError('Group Buy has no commissioned buyer.');
        const [used] = await tx.$queryRaw<
          Array<{ quantity: Prisma.Decimal; amount: Prisma.Decimal }>
        >`SELECT COALESCE(SUM(quantity),0) quantity,COALESCE(SUM(amountNgn),0) amount FROM finance_records WHERE parentId=${batch.id} AND kind='ALLOCATION' AND status='POSTED'`;
        const qty = decimal(units(data.quantity, 6, true), 6),
          cost = allocate(
            batch.quantity!.toFixed(6),
            batch.amountNgn!.toFixed(2),
            used.quantity.toFixed(6),
            used.amount.toFixed(2),
            qty,
          );
        id = await insert(tx, actor.pidUser, {
          kind: 'ALLOCATION',
          category: role,
          referenceKey: requestKey,
          title: c.title,
          effectiveAt: c.effectiveAt,
          parentId: batch.id,
          caseId: c.id,
          quantity: qty,
          amountNgn: cost,
          data: {
            batchReference: batch.referenceKey,
            unit:
              batch.category === 'RMB'
                ? 'RMB'
                : batch.category === 'AIR'
                  ? 'KG'
                  : 'CBM',
            note: text(data.note, 1000),
          },
        });
        await tx.$executeRaw`UPDATE finance_records SET revision=revision+1,updatedAt=NOW(3) WHERE id=${c.id}`;
      } else if (action === 'confirm') {
        const c = await record(tx, uuid(data.id));
        id = c.id;
        before = c;
        if (
          c.kind !== 'CASE' ||
          c.status !== 'DRAFT' ||
          c.revision !== data.revision
        )
          throw new FinanceError(
            'This reconciliation changed. Refresh before confirming.',
            409,
          );
        await openPeriod(tx, c.effectiveAt);
        const d = caseInput(c.data),
          source = await sourceInfo(tx, d.sourceType, d.sourceId);
        await verifySaleIdentity(tx, c, source);
        verifyCollections(d, source);
        const costs = await allocations(tx, c.id);
        if (
          typeof data.reviewHash !== 'string' ||
          data.reviewHash !== reviewHash(c, source, costs)
        )
          throw new FinanceError(
            'The costs or collections changed. Review the contribution again before confirming.',
            409,
          );
        const calculated = contribution(d, costs, c.category as Category);
        await tx.$executeRaw`INSERT INTO finance_journal(id,recordId,category,occurredAt,productNgn,exchangeNgn,feeNgn,domesticNgn,shippingNgn,otherNgn,netSalesNgn,contributionNgn,evidence,recordedBy) VALUES(${randomUUID()},${c.id},${c.category},${c.effectiveAt},${calculated.productNgn},${calculated.exchangeNgn},${calculated.feeNgn},${calculated.domesticNgn},${calculated.shippingNgn},${calculated.otherNgn},${calculated.netSalesNgn},${calculated.contributionNgn},${d.evidence},${actor.pidUser})`;
        after = {
          ...c.data,
          collectionAtConfirmation: source,
          calculated,
          confirmedBy: actor.pidUser,
          confirmedAt: new Date().toISOString(),
        };
        await tx.$executeRaw`UPDATE finance_records SET status='POSTED',revision=revision+1,data=${JSON.stringify(after)},updatedAt=NOW(3) WHERE id=${c.id} AND status='DRAFT'`;
      } else if (action === 'expense') {
        const at = date(data.effectiveAt);
        past(at);
        await openPeriod(tx, at);
        const amount = decimal(units(data.amountNgn, 2, true)),
          evidence = text(data.evidence, 2000),
          reference = text(data.reference);
        id = await insert(tx, actor.pidUser, {
          kind: 'EXPENSE',
          category: 'OVERHEAD',
          referenceKey: reference,
          title: text(data.title),
          effectiveAt: at,
          amountNgn: amount,
          data: { evidence },
        });
        await tx.$executeRaw`INSERT INTO finance_journal(id,recordId,category,occurredAt,overheadNgn,evidence,recordedBy) VALUES(${randomUUID()},${id},'OVERHEAD',${at},${amount},${evidence},${actor.pidUser})`;
      } else if (action === 'void') {
        const r = await record(tx, uuid(data.id));
        id = r.id;
        before = r;
        const reason = text(data.reason, 2000);
        if (
          r.revision !== data.revision ||
          ['VOID', 'REVERSED'].includes(r.status)
        )
          throw new FinanceError(
            'This record changed. Refresh and review it again.',
            409,
          );
        if (
          !(r.kind === 'CASE' && r.status === 'POSTED') &&
          r.kind !== 'EXPENSE'
        )
          await openPeriod(tx, r.effectiveAt);
        if (
          (r.kind === 'CASE' && r.status === 'POSTED') ||
          r.kind === 'EXPENSE'
        ) {
          const at = date(data.effectiveAt);
          past(at);
          await openPeriod(tx, at);
          const [j] = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM finance_journal WHERE recordId=${r.id} AND reversalOf IS NULL`;
          if (!j)
            throw new FinanceError(
              'The original journal entry is missing.',
              409,
            );
          const reverseId = await insert(tx, actor.pidUser, {
            kind: 'REVERSAL',
            category: r.category,
            referenceKey: requestKey,
            title: 'Correction: ' + r.title,
            effectiveAt: at,
            parentId: r.id,
            data: { reason },
          });
          await tx.$executeRaw`INSERT INTO finance_journal(id,recordId,reversalOf,category,occurredAt,productNgn,exchangeNgn,feeNgn,domesticNgn,shippingNgn,otherNgn,overheadNgn,netSalesNgn,contributionNgn,evidence,recordedBy) SELECT ${randomUUID()},${reverseId},id,category,${at},-productNgn,-exchangeNgn,-feeNgn,-domesticNgn,-shippingNgn,-otherNgn,-overheadNgn,-netSalesNgn,-contributionNgn,${reason},${actor.pidUser} FROM finance_journal WHERE id=${j.id}`;
          await tx.$executeRaw`UPDATE finance_records SET status='REVERSED',revision=revision+1,updatedAt=NOW(3) WHERE id=${r.id}`;
        } else {
          if (!['RATE', 'BATCH', 'ALLOCATION', 'CASE'].includes(r.kind))
            throw new FinanceError('This record cannot be withdrawn.');
          if (r.kind === 'BATCH') {
            const [used] = await tx.$queryRaw<
              Array<{ n: bigint }>
            >`SELECT COUNT(*) n FROM finance_records WHERE parentId=${r.id} AND status='POSTED'`;
            if (Number(used.n))
              throw new FinanceError('Reverse its allocations first.', 409);
          }
          if (r.kind === 'ALLOCATION') {
            const c = await record(tx, r.caseId!);
            const source = object(c.data.sourceAtReview);
            const [active] = await tx.$queryRaw<
              Array<{ id: string; status: string }>
            >`SELECT r.id,r.status FROM finance_sale_links l JOIN finance_records r ON r.id=l.caseId WHERE l.sourceKey=${String(source.key)}`;
            if (c.status === 'POSTED' || active?.status === 'POSTED')
              throw new FinanceError(
                'Reverse the confirmed sale before withdrawing its cost allocation.',
                409,
              );
            if (active?.status === 'DRAFT')
              await tx.$executeRaw`UPDATE finance_records SET revision=revision+1,updatedAt=NOW(3) WHERE id=${active.id}`;
          }
          if (r.kind === 'CASE') {
            const [a] = await tx.$queryRaw<
              Array<{ n: bigint }>
            >`SELECT COUNT(*) n FROM finance_records WHERE caseId=${r.id} AND status='POSTED'`;
            if (Number(a.n))
              throw new FinanceError(
                'Withdraw the draft’s allocations first.',
                409,
              );
          }
          await tx.$executeRaw`UPDATE finance_records SET status='VOID',revision=revision+1,updatedAt=NOW(3) WHERE id=${r.id}`;
        }
        after = { reason };
      } else if (action === 'close' || action === 'reopen') {
        const period = monthRange(data.month),
          reason = text(data.reason, 2000);
        await tx.$queryRaw`SELECT id FROM finance_control WHERE id=1 FOR UPDATE`;
        if (
          action === 'reopen' &&
          !['L1', 'superadmin'].includes(actor.userStatus || '')
        )
          throw new FinanceError('Only a super admin can reopen a month.', 403);
        if (action === 'close') {
          if (period.to > new Date())
            throw new FinanceError('Close a month only after it has ended.');
          const [draft] = await tx.$queryRaw<
            Array<{ n: bigint }>
          >`SELECT COUNT(*) n FROM finance_records WHERE kind='CASE' AND status='DRAFT' AND effectiveAt>=${period.from} AND effectiveAt<${period.to}`;
          if (Number(draft.n))
            throw new FinanceError(
              'Resolve the draft reconciliations for this month before closing.',
              409,
            );
          if (data.scopeReviewed !== true)
            throw new FinanceError(
              'Review the scope and missing evidence before closing.',
            );
        }
        const status = action === 'close' ? 'CLOSED' : 'OPEN';
        await tx.$executeRaw`INSERT INTO finance_periods(month,status,closedBy,reason) VALUES(${period.month},${status},${actor.pidUser},${reason}) ON DUPLICATE KEY UPDATE status=${status},closedBy=${actor.pidUser},reason=${reason},updatedAt=NOW(3)`;
        const journal = await tx.$queryRaw<
          Array<Record<string, unknown>>
        >`SELECT id,recordId,productNgn,exchangeNgn,feeNgn,domesticNgn,shippingNgn,otherNgn,overheadNgn,netSalesNgn,contributionNgn FROM finance_journal WHERE occurredAt>=${period.from} AND occurredAt<${period.to} ORDER BY id`;
        after = {
          month: period.month,
          status,
          reason,
          entries: journal.length,
          ledgerHash: createHash('sha256')
            .update(JSON.stringify(journal))
            .digest('hex'),
        };
      } else if (action === 'configuration') {
        const next: Record<string, string | number> = {};
        for (const k of [
          'phoneMarkupRmb',
          'phoneDeliveryRmb',
          'laptopMarkupRmb',
          'laptopDeliveryRmb',
        ])
          next[k] = decimal(units(data[k]));
        for (const k of [
          'monthlyRegistrations',
          'monthlyOrdersLow',
          'monthlyOrdersHigh',
        ]) {
          const n = Number(data[k]);
          if (!Number.isSafeInteger(n) || n < 1 || n > 10000000)
            throw new FinanceError('Enter valid whole-number targets.');
          next[k] = n;
        }
        if (Number(next.monthlyOrdersLow) > Number(next.monthlyOrdersHigh))
          throw new FinanceError(
            'The lower order target must not exceed the upper target.',
          );
        const [config] = await tx.$queryRaw<
          Array<{ data: unknown; revision: number }>
        >`SELECT data,revision FROM finance_configuration WHERE id=1`;
        if (config.revision !== data.revision)
          throw new FinanceError(
            'These settings changed. Refresh before saving.',
            409,
          );
        before = config;
        after = next;
        await tx.$executeRaw`UPDATE finance_configuration SET data=${JSON.stringify(next)},revision=revision+1,updatedBy=${actor.pidUser},updatedAt=NOW(3) WHERE id=1`;
      } else throw new FinanceError('Choose a valid finance action.');
      await tx.$executeRaw`INSERT INTO finance_events(id,requestKey,recordId,action,actorId,details) VALUES(${randomUUID()},${requestKey},${id},${action},${actor.pidUser},${JSON.stringify({ hash, before, after: after || data })})`;
      await tx.$executeRaw`UPDATE finance_control SET revision=revision+1,updatedAt=NOW(3) WHERE id=1`;
      return { id, replayed: false };
    },
    { maxWait: 10000, timeout: 20000 },
  );
}
