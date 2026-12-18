import { createHash, randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { WarrantyError, integer, text, record } from '../warranty/policy';
import type { WarrantyActor } from '../warranty/store';
import { fezShipmentPayload, type FezContact } from './protocol';
export type FezSQL = Pick<
  Prisma.TransactionClient,
  '$queryRaw' | '$executeRaw'
>;
export const decode = <T>(v: T | string): T =>
  typeof v === 'string' ? JSON.parse(v) : v;
export type FezJob = {
  id: string;
  accountKey: string | null;
  claimId: string;
  leg: 'PICKUP' | 'REDELIVERY';
  reference: string;
  status: string;
  input: any;
  payload: any;
  quoteTotalMinor: number | bigint | null;
  quoteExpiresAt: Date | null;
  authorizedTotalMinor: number | bigint | null;
  feeQuoteId: string | null;
  noFees: boolean;
  trackingId: string | null;
  attempts: number;
  attemptedAt: Date | null;
  providerStatus: string | null;
  providerAt: Date | null;
  lastError: string | null;
};
export async function fezCase(db: FezSQL, id: string, lock = false) {
  const rows = lock
    ? await db.$queryRaw<
        any[]
      >`SELECT * FROM warranty_claims WHERE id=${id} FOR UPDATE`
    : await db.$queryRaw<any[]>`SELECT * FROM warranty_claims WHERE id=${id}`;
  const c = rows[0];
  if (!c?.submittedAt) throw new WarrantyError(404, 'Warranty case not found.');
  c.fault = decode(c.fault);
  return c;
}
export async function assertFezGate(
  db: FezSQL,
  c: any,
  leg: string,
  noFees: boolean,
  expectedQuoteId?: string | null,
) {
  if (
    c.eligibility !== 'ELIGIBLE' ||
    c.stage !== (leg === 'PICKUP' ? 'APPROVED' : 'QUALITY_CHECK')
  )
    throw new WarrantyError(
      409,
      'The eligible case must be approved for collection, or pass quality checks for redelivery.',
    );
  const [e] = await db.$queryRaw<
    any[]
  >`SELECT verifiedAt FROM warranty_entitlements WHERE id=${c.entitlementId}`;
  if (!e?.verifiedAt)
    throw new WarrantyError(
      409,
      'Verify this purchase and coverage before booking.',
    );
  if (c.fault.batteryRisk)
    throw new WarrantyError(
      409,
      'Battery-risk returns require carrier-assisted manual booking and documented clearance.',
    );
  const [q] = await db.$queryRaw<
    any[]
  >`SELECT * FROM warranty_quotes WHERE claimId=${c.id} ORDER BY version DESC LIMIT 1`;
  if (expectedQuoteId !== undefined && (q?.id || null) !== expectedQuoteId)
    throw new WarrantyError(
      409,
      'The latest customer costs changed. Review the booking again.',
    );
  if (!q) {
    if (!noFees)
      throw new WarrantyError(
        409,
        'Explicitly confirm no customer fees are due, or issue an accepted quote.',
      );
  } else if (
    q.status !== 'WAIVED' &&
    !(q.status === 'ACCEPTED' && (Number(q.totalMinor) === 0 || q.paidAt))
  )
    throw new WarrantyError(
      409,
      'The latest costs must be accepted and payment verified or waived.',
    );
  return q?.id || null;
}
export async function fezAudit(
  db: FezSQL,
  claimId: string,
  actorId: string,
  body: string,
  internal = true,
) {
  const [c] = await db.$queryRaw<
    any[]
  >`SELECT stage FROM warranty_claims WHERE id=${claimId}`;
  await db.$executeRaw`INSERT INTO warranty_events(claimId,actorId,actorKind,kind,stage,body,internal) VALUES(${claimId},${actorId},${actorId === 'fez-worker' ? 'SYSTEM' : 'ADMIN'},'FEZ',${c.stage},${body},${internal})`;
  if (!internal)
    await db.$executeRaw`INSERT INTO warranty_notifications(claimId,eventId) SELECT ${claimId},LAST_INSERT_ID()`;
  await db.$executeRaw`UPDATE warranty_claims SET revision=revision+1,updatedAt=NOW(3) WHERE id=${claimId}`;
}
function parseContact(value: unknown): FezContact {
  const p = record(value);
  return {
    name: text(p.name, 'customer contact name', 200, 2),
    phone: text(p.phone, 'customer phone', 30, 7),
    email: text(p.email, 'customer email', 254, 5),
    address: text(p.address, 'street address', 1000, 5),
    city: text(p.city, 'city', 100, 2),
    state: text(p.state, 'state', 100, 2),
  };
}
export function fezBookingStore(
  db: PrismaClient,
  source: NodeJS.ProcessEnv = process.env,
) {
  const enabled = () => {
    if (source.WARRANTY_FEZ_ENABLED !== '1')
      throw new WarrantyError(404, 'Fez integration is not enabled.');
  };
  const staff = (a: WarrantyActor, finance = false) => {
    if (a.kind !== 'ADMIN' || !a.canEdit || (finance && !a.canFinance))
      throw new WarrantyError(
        403,
        'Warranty finance approval is required to authorise a carrier charge.',
      );
  };
  return {
    async read(actor: WarrantyActor, id: string) {
      enabled();
      staff({ ...actor, canEdit: true });
      const c = await fezCase(db, id);
      const [u] = await db.$queryRaw<
        any[]
      >`SELECT userFirstname,userLastname,userEmail FROM users WHERE pidUser=${c.customerId}`;
      const jobs = await db.$queryRaw<
        any[]
      >`SELECT id,leg,reference,status,input,quoteTotalMinor,quoteExpiresAt,trackingId,providerStatus,lastError,createdAt,payload FROM warranty_fez_jobs WHERE claimId=${id} ORDER BY createdAt DESC LIMIT 20`;
      return {
        jobs: jobs.map((j) => ({
          ...j,
          payload: undefined,
          input: decode(j.input),
          route: j.payload
            ? (() => {
                const p = decode<any>(j.payload)[0];
                return {
                  fromName: p.senderName,
                  fromPhone: p.senderPhone,
                  fromAddress: p.pickUpAddress,
                  toName: p.recipientName,
                  toPhone: p.recipientPhone,
                  toAddress: p.recipientAddress,
                };
              })()
            : null,
          quoteTotalMinor:
            j.quoteTotalMinor == null ? null : Number(j.quoteTotalMinor),
        })),
        customer: {
          name: [u?.userFirstname, u?.userLastname].filter(Boolean).join(' '),
          email: u?.userEmail || '',
          phone: c.fault.contactPhone,
          address: c.fault.address,
        },
        revision: c.revision,
        bookingEnabled: source.WARRANTY_FEZ_BOOKING_ENABLED === '1',
        canFinance: !!actor.canFinance,
      };
    },
    async change(
      actor: WarrantyActor,
      id: string,
      input: Record<string, unknown>,
    ) {
      enabled();
      staff(actor, input.action === 'book');
      return db.$transaction(async (tx) => {
        const c = await fezCase(tx, id, true);
        if (c.revision !== integer(input.revision, 'case revision', 1))
          throw new WarrantyError(
            409,
            'Reload the case before changing a Fez booking.',
          );
        const action = input.action;
        if (action === 'quote') {
          const requestKey = text(input.requestKey, 'request key', 100, 16);
          const leg = text(input.leg, 'shipment leg', 12);
          if (!['PICKUP', 'REDELIVERY'].includes(leg))
            throw new WarrantyError(400, 'Choose collection or redelivery.');
          if (
            c.eligibility !== 'ELIGIBLE' ||
            c.stage !== (leg === 'PICKUP' ? 'APPROVED' : 'QUALITY_CHECK')
          )
            throw new WarrantyError(
              409,
              'Approve the return or pass quality checks first.',
            );
          if (c.fault.batteryRisk)
            throw new WarrantyError(
              409,
              'Use manual carrier clearance and booking for battery-risk cases.',
            );
          const customer = parseContact(input.customer),
            weight = integer(
              input.weightKg,
              'billable packed kilograms',
              1,
              1000,
            ),
            value = integer(
              input.valueMinor,
              'declared NGN value',
              1,
              100000000000,
            );
          // Validate customer details without inventing the hub or contacting a carrier.
          if (
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email) ||
            !/^\+?[0-9 ()-]{7,30}$/.test(customer.phone)
          )
            throw new WarrantyError(
              400,
              'Confirm a valid contact email and phone.',
            );
          const data = { customer, weightKg: weight, valueMinor: value };
          const hash = createHash('sha256')
            .update(JSON.stringify({ leg, data }))
            .digest('hex');
          const [prior] = await tx.$queryRaw<
            any[]
          >`SELECT id,requestHash FROM warranty_fez_jobs WHERE claimId=${id} AND requestKey=${requestKey}`;
          if (prior) {
            if (prior.requestHash !== hash)
              throw new WarrantyError(
                409,
                'This retry belongs to different parcel details.',
              );
            return { id: prior.id };
          }
          const [old] = await tx.$queryRaw<
            any[]
          >`SELECT id FROM warranty_fez_jobs WHERE activeKey=${id + ':' + leg}`;
          if (old)
            throw new WarrantyError(
              409,
              'A Fez request already exists for this leg. Review or cancel the unbooked quote first.',
            );
          const [manual] = await tx.$queryRaw<
            any[]
          >`SELECT id FROM warranty_shipments WHERE claimId=${id} AND leg=${leg}`;
          if (manual)
            throw new WarrantyError(
              409,
              'A shipment is already recorded for this leg. Reconcile it before booking another.',
            );
          const jid = randomUUID(),
            reference = 'SIW-' + randomUUID().replaceAll('-', '');
          await tx.$executeRaw`INSERT INTO warranty_fez_jobs(id,claimId,leg,activeKey,requestKey,requestHash,reference,status,input,createdBy) VALUES(${jid},${id},${leg},${id + ':' + leg},${requestKey},${hash},${reference},'QUOTE_QUEUED',${JSON.stringify(data)},${actor.id})`;
          await fezAudit(
            tx,
            id,
            actor.id,
            'Requested a Fez quote for ' +
              leg.toLowerCase() +
              '. No shipment has been booked.',
          );
          return { id: jid };
        }
        const jid = text(input.jobId, 'Fez request', 36, 36);
        const [j] = await tx.$queryRaw<
          FezJob[]
        >`SELECT * FROM warranty_fez_jobs WHERE id=${jid} AND claimId=${id} FOR UPDATE`;
        if (!j) throw new WarrantyError(404, 'Fez request not found.');
        if (action === 'book') {
          if (source.WARRANTY_FEZ_BOOKING_ENABLED !== '1')
            throw new WarrantyError(
              409,
              'Live Fez shipment creation is disabled.',
            );
          if (
            j.status !== 'QUOTED' ||
            !j.quoteExpiresAt ||
            j.quoteExpiresAt < new Date() ||
            input.authoriseCharge !== true
          )
            throw new WarrantyError(
              409,
              'Obtain a current quote and explicitly authorise the Fez charge.',
            );
          const fee = await assertFezGate(tx, c, j.leg, input.noFees === true);
          if (
            integer(input.authorizedTotalMinor, 'authorised Fez total', 1) !==
            Number(j.quoteTotalMinor)
          )
            throw new WarrantyError(
              409,
              'Review the exact current carrier quote.',
            );
          await tx.$executeRaw`UPDATE warranty_fez_jobs SET status='BOOK_QUEUED',authorizedTotalMinor=quoteTotalMinor,feeQuoteId=${fee},noFees=${input.noFees === true},availableAt=NOW(3),updatedAt=NOW(3) WHERE id=${jid}`;
          await fezAudit(
            tx,
            id,
            actor.id,
            'Authorised the quoted Fez carrier charge. Booking is queued, not yet confirmed.',
          );
        } else if (action === 'cancel') {
          if (
            !['QUOTE_QUEUED', 'QUOTED', 'FAILED', 'BOOK_QUEUED'].includes(
              j.status,
            ) ||
            j.attemptedAt
          )
            throw new WarrantyError(
              409,
              'This request may already have reached Fez. Reconcile it with the carrier; do not duplicate it.',
            );
          await tx.$executeRaw`UPDATE warranty_fez_jobs SET status='CANCELLED',activeKey=NULL,updatedAt=NOW(3) WHERE id=${jid}`;
          await fezAudit(
            tx,
            id,
            actor.id,
            'Cancelled an unbooked Fez request. No carrier cancellation was requested.',
          );
        } else if (action === 'reconcile') {
          if (!['UNCERTAIN', 'BOOKED'].includes(j.status))
            throw new WarrantyError(
              409,
              'Only an uncertain or booked shipment can be reconciled.',
            );
          await tx.$executeRaw`UPDATE warranty_fez_jobs SET availableAt=NOW(3),lastCheckedAt=NULL WHERE id=${jid}`;
          await fezAudit(
            tx,
            id,
            actor.id,
            'Requested a read-only Fez reconciliation. No new shipment will be created.',
          );
        } else throw new WarrantyError(400, 'Unknown Fez action.');
        return { id: jid };
      });
    },
  };
}
