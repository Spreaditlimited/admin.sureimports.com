import { fezAccountKey } from './config';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { createFezClient, FezApiError, type FezClient } from './client';
import {
  assertFezGate,
  decode,
  fezAudit,
  fezCase,
  type FezJob,
  type FezSQL,
} from './store';
import {
  fezShipmentPayload,
  fezShipmentStatus,
  type FezContact,
} from './protocol';

function hub(source: NodeJS.ProcessEnv): FezContact {
  return {
    name: source.FEZ_RETURN_CONTACT_NAME || '',
    phone: source.FEZ_RETURN_CONTACT_PHONE || '',
    email: source.FEZ_RETURN_CONTACT_EMAIL || '',
    address: source.FEZ_RETURN_ADDRESS || '',
    city: source.FEZ_RETURN_CITY || '',
    state: source.FEZ_RETURN_STATE || '',
  };
}
async function booked(tx: FezSQL, j: FezJob, trackingId: string) {
  const c = await fezCase(tx, j.claimId, true);
  const [conflict] = await tx.$queryRaw<
    any[]
  >`SELECT claimId,leg FROM warranty_shipments WHERE carrier='Fez' AND trackingReference=${trackingId}`;
  if (conflict && (conflict.claimId !== j.claimId || conflict.leg !== j.leg))
    throw new FezApiError('FEZ_TRACKING_CONFLICT', true);
  await tx.$executeRaw`UPDATE warranty_fez_jobs SET status='BOOKED',trackingId=${trackingId},providerStatus='Pending Pick-Up',lastError=NULL,leaseUntil=NULL,lastCheckedAt=NOW(3),updatedAt=NOW(3) WHERE id=${j.id}`;
  if (!conflict)
    await tx.$executeRaw`INSERT INTO warranty_shipments(id,claimId,leg,carrier,trackingReference,status,evidence) VALUES(${randomUUID()},${j.claimId},${j.leg},'Fez',${trackingId},'SCHEDULED',${'Carrier booking confirmed against reference ' + j.reference})`;
  if (c.stage === (j.leg === 'PICKUP' ? 'APPROVED' : 'QUALITY_CHECK')) {
    await tx.$executeRaw`UPDATE warranty_claims SET stage=${j.leg === 'PICKUP' ? 'PICKUP' : 'REDELIVERY'} WHERE id=${j.claimId}`;
    await fezAudit(
      tx,
      j.claimId,
      'fez-worker',
      `Fez ${j.leg === 'PICKUP' ? 'collection' : 'redelivery'} booking confirmed. Tracking reference: ${trackingId}.`,
      false,
    );
  } else
    await fezAudit(
      tx,
      j.claimId,
      'fez-worker',
      'Fez booking is confirmed, but the case stage changed. Staff must reconcile the carrier booking before any further shipment.',
    );
}
async function statusUpdate(tx: FezSQL, j: FezJob, raw: string, at: Date) {
  const c = await fezCase(tx, j.claimId, true);
  const [current] = await tx.$queryRaw<
    FezJob[]
  >`SELECT * FROM warranty_fez_jobs WHERE id=${j.id} FOR UPDATE`;
  if (
    !current ||
    current.status !== 'BOOKED' ||
    (current.providerAt &&
      Math.floor(current.providerAt.getTime() / 1000) >
        Math.floor(at.getTime() / 1000))
  )
    return;
  if (current.providerStatus === raw) {
    await tx.$executeRaw`UPDATE warranty_fez_jobs SET providerAt=${at},lastCheckedAt=NOW(3) WHERE id=${j.id}`;
    return;
  }
  const next = fezShipmentStatus(raw),
    previous = fezShipmentStatus(current.providerStatus || '');
  const rank: Record<string, number> = {
    SCHEDULED: 1,
    COLLECTED: 2,
    IN_TRANSIT: 3,
    DELIVERED: 4,
  };
  if (
    previous === 'DELIVERED' ||
    (next && rank[next] && rank[previous || ''] && rank[next] < rank[previous!])
  ) {
    await tx.$executeRaw`UPDATE warranty_fez_jobs SET lastCheckedAt=NOW(3) WHERE id=${j.id}`;
    if (next === 'RETURNED')
      await fezAudit(
        tx,
        j.claimId,
        'fez-worker',
        'Fez reported a return after delivery. Staff reconciliation is required; the delivered record was preserved.',
      );
    return;
  }
  await tx.$executeRaw`UPDATE warranty_fez_jobs SET providerStatus=${raw},providerAt=${at},lastCheckedAt=NOW(3) WHERE id=${j.id}`;
  if (!next) {
    await fezAudit(
      tx,
      j.claimId,
      'fez-worker',
      'Fez reported an unrecognised shipment status. Staff review is required; no warranty stage changed.',
    );
    return;
  }
  await tx.$executeRaw`UPDATE warranty_shipments SET status=${next === 'RETURNED' ? 'FAILED' : next},evidence=${'Fez tracking update: ' + raw} WHERE carrier='Fez' AND trackingReference=${current.trackingId} AND claimId=${j.claimId}`;
  if (
    j.leg === 'PICKUP' &&
    c.stage === 'PICKUP' &&
    ['COLLECTED', 'IN_TRANSIT', 'DELIVERED'].includes(next)
  )
    await tx.$executeRaw`UPDATE warranty_claims SET stage='COLLECTED' WHERE id=${j.claimId}`;
  await fezAudit(
    tx,
    j.claimId,
    'fez-worker',
    `Fez ${j.leg === 'PICKUP' ? 'collection' : 'redelivery'} update: ${raw}.${next === 'RETURNED' ? ' Our team will review the return.' : ''}`,
    false,
  );
  // Carrier delivery to the hub/customer never decides eligibility or resolves a warranty.
}
export async function processFezInbox(db: PrismaClient) {
  const rows = await db.$queryRaw<
    any[]
  >`SELECT i.id,i.trackingId,i.rawStatus,i.signedAt,j.id AS jobId FROM warranty_fez_inbox i LEFT JOIN warranty_fez_jobs j ON j.trackingId=i.trackingId AND j.accountKey=i.accountKey WHERE i.status='PENDING' AND (j.id IS NOT NULL OR i.createdAt<DATE_SUB(NOW(3),INTERVAL 7 DAY)) ORDER BY i.id LIMIT 5`;
  let processed = 0;
  for (const row of rows)
    await db.$transaction(async (tx) => {
      const [pending] = await tx.$queryRaw<
        any[]
      >`SELECT status FROM warranty_fez_inbox WHERE id=${row.id} FOR UPDATE`;
      if (pending?.status !== 'PENDING') return;
      if (row.jobId) {
        const [j] = await tx.$queryRaw<
          FezJob[]
        >`SELECT * FROM warranty_fez_jobs WHERE id=${row.jobId}`;
        if (j) await statusUpdate(tx, j, row.rawStatus, row.signedAt);
      }
      await tx.$executeRaw`UPDATE warranty_fez_inbox SET status=${row.jobId ? 'APPLIED' : 'IGNORED'} WHERE id=${row.id}`;
      processed++;
    });
  return { processed };
}
export async function processFezJobs(
  db: PrismaClient,
  options: {
    source?: NodeJS.ProcessEnv;
    client?: FezClient;
    jobId?: string;
  } = {},
) {
  const source = options.source || process.env;
  if (source.WARRANTY_FEZ_ENABLED !== '1') return { disabled: true };
  const token = randomUUID();
  const acquired =
    await db.$executeRaw`UPDATE warranty_fez_control SET leaseToken=${token},leaseUntil=DATE_ADD(NOW(3),INTERVAL 45 SECOND) WHERE id=1 AND (leaseUntil IS NULL OR leaseUntil<NOW(3))`;
  if (acquired !== 1) return { deferred: true };
  let processed = 0;
  try {
    const deadline = Date.now() + 25000;
    // A lost lease after an attempted POST is ambiguous, never permission to POST again.
    await db.$executeRaw`UPDATE warranty_fez_jobs SET status='UNCERTAIN',lastError='BOOKING_LEASE_EXPIRED',leaseUntil=NULL,availableAt=NOW(3) WHERE status='BOOKING' AND leaseUntil<NOW(3)`;
    await db.$executeRaw`UPDATE warranty_fez_jobs SET status=IF(attempts>=3,'FAILED','QUOTE_QUEUED'),leaseUntil=NULL WHERE status='QUOTING' AND leaseUntil<NOW(3)`;
    let jobs: FezJob[];
    if (options.jobId)
      jobs = await db.$queryRaw<
        FezJob[]
      >`SELECT * FROM warranty_fez_jobs WHERE id=${options.jobId} AND status IN ('QUOTE_QUEUED','BOOK_QUEUED','UNCERTAIN','BOOKED') AND availableAt<=NOW(3) LIMIT 1`;
    else
      jobs = await db.$queryRaw<
        FezJob[]
      >`SELECT * FROM warranty_fez_jobs WHERE status IN ('QUOTE_QUEUED','BOOK_QUEUED','UNCERTAIN') AND availableAt<=NOW(3) ORDER BY availableAt LIMIT 1`;
    if (options.jobId && !jobs.length) return { processed: 0 };
    const client = jobs.length
      ? options.client || createFezClient(source)
      : null;
    for (const j of jobs) {
      j.input = decode(j.input);
      j.payload = j.payload ? decode(j.payload) : null;
      try {
        if (
          j.status !== 'QUOTE_QUEUED' &&
          j.accountKey !== fezAccountKey(source)
        )
          throw new FezApiError('FEZ_ACCOUNT_CHANGED_REVIEW_REQUIRED');
        if (j.status === 'QUOTE_QUEUED') {
          await db.$executeRaw`UPDATE warranty_fez_jobs SET status='QUOTING',attempts=attempts+1,leaseUntil=DATE_ADD(NOW(3),INTERVAL 45 SECOND) WHERE id=${j.id}`;
          const payload = fezShipmentPayload({
            leg: j.leg,
            reference: j.reference,
            kind: (await fezCase(db, j.claimId)).fault.kind,
            customer: j.input.customer,
            hub: hub(source),
            billableWeightKg: j.input.weightKg,
            declaredValueMinor: j.input.valueMinor,
          });
          const quote = await client!.quote({
            fromState: payload[0].pickUpState,
            toState: payload[0].recipientState,
            weightKg: payload[0].weight,
          });
          await db.$transaction(async (tx) => {
            const c = await fezCase(tx, j.claimId, true);
            if (
              c.stage !== (j.leg === 'PICKUP' ? 'APPROVED' : 'QUALITY_CHECK') ||
              c.eligibility !== 'ELIGIBLE'
            )
              throw new FezApiError('CASE_CHANGED_DURING_QUOTE');
            await tx.$executeRaw`UPDATE warranty_fez_jobs SET status='QUOTED',accountKey=${fezAccountKey(source)},payload=${JSON.stringify(payload)},quoteTotalMinor=${quote.totalMinor},quoteExpiresAt=DATE_ADD(NOW(3),INTERVAL 30 MINUTE),leaseUntil=NULL,lastError=NULL,updatedAt=NOW(3) WHERE id=${j.id}`;
            await fezAudit(
              tx,
              j.claimId,
              'fez-worker',
              'A Fez quote is ready for staff review. No shipment has been created.',
            );
          });
        } else if (j.status === 'BOOK_QUEUED') {
          if (source.WARRANTY_FEZ_BOOKING_ENABLED !== '1')
            throw new FezApiError('FEZ_LIVE_BOOKING_DISABLED');
          await db.$transaction(async (tx) => {
            const c = await fezCase(tx, j.claimId, true);
            await assertFezGate(tx, c, j.leg, Boolean(j.noFees), j.feeQuoteId);
            if (!j.quoteExpiresAt || j.quoteExpiresAt < new Date())
              throw new FezApiError('FEZ_QUOTE_EXPIRED');
            const actual = fezShipmentPayload({
              leg: j.leg,
              reference: j.reference,
              kind: c.fault.kind,
              customer: j.input.customer,
              hub: hub(source),
              billableWeightKg: j.input.weightKg,
              declaredValueMinor: j.input.valueMinor,
            });
            if (
              !j.payload?.[0] ||
              Object.keys(actual[0]).some(
                (key) =>
                  actual[0][key as keyof (typeof actual)[0]] !==
                  j.payload[0][key],
              ) ||
              Object.keys(actual[0]).length !== Object.keys(j.payload[0]).length
            )
              throw new FezApiError('FEZ_HUB_OR_PARCEL_CHANGED');
            const [manual] = await tx.$queryRaw<
              any[]
            >`SELECT id FROM warranty_shipments WHERE claimId=${j.claimId} AND leg=${j.leg}`;
            if (manual) throw new FezApiError('FEZ_SHIPMENT_ALREADY_RECORDED');
            await tx.$executeRaw`UPDATE warranty_fez_jobs SET status='BOOKING',leaseUntil=DATE_ADD(NOW(3),INTERVAL 45 SECOND) WHERE id=${j.id}`;
          });
          const quote = await client!.quote({
            fromState: j.payload[0].pickUpState,
            toState: j.payload[0].recipientState,
            weightKg: j.payload[0].weight,
          });
          if (quote.totalMinor > Number(j.authorizedTotalMinor))
            throw new FezApiError('FEZ_PRICE_INCREASED_REVIEW_REQUIRED');
          if (Date.now() > deadline - 8500)
            throw new FezApiError('FEZ_DEFER_BEFORE_BOOKING');
          await db.$executeRaw`UPDATE warranty_fez_jobs SET attemptedAt=NOW(3),attempts=attempts+1 WHERE id=${j.id}`;
          j.attemptedAt = new Date();
          const result = await client!.create(j.payload);
          await db.$transaction((tx) => booked(tx, j, result.trackingId));
        } else if (j.status === 'UNCERTAIN') {
          const found = await client!.search(j.reference);
          if (found.trackingId)
            await db.$transaction((tx) => booked(tx, j, found.trackingId));
          else
            await db.$executeRaw`UPDATE warranty_fez_jobs SET availableAt=DATE_ADD(NOW(3),INTERVAL 30 MINUTE),lastError='FEZ_UNCERTAIN_REQUIRES_RECONCILIATION',lastCheckedAt=NOW(3) WHERE id=${j.id}`;
        } else if (j.status === 'BOOKED' && j.trackingId) {
          const result = await client!.track(j.trackingId);
          if (result.rawStatus)
            await db.$transaction((tx) =>
              statusUpdate(tx, j, result.rawStatus, new Date()),
            );
        }
        processed++;
      } catch (error) {
        const code =
          error instanceof FezApiError ? error.code : 'FEZ_ACTION_FAILED';
        if (j.status === 'BOOKED') {
          await db.$executeRaw`UPDATE warranty_fez_jobs SET lastCheckedAt=NOW(3),lastError=${code} WHERE id=${j.id}`;
          continue;
        }
        const uncertain = j.status === 'UNCERTAIN' || Boolean(j.attemptedAt);
        const retry =
          !uncertain && j.status === 'QUOTE_QUEUED' && j.attempts < 2;
        await db.$executeRaw`UPDATE warranty_fez_jobs SET status=${uncertain ? 'UNCERTAIN' : retry ? 'QUOTE_QUEUED' : 'FAILED'},lastError=${code},leaseUntil=NULL,availableAt=DATE_ADD(NOW(3),INTERVAL 5 MINUTE),updatedAt=NOW(3) WHERE id=${j.id}`;
        await fezAudit(
          db,
          j.claimId,
          'fez-worker',
          uncertain
            ? 'Fez booking outcome needs reconciliation. No repeat booking will be attempted.'
            : 'Fez action paused (' +
                code +
                '). No shipment confirmation was recorded.',
        );
      }
    }
    const inbox = await processFezInbox(db);
    // One slow fallback read only when there is time and no job occupied this run.
    if (!jobs.length && Date.now() < deadline - 17000) {
      const [j] = await db.$queryRaw<
        FezJob[]
      >`SELECT * FROM warranty_fez_jobs WHERE status='BOOKED' AND (lastCheckedAt IS NULL OR lastCheckedAt<DATE_SUB(NOW(3),INTERVAL 30 MINUTE)) AND COALESCE(providerStatus,'') NOT IN ('Delivered','Cancelled','Returned') ORDER BY lastCheckedAt LIMIT 1`;
      if (j?.trackingId) {
        try {
          const c = options.client || createFezClient(source);
          const r = await c.track(j.trackingId);
          if (r.rawStatus)
            await db.$transaction((tx) =>
              statusUpdate(tx, j, r.rawStatus, new Date()),
            );
        } catch {
          await db.$executeRaw`UPDATE warranty_fez_jobs SET lastCheckedAt=NOW(3),lastError='FEZ_TRACKING_RETRY' WHERE id=${j.id}`;
        }
      }
    }
    return { processed, inbox };
  } finally {
    await db.$executeRaw`UPDATE warranty_fez_control SET leaseToken=NULL,leaseUntil=NULL WHERE id=1 AND leaseToken=${token}`;
  }
}
