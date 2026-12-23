import { createHash, randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  WarrantyError,
  assertCoverage,
  coveragePolicyVersion,
  deliveryLegs,
  deviceKind,
  integer,
  isoDay,
  parseFault,
  parseLines,
  record,
  stages,
  terminal,
  text,
  transitions,
  type Fault,
  type QuoteLine,
  type Stage,
} from './policy';
type SQL = Pick<Prisma.TransactionClient, '$queryRaw' | '$executeRaw'>;
export type WarrantyActor = {
  id: string;
  kind: 'CUSTOMER' | 'ADMIN';
  canEdit?: boolean;
  canFinance?: boolean;
};
type Entitlement = {
  id: string;
  customerId: string;
  salePidStore: string | null;
  unitIndex: number;
  productId: string | null;
  productName: string;
  kind: 'phone' | 'laptop';
  purchaseReference: string;
  serial: string;
  warrantyMonths: number | null;
  policyVersion: string | null;
  conditionSnapshot: string | null;
  deliveredAt: Date | null;
  verifiedAt: Date | null;
  verifiedBy: string | null;
  verificationEvidence: string | null;
  overrideReason: string | null;
  replacementSerial: string | null;
};
type Claim = {
  id: string;
  reference: string;
  customerId: string;
  entitlementId: string;
  activeUnitKey: string | null;
  requestKey: string;
  requestHash: string;
  stage: Stage;
  fault: Fault;
  revision: number;
  assignedTo: string | null;
  nextUpdateAt: Date | null;
  submittedAt: Date | null;
  eligibility: string;
  eligibilityReason: string | null;
  outcome: string | null;
  remedy: string | null;
  createdAt: Date;
  updatedAt: Date;
};
type Quote = {
  id: string;
  claimId: string;
  version: number;
  costLines: QuoteLine[];
  resumeStage: Stage;
  totalMinor: bigint | number;
  currency: string;
  status: string;
  acceptedAt: Date | null;
  acceptedBy: string | null;
  paidAt: Date | null;
  paymentReference: string | null;
  paymentEvidence: string | null;
  verifiedBy: string | null;
};
const decode = <T>(value: T | string): T =>
  typeof value === 'string' ? JSON.parse(value) : value;
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const unitKey = (e: Entitlement) =>
  e.salePidStore
    ? `sale:${e.salePidStore}:${e.unitIndex}`
    : `invoice:${hash(`${e.purchaseReference.toLowerCase()}|${e.unitIndex}`)}`;
function edit(actor: WarrantyActor) {
  if (actor.kind === 'ADMIN' && !actor.canEdit)
    throw new WarrantyError(403, 'Editing warranty claims is not permitted.');
}
function finance(actor: WarrantyActor) {
  if (actor.kind !== 'ADMIN' || !actor.canFinance)
    throw new WarrantyError(403, 'Warranty finance permission is required.');
}
async function caseRow(
  db: SQL,
  actor: WarrantyActor,
  id: string,
  lock = false,
) {
  const rows = lock
    ? await db.$queryRaw<
        Claim[]
      >`SELECT * FROM warranty_claims WHERE id=${id} FOR UPDATE`
    : await db.$queryRaw<Claim[]>`SELECT * FROM warranty_claims WHERE id=${id}`;
  const claim = rows[0];
  if (
    !claim ||
    (actor.kind === 'ADMIN' && !claim.submittedAt) ||
    (actor.kind === 'CUSTOMER' && claim.customerId !== actor.id)
  )
    throw new WarrantyError(404, 'Warranty claim not found.');
  claim.fault = decode(claim.fault);
  return claim;
}
async function entitlement(db: SQL, id: string) {
  const [e] = await db.$queryRaw<
    Entitlement[]
  >`SELECT * FROM warranty_entitlements WHERE id=${id}`;
  if (!e) throw new WarrantyError(409, 'Purchase verification is unavailable.');
  return e;
}
async function event(
  db: SQL,
  actor: WarrantyActor,
  c: Claim,
  kind: string,
  body: string,
  internal = false,
) {
  await db.$executeRaw`INSERT INTO warranty_events(claimId,actorId,actorKind,kind,stage,body,internal) VALUES(${c.id},${actor.id},${actor.kind},${kind},${c.stage},${body},${internal})`;
  if (!internal && c.stage !== 'DRAFT' && (kind !== 'cancel' || c.submittedAt))
    await db.$executeRaw`INSERT INTO warranty_notifications(claimId,eventId) SELECT ${c.id},LAST_INSERT_ID()`;
}
async function latestQuote(db: SQL, id: string) {
  const [q] = await db.$queryRaw<
    Quote[]
  >`SELECT * FROM warranty_quotes WHERE claimId=${id} ORDER BY version DESC LIMIT 1 FOR UPDATE`;
  if (q) {
    q.costLines = decode(q.costLines);
    q.totalMinor = Number(q.totalMinor);
  }
  return q;
}
async function ensureCosts(db: SQL, id: string, noFees: unknown) {
  const q = await latestQuote(db, id);
  if (!q) {
    if (noFees !== true)
      throw new WarrantyError(
        409,
        'Confirm that no customer fees are due, or issue a cost quote first.',
      );
    return;
  }
  if (
    q.status !== 'WAIVED' &&
    (q.status !== 'ACCEPTED' || (Number(q.totalMinor) > 0 && !q.paidAt))
  )
    throw new WarrantyError(
      409,
      'The latest costs must be accepted and any payment verified before arranging delivery.',
    );
}
async function limit(db: SQL, actor: WarrantyActor) {
  const [row] = await db.$queryRaw<
    Array<{ n: bigint }>
  >`SELECT COUNT(*) AS n FROM warranty_claims WHERE customerId=${actor.id} AND createdAt>DATE_SUB(NOW(3),INTERVAL 1 DAY)`;
  if (Number(row.n) >= 12)
    throw new WarrantyError(
      429,
      'You have reached today’s claim limit. Contact our team for help.',
    );
}
export function warrantyStore(db: PrismaClient) {
  return {
    async purchases(actor: WarrantyActor) {
      if (actor.kind !== 'CUSTOMER')
        throw new WarrantyError(403, 'Customer access required.');
      const rows = await db.$queryRaw<
        Array<{
          pidStore: string;
          product_name: string;
          quantity: string;
          status: string;
          category: string | null;
          conditionSnapshot: string | null;
          items: unknown;
          invoiceShopSnapshot: unknown;
        }>
      >`SELECT s.pidStore,s.product_name,s.quantity,s.status,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(ii.shopSnapshot,'$.productCategory')),p.productCategory) AS category,p.productCondition AS conditionSnapshot,c.items,ii.shopSnapshot AS invoiceShopSnapshot FROM store_sales s LEFT JOIN store p ON p.pidProduct=s.pidProduct LEFT JOIN invoice_items ii ON ii.shopSaleId=s.pidStore LEFT JOIN shop_checkouts c ON c.reference=s.ext1 AND c.status='PAID' WHERE s.pidUser=${actor.id} AND s.status IN ('PAID','PROCESSING','SHIPPED','DELIVERED','COMPLETED') ORDER BY s.createdAt DESC LIMIT 200`;
      return rows
        .filter((r) => deviceKind(r.category))
        .map((r) => ({
          salePidStore: r.pidStore,
          productName: r.product_name,
          quantity: Math.min(100, Math.max(1, Number(r.quantity) || 1)),
          kind: deviceKind(r.category),
          status: r.status,
        }));
    },
    async list(actor: WarrantyActor) {
      return actor.kind === 'ADMIN'
        ? db.$queryRaw`SELECT c.id,c.reference,c.stage,c.revision,c.assignedTo,c.nextUpdateAt,c.eligibility,c.createdAt,c.updatedAt,e.productName,e.kind,u.userEmail AS customerEmail FROM warranty_claims c JOIN warranty_entitlements e ON e.id=c.entitlementId LEFT JOIN users u ON u.pidUser=c.customerId WHERE c.submittedAt IS NOT NULL ORDER BY c.updatedAt DESC LIMIT 250`
        : db.$queryRaw`SELECT c.id,c.reference,c.stage,c.revision,c.nextUpdateAt,c.eligibility,c.createdAt,c.updatedAt,e.productName,e.kind FROM warranty_claims c JOIN warranty_entitlements e ON e.id=c.entitlementId WHERE c.customerId=${actor.id} ORDER BY c.updatedAt DESC LIMIT 100`;
    },
    async read(actor: WarrantyActor, id: string) {
      const c = await caseRow(db, actor, id);
      const e = await entitlement(db, c.entitlementId);
      const events =
        actor.kind === 'ADMIN'
          ? await db.$queryRaw`SELECT id,actorKind,kind,stage,body,internal,createdAt FROM warranty_events WHERE claimId=${id} ORDER BY id ASC LIMIT 500`
          : await db.$queryRaw`SELECT id,actorKind,kind,stage,body,createdAt FROM warranty_events WHERE claimId=${id} AND internal=FALSE ORDER BY id ASC LIMIT 500`;
      const quotes = await db.$queryRaw<
        Quote[]
      >`SELECT * FROM warranty_quotes WHERE claimId=${id} ORDER BY version DESC`;
      const shipments =
        await db.$queryRaw`SELECT id,leg,carrier,trackingReference,trackingUrl,status,evidence,createdAt FROM warranty_shipments WHERE claimId=${id} ORDER BY createdAt ASC`;
      const files =
        await db.$queryRaw`SELECT id,name,resourceType,bytes,createdAt FROM warranty_evidence WHERE claimId=${id} AND status='READY' ORDER BY createdAt ASC`;
      const notifications =
        actor.kind === 'ADMIN'
          ? await db.$queryRaw`SELECT status,COUNT(*) AS count FROM warranty_notifications WHERE claimId=${id} GROUP BY status`
          : [];
      return {
        claim: c,
        entitlement:
          actor.kind === 'CUSTOMER'
            ? {
                ...e,
                verificationEvidence: undefined,
                verifiedBy: undefined,
                overrideReason: undefined,
              }
            : e,
        events,
        quotes: quotes.map((q) => ({
          ...q,
          costLines: decode(q.costLines),
          totalMinor: Number(q.totalMinor),
          ...(actor.kind === 'CUSTOMER'
            ? { paymentEvidence: undefined, verifiedBy: undefined }
            : {}),
        })),
        shipments,
        files,
        notifications,
        canEdit: actor.kind === 'CUSTOMER' || !!actor.canEdit,
        canFinance: !!actor.canFinance,
      };
    },
    async create(actor: WarrantyActor, input: Record<string, unknown>) {
      if (actor.kind !== 'CUSTOMER')
        throw new WarrantyError(403, 'Only customers can open claims.');
      const key = text(input.requestKey, 'request key', 100, 16);
      if (!/^[a-zA-Z0-9_-]+$/.test(key))
        throw new WarrantyError(400, 'Invalid request key.');
      const fault = parseFault(input.fault, true);
      const unit = integer(input.unitIndex ?? 1, 'device number', 1, 100);
      const saleId =
        typeof input.salePidStore === 'string' && input.salePidStore
          ? text(input.salePidStore, 'purchase', 191)
          : null;
      const requestHash = hash(JSON.stringify({ fault, unit, saleId }));
      return db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pidUser FROM users WHERE pidUser=${actor.id} FOR UPDATE`;
        const [existing] = await tx.$queryRaw<
          Claim[]
        >`SELECT * FROM warranty_claims WHERE customerId=${actor.id} AND requestKey=${key}`;
        if (existing) {
          if (existing.requestHash !== requestHash)
            throw new WarrantyError(
              409,
              'This request key belongs to another draft. Refresh before starting a new claim.',
            );
          return { id: existing.id };
        }
        await limit(tx, actor);
        let e: Entitlement | undefined;
        let months: number | null = null,
          condition = '',
          policy: string | null = null,
          name = fault.productName,
          kind = fault.kind,
          productId: string | null = null;
        if (saleId) {
          const [sale] = await tx.$queryRaw<
            Array<{
              pidStore: string;
              pidProduct: string;
              product_name: string;
              quantity: string;
              status: string;
              ext1: string | null;
              category: string | null;
              items: unknown;
              invoiceShopSnapshot: unknown;
            }>
          >`SELECT s.*,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(ii.shopSnapshot,'$.productCategory')),p.productCategory) AS category,c.items,ii.shopSnapshot AS invoiceShopSnapshot FROM store_sales s LEFT JOIN store p ON p.pidProduct=s.pidProduct LEFT JOIN invoice_items ii ON ii.shopSaleId=s.pidStore LEFT JOIN shop_checkouts c ON c.reference=s.ext1 AND c.status='PAID' WHERE s.pidStore=${saleId} AND s.pidUser=${actor.id} FOR UPDATE`;
          if (
            !sale ||
            ![
              'PAID',
              'PROCESSING',
              'SHIPPED',
              'DELIVERED',
              'COMPLETED',
            ].includes(sale.status) ||
            unit > Number(sale.quantity)
          )
            throw new WarrantyError(
              404,
              'This retail purchase or device number could not be matched.',
            );
          const items = decode<unknown>(sale.items as unknown);
          const item = Array.isArray(items)
            ? items.find((x) => x.pidProduct === sale.pidProduct)
            : null;
          const savedInvoice = decode<any>(sale.invoiceShopSnapshot);
          const sold = item?.warrantySnapshot || savedInvoice?.warrantySnapshot;
          kind =
            deviceKind(sold?.kind) || deviceKind(sale.category) || fault.kind;
          if (!deviceKind(sold?.kind) && !deviceKind(sale.category))
            throw new WarrantyError(
              400,
              'Use manual purchase verification for an archived phone or laptop.',
            );
          fault.purchaseReference = sale.ext1 || sale.pidStore;
          name = sale.product_name;
          productId = sale.pidProduct;
          if (sold && [3, 6, 12, 24, 36].includes(sold.months)) {
            months = sold.months;
            policy = String(sold.policyVersion || '');
            condition = String(sold.condition || '');
          }
          [e] = await tx.$queryRaw<
            Entitlement[]
          >`SELECT * FROM warranty_entitlements WHERE salePidStore=${saleId} AND unitIndex=${unit} FOR UPDATE`;
        }
        if (!saleId) {
          [e] = await tx.$queryRaw<
            Entitlement[]
          >`SELECT * FROM warranty_entitlements WHERE customerId=${actor.id} AND salePidStore IS NULL AND purchaseReference=${fault.purchaseReference} AND unitIndex=${unit} ORDER BY createdAt LIMIT 1 FOR UPDATE`;
          if (e) {
            name = e.productName;
            kind = e.kind;
          }
        }
        if (!e) {
          const eid = randomUUID();
          await tx.$executeRaw`INSERT INTO warranty_entitlements(id,customerId,salePidStore,unitIndex,productId,productName,kind,purchaseReference,serial,warrantyMonths,policyVersion,conditionSnapshot) VALUES(${eid},${actor.id},${saleId},${unit},${productId},${name},${kind},${fault.purchaseReference},${fault.serial},${months},${policy},${condition})`;
          e = await entitlement(tx, eid);
        }
        if (e.customerId !== actor.id)
          throw new WarrantyError(404, 'Purchase unavailable.');
        const active = unitKey(e);
        const [open] = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM warranty_claims WHERE activeUnitKey=${active}`;
        if (open)
          throw new WarrantyError(
            409,
            'An active claim already exists for this device. Open the existing case.',
          );
        const id = randomUUID(),
          reference =
            'SI-WAR-' +
            randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
        await tx.$executeRaw`INSERT INTO warranty_claims(id,reference,customerId,entitlementId,activeUnitKey,requestKey,requestHash,stage,fault) VALUES(${id},${reference},${actor.id},${e.id},${active},${key},${requestHash},'DRAFT',${JSON.stringify({ ...fault, kind, productName: name })})`;
        const c = await caseRow(tx, actor, id);
        await event(
          tx,
          actor,
          c,
          'DRAFT',
          'Draft created. No return or collection has been approved.',
        );
        return { id };
      });
    },
    async mutate(
      actor: WarrantyActor,
      id: string,
      input: Record<string, unknown>,
    ) {
      edit(actor);
      const action = text(input.action, 'action', 30);
      const revision = integer(input.revision, 'revision', 1);
      return db.$transaction(async (tx) => {
        if (actor.kind === 'CUSTOMER') {
          await tx.$queryRaw`SELECT pidUser FROM users WHERE pidUser=${actor.id} FOR UPDATE`;
          const [rate] = await tx.$queryRaw<
            Array<{ n: bigint }>
          >`SELECT COUNT(*) AS n FROM warranty_events WHERE actorId=${actor.id} AND createdAt>DATE_SUB(NOW(3),INTERVAL 10 MINUTE)`;
          if (Number(rate.n) >= 60)
            throw new WarrantyError(
              429,
              'Too many updates. Please wait a few minutes before trying again.',
            );
        }
        const c = await caseRow(tx, actor, id, true);
        if (c.revision !== revision)
          throw new WarrantyError(
            409,
            'This case has changed. Reload before saving.',
          );
        if (
          process.env.WARRANTY_FEZ_ENABLED === '1' &&
          !['note', 'reply', 'assign'].includes(action)
        ) {
          const [booking] = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT id FROM warranty_fez_jobs WHERE claimId=${id} AND status IN ('BOOK_QUEUED','BOOKING','UNCERTAIN') LIMIT 1`;
          if (booking)
            throw new WarrantyError(
              409,
              'A Fez booking is queued or needs reconciliation. Resolve that request before changing costs, eligibility, shipments or stages.',
            );
        }
        const e = await entitlement(tx, c.entitlementId);
        const note = () => text(input.note, 'case update', 4000, 10);
        let internal = false,
          body = '',
          kind = action;
        if (action === 'draft') {
          if (actor.kind !== 'CUSTOMER' || c.stage !== 'DRAFT')
            throw new WarrantyError(409, 'Only your draft can be edited.');
          c.fault = parseFault(input.fault, true);
          if (c.fault.kind !== e.kind || c.fault.productName !== e.productName)
            throw new WarrantyError(400, 'Keep the verified product identity.');
          await tx.$executeRaw`UPDATE warranty_claims SET fault=${JSON.stringify(c.fault)} WHERE id=${id}`;
          body = 'Draft saved.';
        } else if (action === 'submit') {
          if (
            actor.kind !== 'CUSTOMER' ||
            c.stage !== 'DRAFT' ||
            input.termsAcknowledged !== true
          )
            throw new WarrantyError(
              400,
              'Review and acknowledge the return instructions before submitting.',
            );
          c.fault = parseFault(c.fault);
          c.stage = 'SUBMITTED';
          await tx.$executeRaw`UPDATE warranty_claims SET submittedAt=NOW(3) WHERE id=${id}`;
          body =
            'Claim submitted. Our team will verify the purchase and reported fault. Do not send the device until return instructions are confirmed.';
        } else if (action === 'reply' || action === 'note') {
          if (c.stage === 'DRAFT')
            throw new WarrantyError(
              409,
              'Submit the draft before sending messages.',
            );
          internal = action === 'note';
          if (internal && actor.kind !== 'ADMIN')
            throw new WarrantyError(403, 'Private staff notes are restricted.');
          body = note();
        } else if (action === 'cancel') {
          if (
            actor.kind !== 'CUSTOMER' ||
            !['DRAFT', 'SUBMITTED', 'INFORMATION'].includes(c.stage)
          )
            throw new WarrantyError(
              409,
              'Contact our team to cancel a case already in progress.',
            );
          c.stage = 'CANCELLED';
          body = 'Cancelled by the customer.';
        } else {
          if (actor.kind !== 'ADMIN' || c.stage === 'DRAFT')
            throw new WarrantyError(403, 'Staff access required.');
          if (action === 'verify') {
            const months = integer(input.months, 'warranty months', 1, 36);
            if (![3, 6, 12, 24, 36].includes(months))
              throw new WarrantyError(
                400,
                'Choose a supported warranty period.',
              );
            if (e.warrantyMonths !== null && e.warrantyMonths !== months)
              throw new WarrantyError(
                409,
                'The sold warranty duration is preserved. Record an exceptional coverage override separately.',
              );
            const delivery = isoDay(
              input.deliveredAt,
              'verified delivery date',
            );
            const proof = text(
              input.evidence,
              'purchase and delivery evidence',
              3000,
              25,
            );
            if (c.submittedAt && delivery > c.submittedAt)
              throw new WarrantyError(
                400,
                'Delivery cannot be later than the submitted claim.',
              );
            if (!e.salePidStore && input.invoiceVerified !== true)
              throw new WarrantyError(
                400,
                'Verify that the invoice is a Sure Imports retail phone or laptop purchase.',
              );
            const serial = text(input.serial, 'verified serial/IMEI', 100, 3);
            await tx.$executeRaw`UPDATE warranty_entitlements SET warrantyMonths=${months},policyVersion=COALESCE(policyVersion,${coveragePolicyVersion + '-verified-legacy'}),deliveredAt=${delivery},serial=${serial},verifiedAt=NOW(3),verifiedBy=${actor.id},verificationEvidence=${proof},updatedAt=NOW(3) WHERE id=${e.id}`;
            c.eligibility = 'VERIFIED';
            body = 'Purchase, device identity and warranty dates verified.';
            internal = true;
          } else if (action === 'eligibility') {
            const decision = text(input.decision, 'coverage decision', 20);
            if (!['ELIGIBLE', 'NOT_ELIGIBLE'].includes(decision))
              throw new WarrantyError(400, 'Choose a coverage decision.');
            body = note();
            if (decision === 'ELIGIBLE') {
              try {
                assertCoverage(
                  {
                    verifiedAt: e.verifiedAt,
                    deliveredAt: e.deliveredAt,
                    months: e.warrantyMonths,
                  },
                  c.submittedAt!,
                );
              } catch (error) {
                if (!e.verifiedAt || input.override !== true) throw error;
                const reason = text(
                  input.overrideReason,
                  'coverage override reason',
                  2000,
                  25,
                );
                await tx.$executeRaw`UPDATE warranty_entitlements SET overrideReason=${reason} WHERE id=${e.id}`;
                body += '\nExceptional coverage authorised: ' + reason;
              }
            }
            c.eligibility = decision;
            await tx.$executeRaw`UPDATE warranty_claims SET eligibilityReason=${body} WHERE id=${id}`;
          } else if (action === 'assign') {
            const assignee = text(input.assignedTo ?? '', 'assignee', 191, 0);
            if (assignee) {
              const [admin] = await tx.$queryRaw<
                Array<{ pidUser: string }>
              >`SELECT pidUser FROM admin WHERE pidUser=${assignee}`;
              if (!admin)
                throw new WarrantyError(
                  400,
                  'Choose an existing administrator.',
                );
            }
            const date = input.nextUpdateAt
              ? isoDay(input.nextUpdateAt, 'next update', true)
              : null;
            await tx.$executeRaw`UPDATE warranty_claims SET assignedTo=${assignee || null},nextUpdateAt=${date} WHERE id=${id}`;
            body = 'Case assignment and next update date changed.';
            internal = true;
          } else if (action === 'quote') {
            finance(actor);
            if (
              !['APPROVED', 'COSTS', 'INSPECTION', 'REPAIR'].includes(c.stage)
            )
              throw new WarrantyError(
                409,
                'Approve the return or complete inspection before quoting costs.',
              );
            const lines = parseLines(input.lines),
              total = lines
                .filter((l) => l.payer === 'CUSTOMER')
                .reduce((sum, l) => sum + l.amountMinor, 0);
            integer(total, 'total', 0, 1000000000);
            const previous = await latestQuote(tx, id);
            if (previous?.paidAt)
              throw new WarrantyError(
                409,
                'A paid quote cannot be replaced. Reconcile that payment with finance before changing costs.',
              );
            if (previous)
              await tx.$executeRaw`UPDATE warranty_quotes SET status='SUPERSEDED' WHERE id=${previous.id}`;
            await tx.$executeRaw`INSERT INTO warranty_quotes(id,claimId,version,costLines,totalMinor,resumeStage) VALUES(${randomUUID()},${id},${(previous?.version || 0) + 1},${JSON.stringify(lines)},${total},${c.stage === 'COSTS' ? previous?.resumeStage || 'APPROVED' : c.stage})`;
            body =
              'An itemised cost quote is ready for your review. Charges require your acceptance.';
            c.stage = 'COSTS';
          } else if (action === 'payment' || action === 'waive') {
            finance(actor);
            const q = await latestQuote(tx, id);
            if (!q) throw new WarrantyError(409, 'There is no current quote.');
            body = note();
            if (action === 'waive') {
              if (q.paidAt)
                throw new WarrantyError(
                  409,
                  'A paid charge requires financial reconciliation, not a waiver.',
                );
              await tx.$executeRaw`UPDATE warranty_quotes SET status='WAIVED',verifiedBy=${actor.id},paymentEvidence=${body} WHERE id=${q.id}`;
            } else {
              if (q.status !== 'ACCEPTED' || q.paidAt)
                throw new WarrantyError(
                  409,
                  'Only an accepted, unpaid quote can be verified.',
                );
              const ref = text(
                input.reference,
                'bank/provider reference',
                191,
                5,
              );
              const amount = integer(input.amountMinor, 'received amount', 1);
              if (amount !== Number(q.totalMinor))
                throw new WarrantyError(
                  400,
                  'The verified payment must match the accepted quote exactly.',
                );
              await tx.$executeRaw`UPDATE warranty_quotes SET paidAt=NOW(3),paymentReference=${ref},paymentEvidence=${body},verifiedBy=${actor.id} WHERE id=${q.id}`;
            }
            await event(tx, actor, c, 'FINANCE_RECORD', body, true);
            c.stage = q.resumeStage || 'APPROVED';
            body =
              action === 'waive'
                ? 'The quoted customer fees were waived.'
                : 'Payment verified against the accepted cost quote.';
          } else if (action === 'shipment') {
            if (
              ![
                'APPROVED',
                'PICKUP',
                'COLLECTED',
                'INSPECTION',
                'CHINA_OUTBOUND',
                'CHINA_RECEIVED',
                'REPAIR',
                'NIGERIA_RETURN',
                'QUALITY_CHECK',
                'REDELIVERY',
              ].includes(c.stage)
            )
              throw new WarrantyError(
                409,
                'Approve the return before recording shipments.',
              );
            const leg = text(input.leg, 'shipment leg', 30);
            if (!deliveryLegs.includes(leg as (typeof deliveryLegs)[number]))
              throw new WarrantyError(400, 'Choose a shipment leg.');
            if (leg === 'PICKUP' || leg === 'REDELIVERY')
              await ensureCosts(tx, id, input.noFees);
            if (
              c.fault.batteryRisk &&
              !text(
                input.carrierClearance ?? '',
                'carrier battery-handling clearance',
                2000,
                15,
              )
            )
              throw new WarrantyError(
                400,
                'Record carrier clearance for this battery fault.',
              );
            const carrier = text(input.carrier, 'carrier', 80),
              ref = text(input.reference, 'tracking reference', 160, 3),
              status = text(input.status, 'shipment status', 30);
            if (
              ![
                'SCHEDULED',
                'COLLECTED',
                'IN_TRANSIT',
                'DELIVERED',
                'FAILED',
                'CANCELLED',
              ].includes(status)
            )
              throw new WarrantyError(400, 'Choose a shipment status.');
            const url = text(input.url ?? '', 'tracking URL', 1000, 0);
            if (url && new URL(url).protocol !== 'https:')
              throw new WarrantyError(400, 'Use an HTTPS tracking link.');
            const proof = note();
            const [shipment] = await tx.$queryRaw<
              Array<{ id: string; claimId: string }>
            >`SELECT id,claimId FROM warranty_shipments WHERE carrier=${carrier} AND trackingReference=${ref} AND leg=${leg} FOR UPDATE`;
            if (shipment && shipment.claimId !== id)
              throw new WarrantyError(
                409,
                'This tracking reference is already assigned to another case.',
              );
            if (shipment)
              await tx.$executeRaw`UPDATE warranty_shipments SET status=${status},evidence=${proof},trackingUrl=${url || null} WHERE id=${shipment.id}`;
            else
              await tx.$executeRaw`INSERT INTO warranty_shipments(id,claimId,leg,carrier,trackingReference,trackingUrl,status,evidence) VALUES(${randomUUID()},${id},${leg},${carrier},${ref},${url || null},${status},${proof})`;
            body = `${leg.replaceAll('_', ' ')} · ${carrier} · ${ref} · ${status.replaceAll('_', ' ')}\n${proof}`;
          } else if (action === 'stage') {
            const stage = text(input.stage, 'next stage', 30) as Stage;
            if (!(stage in stages) || !transitions[c.stage].includes(stage))
              throw new WarrantyError(409, 'That stage change is not allowed.');
            body = note();
            if (stage === 'COSTS')
              throw new WarrantyError(
                409,
                'Issue an itemised cost quote to request approval.',
              );
            if (
              [
                'APPROVED',
                'PICKUP',
                'CHINA_OUTBOUND',
                'CHINA_RECEIVED',
                'REPAIR',
                'NIGERIA_RETURN',
                'QUALITY_CHECK',
                'REDELIVERY',
              ].includes(stage) &&
              c.eligibility !== 'ELIGIBLE'
            )
              throw new WarrantyError(
                409,
                'Record an eligible coverage decision first.',
              );
            if (c.stage === 'COSTS' && stage !== 'CANCELLED') {
              const quote = await latestQuote(tx, id);
              if (stage !== quote?.resumeStage)
                throw new WarrantyError(
                  409,
                  'Resume the stage recorded on the current quote.',
                );
              await ensureCosts(tx, id, input.noFees);
            }
            if (['PICKUP', 'REDELIVERY'].includes(stage))
              await ensureCosts(tx, id, input.noFees);
            const leg = (
              {
                PICKUP: 'PICKUP',
                COLLECTED: 'PICKUP',
                CHINA_OUTBOUND: 'CHINA_OUTBOUND',
                NIGERIA_RETURN: 'NIGERIA_RETURN',
                REDELIVERY: 'REDELIVERY',
              } as Record<string, string>
            )[stage];
            if (leg) {
              const [row] = await tx.$queryRaw<
                Array<{ status: string }>
              >`SELECT status FROM warranty_shipments WHERE claimId=${id} AND leg=${leg} ORDER BY createdAt DESC LIMIT 1`;
              if (
                !row ||
                ['FAILED', 'CANCELLED'].includes(row.status) ||
                (stage === 'COLLECTED' &&
                  !['COLLECTED', 'IN_TRANSIT', 'DELIVERED'].includes(
                    row.status,
                  ))
              )
                throw new WarrantyError(
                  409,
                  'Record the matching shipment and confirmed progress first.',
                );
            }
            if (stage === 'INSPECTION' && input.identityConfirmed !== true)
              throw new WarrantyError(
                400,
                'Confirm the received device matches the claim and record its condition.',
              );
            if (stage === 'REPAIR') {
              const remedy = text(input.remedy || c.remedy, 'remedy', 20);
              if (!['REPAIR', 'REPLACEMENT'].includes(remedy))
                throw new WarrantyError(400, 'Choose repair or replacement.');
              await tx.$executeRaw`UPDATE warranty_claims SET remedy=${remedy} WHERE id=${id}`;
            }
            if (stage === 'QUALITY_CHECK' && c.remedy === 'REPLACEMENT') {
              const serial = text(
                input.replacementSerial,
                'replacement serial',
                100,
                3,
              );
              await tx.$executeRaw`UPDATE warranty_entitlements SET replacementSerial=${serial} WHERE id=${e.id}`;
            }
            if (stage === 'RESOLVED') {
              const outcome = text(
                input.outcome,
                'resolution outcome',
                3000,
                20,
              );
              await tx.$executeRaw`UPDATE warranty_claims SET outcome=${outcome} WHERE id=${id}`;
              body += '\n' + outcome;
            }
            if (stage === 'DECLINED' && c.eligibility !== 'NOT_ELIGIBLE')
              throw new WarrantyError(
                409,
                'Record the reasoned not-eligible decision first.',
              );
            c.stage = stage;
          } else throw new WarrantyError(400, 'Unknown staff action.');
        }
        await tx.$executeRaw`UPDATE warranty_claims SET stage=${c.stage},eligibility=${c.eligibility},activeUnitKey=${terminal(c.stage) ? null : unitKey(e)},revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
        await event(tx, actor, c, kind, body, internal);
        return { ok: true };
      });
    },
    async accept(
      actor: WarrantyActor,
      id: string,
      input: Record<string, unknown>,
    ) {
      if (actor.kind !== 'CUSTOMER')
        throw new WarrantyError(403, 'Customer acceptance is required.');
      return db.$transaction(async (tx) => {
        if (actor.kind === 'CUSTOMER') {
          await tx.$queryRaw`SELECT pidUser FROM users WHERE pidUser=${actor.id} FOR UPDATE`;
          const [rate] = await tx.$queryRaw<
            Array<{ n: bigint }>
          >`SELECT COUNT(*) AS n FROM warranty_events WHERE actorId=${actor.id} AND createdAt>DATE_SUB(NOW(3),INTERVAL 10 MINUTE)`;
          if (Number(rate.n) >= 60)
            throw new WarrantyError(
              429,
              'Too many updates. Please wait a few minutes before trying again.',
            );
        }
        const c = await caseRow(tx, actor, id, true);
        if (c.revision !== integer(input.revision, 'revision', 1))
          throw new WarrantyError(409, 'Reload the current cost quote.');
        const q = await latestQuote(tx, id);
        if (
          !q ||
          q.id !== input.quoteId ||
          q.status !== 'PENDING' ||
          c.stage !== 'COSTS' ||
          input.accepted !== true
        )
          throw new WarrantyError(
            409,
            'Review and accept the latest itemised quote.',
          );
        await tx.$executeRaw`UPDATE warranty_quotes SET status='ACCEPTED',acceptedAt=NOW(3),acceptedBy=${actor.id} WHERE id=${q.id}`;
        await tx.$executeRaw`UPDATE warranty_claims SET revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
        await event(
          tx,
          actor,
          c,
          'COST_ACCEPTED',
          Number(q.totalMinor) > 0
            ? 'The customer accepted the itemised quote. Payment is awaiting verification.'
            : 'The customer accepted the itemised quote. No customer payment is due.',
        );
        return { ok: true };
      });
    },
    access: (actor: WarrantyActor, id: string) => caseRow(db, actor, id),
  };
}
