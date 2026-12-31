import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  campaignInput,
  suggestionInput,
  purchaseInput,
  resellerQuantity,
  RESELLER_LOT_SIZE,
  GroupBuyError,
  validateJoin,
  validatePayment,
  publicCampaign,
  jsonSafe,
  campaignStages,
} from './policy';
type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
export type Campaign = {
  id: string;
  slug: string;
  title: string;
  status: string;
  revision: number;
  unitPriceMinor: bigint | null;
  minimumQuantity: number;
  maximumQuantity: number;
  minimumPerOrder: number;
  quantityStep: number;
  maximumParticipants: number | null;
  variants: any;
  closesAt: Date | null;
  quoteValidUntil: Date | null;
  warehouseQuantity: number | null;
  issueNote: string | null;
  [key: string]: any;
};
export type Purchase = {
  id: string;
  campaignId: string;
  pidUser: string;
  reference: string;
  requestKey: string;
  quantity: number;
  variant: string;
  unitPriceMinor: bigint;
  amountMinor: bigint;
  status: string;
  expiresAt: Date;
  paidAt: Date | null;
  authorizationUrl: string | null;
  initializationStartedAt: Date | null;
  refundId: string | null;
  [key: string]: any;
};
export async function event(
  tx: Tx,
  campaignId: string | null,
  actorId: string,
  kind: string,
  details: unknown = {},
  purchaseId: string | null = null,
) {
  await tx.$executeRaw`INSERT INTO group_buy_events(id,campaignId,purchaseId,actorId,kind,details) VALUES(${randomUUID()},${campaignId},${purchaseId},${actorId},${kind},${JSON.stringify(jsonSafe(details))})`;
}
export async function queue(
  tx: Tx,
  p: Pick<Purchase, 'pidUser' | 'campaignId' | 'id'>,
  kind: string,
  key: string,
) {
  return tx.$executeRaw`INSERT IGNORE INTO group_buy_outbox(id,pidUser,campaignId,purchaseId,eventKey,kind) VALUES(${randomUUID()},${p.pidUser},${p.campaignId},${p.id || null},${key},${kind})`;
}
export async function settings(db: Db = prisma) {
  const [row] = await db.$queryRaw<
    Array<{ enabled: number; minimumParticipationMinor: bigint }>
  >`SELECT * FROM group_buy_settings WHERE id=1`;
  return row;
}
export async function campaigns(admin = false, db: Db = prisma) {
  return db.$queryRaw<Campaign[]>(
    Prisma.sql`SELECT c.*,(SELECT COUNT(*) FROM group_buy_support interest WHERE interest.suggestionId=c.suggestionId) supporters,COALESCE((SELECT SUM(interest.quantity) FROM group_buy_support interest WHERE interest.suggestionId=c.suggestionId),0) interestedQuantity,COALESCE(p.paidQuantity,0) paidQuantity,COALESCE(p.participants,0) participants FROM group_buy_campaigns c LEFT JOIN (SELECT campaignId,SUM(quantity) paidQuantity,COUNT(DISTINCT pidUser) participants FROM group_buy_purchases WHERE status IN ('PAID','READY','COLLECTED','DELIVERED') GROUP BY campaignId) p ON p.campaignId=c.id ${admin ? Prisma.empty : Prisma.sql`WHERE c.visibility='PUBLIC' AND c.publishedAt IS NOT NULL AND c.status<>'DRAFT'`} ORDER BY c.createdAt DESC LIMIT 100`,
  );
}
export async function campaign(slug: string, admin = false, db: Db = prisma) {
  const rows = await db.$queryRaw<Campaign[]>(
    Prisma.sql`SELECT c.*,(SELECT COUNT(*) FROM group_buy_support interest WHERE interest.suggestionId=c.suggestionId) supporters,COALESCE((SELECT SUM(interest.quantity) FROM group_buy_support interest WHERE interest.suggestionId=c.suggestionId),0) interestedQuantity,(SELECT COUNT(*) FROM group_buy_purchases WHERE campaignId=c.id) totalOrders,COALESCE((SELECT SUM(quantity) FROM group_buy_purchases WHERE campaignId=c.id AND status IN ('PAID','READY','COLLECTED','DELIVERED')),0) paidQuantity,(SELECT COUNT(DISTINCT pidUser) FROM group_buy_purchases WHERE campaignId=c.id AND status IN ('PAID','READY','COLLECTED','DELIVERED')) participants FROM group_buy_campaigns c WHERE (c.slug=${slug} OR c.id=${slug}) ${admin ? Prisma.empty : Prisma.sql`AND c.publishedAt IS NOT NULL AND c.status<>'DRAFT'`} LIMIT 1`,
  );
  return rows[0];
}
export async function board(
  pidUser: string | null,
  admin = false,
  db: Db = prisma,
) {
  return db.$queryRaw<any[]>(
    Prisma.sql`SELECT s.id,s.title,s.description,s.imageUrl,s.status,s.createdAt,(SELECT c.slug FROM group_buy_campaigns c WHERE c.suggestionId=s.id AND c.publishedAt IS NOT NULL AND c.visibility='PUBLIC' ORDER BY c.createdAt DESC LIMIT 1) campaignSlug,COUNT(v.pidUser) supporters,COALESCE(SUM(v.quantity),0) interestedQuantity,COALESCE(MAX(CASE WHEN v.pidUser=${pidUser || ''} THEN v.quantity END),0) myQuantity ${admin ? Prisma.sql`,s.productUrl,s.adminNote,s.pidUser` : Prisma.empty} FROM group_buy_suggestions s LEFT JOIN group_buy_support v ON v.suggestionId=s.id ${admin ? Prisma.empty : Prisma.sql`WHERE s.status IN ('VISIBLE','SELECTED') OR s.pidUser=${pidUser || ''}`} GROUP BY s.id ORDER BY supporters DESC,s.createdAt DESC LIMIT 100`,
  );
}
export async function suggest(
  pidUser: string,
  input: unknown,
  db: Db = prisma,
) {
  const v = suggestionInput.parse(input),
    id = randomUUID();
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pidUser FROM users WHERE pidUser=${pidUser} FOR UPDATE`;
    const [count] = await tx.$queryRaw<
      Array<{ total: bigint }>
    >`SELECT COUNT(*) total FROM group_buy_suggestions WHERE pidUser=${pidUser} AND createdAt>DATE_SUB(NOW(3),INTERVAL 1 DAY)`;
    if (Number(count.total) >= 5)
      throw new GroupBuyError('You can suggest up to five products a day.');
    await tx.$executeRaw`INSERT INTO group_buy_suggestions(id,pidUser,title,productUrl,description,imageUrl) VALUES(${id},${pidUser},${v.title},${v.productUrl},${v.description},${v.imageUrl || null})`;
    await tx.$executeRaw`INSERT INTO group_buy_support(suggestionId,pidUser,quantity) VALUES(${id},${pidUser},${RESELLER_LOT_SIZE})`;
    await event(tx, null, pidUser, 'SUGGESTED', { suggestionId: id });
    return { id };
  });
}
export async function support(
  pidUser: string,
  id: string,
  value: number,
  db: Db = prisma,
) {
  if (value !== 0) resellerQuantity.parse(value);
  return db.$transaction(async (tx) => {
    const [s] = await tx.$queryRaw<
      any[]
    >`SELECT status FROM group_buy_suggestions WHERE id=${id} FOR UPDATE`;
    if (!s || s.status !== 'VISIBLE')
      throw new GroupBuyError('This idea is not accepting interest.');
    if (value === 0)
      await tx.$executeRaw`DELETE FROM group_buy_support WHERE suggestionId=${id} AND pidUser=${pidUser}`;
    else
      await tx.$executeRaw`INSERT INTO group_buy_support(suggestionId,pidUser,quantity) VALUES(${id},${pidUser},${value}) ON DUPLICATE KEY UPDATE quantity=${value}`;
  });
}
export async function saveCampaign(
  actor: string,
  input: unknown,
  id: string | null,
  revision: number,
  db: Db = prisma,
) {
  const v = campaignInput.parse(input);
  if (!v.preparing && new Date(v.closesAt!) <= new Date())
    throw new GroupBuyError('Choose a future closing date.');
  return db.$transaction(async (tx) => {
    let existingSuggestion: string | null = null;
    if (id) {
      const [old] = await tx.$queryRaw<
        Campaign[]
      >`SELECT * FROM group_buy_campaigns WHERE id=${id} FOR UPDATE`;
      if (
        !old ||
        !['DRAFT', 'SOURCING'].includes(old.status) ||
        old.revision !== revision
      )
        throw new GroupBuyError(
          'This draft changed or has already been published. Refresh it.',
        );
      existingSuggestion = old.suggestionId || null;
      if (
        old.status === 'SOURCING' &&
        v.suggestionId &&
        v.suggestionId !== existingSuggestion
      )
        throw new GroupBuyError(
          'Keep this campaign’s existing interest record.',
        );
    }
    const next = id || randomUUID();
    let suggestionId = v.suggestionId || existingSuggestion;
    if (v.preparing && !suggestionId) {
      // Keep the same community-interest record when a sourcing campaign is edited.
      const [existing] = id
        ? await tx.$queryRaw<
            Array<{ suggestionId: string | null }>
          >`SELECT suggestionId FROM group_buy_campaigns WHERE id=${id}`
        : [];
      suggestionId = existing?.suggestionId || randomUUID();
      if (!existing?.suggestionId)
        await tx.$executeRaw`INSERT INTO group_buy_suggestions(id,pidUser,title,productUrl,description,imageUrl,status) VALUES(${suggestionId},${actor},${v.title},${v.supplierUrl},${v.summary},${v.imageUrl},'PENDING')`;
    }
    const closesAt = v.closesAt ? new Date(v.closesAt) : null;
    const quoteValidUntil = v.quoteValidUntil
      ? new Date(v.quoteValidUntil)
      : null;
    if (!id)
      await tx.$executeRaw`INSERT INTO group_buy_campaigns(id,slug,title,summary,description,imageUrl,specifications,variants,unitPriceMinor,minimumQuantity,maximumQuantity,minimumPerOrder,quantityStep,maximumParticipants,closesAt,quoteValidUntil,arrivalFrom,arrivalTo,shippingMethod,visibility,supplierUrl,costingNotes,suggestionId,createdBy) VALUES(${next},${v.slug},${v.title},${v.summary},${v.description},${v.imageUrl},${v.specifications},${JSON.stringify(v.variants)},${v.unitPriceMinor},${v.minimumQuantity},${v.maximumQuantity},${v.minimumPerOrder},${v.quantityStep},${v.maximumParticipants},${closesAt},${quoteValidUntil},${v.arrivalFrom},${v.arrivalTo},${v.shippingMethod},${v.visibility},${v.supplierUrl},${v.costingNotes},${suggestionId},${actor})`;
    else
      await tx.$executeRaw`UPDATE group_buy_campaigns SET slug=${v.slug},title=${v.title},summary=${v.summary},description=${v.description},imageUrl=${v.imageUrl},specifications=${v.specifications},variants=${JSON.stringify(v.variants)},unitPriceMinor=${v.unitPriceMinor},minimumQuantity=${v.minimumQuantity},maximumQuantity=${v.maximumQuantity},minimumPerOrder=${v.minimumPerOrder},quantityStep=${v.quantityStep},maximumParticipants=${v.maximumParticipants},closesAt=${closesAt},quoteValidUntil=${quoteValidUntil},arrivalFrom=${v.arrivalFrom},arrivalTo=${v.arrivalTo},shippingMethod=${v.shippingMethod},visibility=${v.visibility},supplierUrl=${v.supplierUrl},costingNotes=${v.costingNotes},suggestionId=${suggestionId},revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
    await event(tx, next, actor, id ? 'DRAFT_UPDATED' : 'DRAFT_CREATED', {
      priceMinor: v.unitPriceMinor,
    });
    return { id: next, slug: v.slug };
  });
}
async function refund(tx: Tx, p: Purchase, reason: string) {
  const refundId = 'GBREF_' + p.id;
  await tx.$executeRaw`INSERT INTO refund_records(pidRefund,pidUser,pidOrder,amount,currency,refundStatus,serviceType,ext1,ext2,xStatus,createdAt,updatedAt) VALUES(${refundId},${p.pidUser},${p.id},${(Number(p.amountMinor) / 100).toFixed(2)},'NGN','pending','GROUP_BUY',${p.reference},${reason},'GROUP_BUY',NOW(3),NOW(3)) ON DUPLICATE KEY UPDATE pidRefund=pidRefund`;
  await tx.$executeRaw`UPDATE group_buy_purchases SET status='REFUND_AVAILABLE',refundId=${refundId},updatedAt=NOW(3) WHERE id=${p.id}`;
  await queue(tx, p, 'REFUND', p.id + ':refund');
}
export async function reserve(
  pidUser: string,
  input: unknown,
  db: Db = prisma,
  now = new Date(),
) {
  const v = purchaseInput.parse(input);
  return db.$transaction(
    async (tx) => {
      const [c] = await tx.$queryRaw<
        Campaign[]
      >`SELECT * FROM group_buy_campaigns WHERE id=${v.campaignId} FOR UPDATE`;
      if (!c) throw new GroupBuyError('Campaign not found.', 404);
      const [existing] = await tx.$queryRaw<
        Purchase[]
      >`SELECT * FROM group_buy_purchases WHERE pidUser=${pidUser} AND requestKey=${v.requestKey}`;
      if (existing) {
        if (
          existing.campaignId !== v.campaignId ||
          existing.quantity !== v.quantity ||
          existing.variant !== v.variant
        )
          throw new GroupBuyError(
            'This payment attempt belongs to another selection.',
          );
        return existing;
      }
      const [enabled] = await tx.$queryRaw<
        any[]
      >`SELECT * FROM group_buy_settings WHERE id=1`;
      if (!enabled?.enabled)
        throw new GroupBuyError('Group Buy purchases are not open yet.');
      validateJoin(c, v.quantity, v.variant, now);
      if (
        Number(c.unitPriceMinor) * v.quantity <
        Number(enabled.minimumParticipationMinor)
      )
        throw new GroupBuyError(
          'Your selection is below this service’s minimum purchase.',
        );
      const [pending] = await tx.$queryRaw<
        Purchase[]
      >`SELECT * FROM group_buy_purchases WHERE campaignId=${c.id} AND pidUser=${pidUser} AND status='RESERVED' AND expiresAt>${now} LIMIT 1`;
      if (pending)
        throw new GroupBuyError(
          'You already have a checkout for this group. Check that payment before starting another.',
        );
      const [usage] = await tx.$queryRaw<
        Array<{ units: bigint; people: bigint; mine: bigint }>
      >`SELECT COALESCE(SUM(quantity),0) units,COUNT(DISTINCT pidUser) people,COALESCE(SUM(pidUser=${pidUser}),0) mine FROM group_buy_purchases WHERE campaignId=${c.id} AND (status IN ('PAID','READY','COLLECTED','DELIVERED') OR (status='RESERVED' AND expiresAt>${now}))`;
      if (Number(usage.units) + v.quantity > c.maximumQuantity)
        throw new GroupBuyError(
          'Not enough units remain. Try a smaller quantity.',
        );
      if (
        c.maximumParticipants &&
        Number(usage.mine) === 0 &&
        Number(usage.people) >= c.maximumParticipants
      )
        throw new GroupBuyError('All participant places are currently taken.');
      const id = randomUUID(),
        reference = 'GB_' + id,
        amount = Number(c.unitPriceMinor) * v.quantity;
      const expires = new Date(
        Math.min(now.getTime() + 15 * 60000, new Date(c.closesAt!).getTime()),
      );
      await tx.$executeRaw`INSERT INTO group_buy_purchases(id,campaignId,pidUser,reference,requestKey,quantity,variant,unitPriceMinor,amountMinor,expiresAt) VALUES(${id},${c.id},${pidUser},${reference},${v.requestKey},${v.quantity},${v.variant},${c.unitPriceMinor},${amount},${expires})`;
      await event(tx, c.id, pidUser, 'RESERVED', { quantity: v.quantity }, id);
      return (
        await tx.$queryRaw<
          Purchase[]
        >`SELECT * FROM group_buy_purchases WHERE id=${id}`
      )[0];
    },
    { timeout: 15000 },
  );
}
export async function settle(
  reference: string,
  evidence: any,
  db: Db = prisma,
  now = new Date(),
) {
  const [initial] = await db.$queryRaw<
    Purchase[]
  >`SELECT * FROM group_buy_purchases WHERE reference=${reference}`;
  if (!initial) throw new GroupBuyError('Purchase not found.', 404);
  validatePayment(initial, evidence);
  return db.$transaction(
    async (tx) => {
      const [c] = await tx.$queryRaw<
        Campaign[]
      >`SELECT * FROM group_buy_campaigns WHERE id=${initial.campaignId} FOR UPDATE`;
      const [p] = await tx.$queryRaw<
        Purchase[]
      >`SELECT * FROM group_buy_purchases WHERE id=${initial.id} FOR UPDATE`;
      if (p.paidAt) return p;
      const paidAt = new Date(evidence.paid_at);
      const eligible =
        p.status === 'RESERVED' &&
        c.status === 'OPEN' &&
        now <= new Date(p.expiresAt) &&
        paidAt <= new Date(p.expiresAt) &&
        paidAt <= new Date(c.closesAt!) &&
        Number.isFinite(paidAt.getTime());
      const user = await tx.users.findUnique({
        where: { pidUser: p.pidUser },
        select: { userEmail: true, userFirstname: true, userLastname: true },
      });
      if (!user) throw new GroupBuyError('Customer account requires review.');
      await tx.payments.create({
        data: {
          pidPayment: 'GBPAY_' + p.id,
          pidUser: p.pidUser,
          payerName:
            `${user.userFirstname || ''} ${user.userLastname || ''}`.trim() ||
            'Customer',
          payerEmail: user.userEmail,
          txID: String(evidence.id),
          txRef: p.reference,
          paymentStatus: 'PAID',
          paymentType: 'PAYSTACK',
          currency: 'NGN',
          amount: Number(p.amountMinor) / 100,
          serviceID: p.id,
          serviceName: 'GROUP_BUY',
          serviceDescription:
            'Group Buy purchase · includes shipping and clearing to Lagos',
          txDateProcesser: String(evidence.paid_at),
          createdAt: now,
          updatedAt: now,
        },
      });
      await tx.$executeRaw`UPDATE group_buy_purchases SET status='PAID',paidAt=${now},updatedAt=${now} WHERE id=${p.id}`;
      await event(
        tx,
        c.id,
        p.pidUser,
        'PAYMENT_RECEIVED',
        { reference, amountMinor: Number(p.amountMinor) },
        p.id,
      );
      await queue(tx, p, 'RECEIPT', p.id + ':receipt');
      if (!eligible)
        await refund(
          tx,
          p,
          'Payment arrived after its reservation or campaign closed.',
        );
      return (
        await tx.$queryRaw<
          Purchase[]
        >`SELECT * FROM group_buy_purchases WHERE id=${p.id}`
      )[0];
    },
    { timeout: 15000 },
  );
}
export async function cancelPurchase(
  pidUser: string,
  id: string,
  db: Db = prisma,
) {
  const [initial] = await db.$queryRaw<
    Purchase[]
  >`SELECT * FROM group_buy_purchases WHERE id=${id} AND pidUser=${pidUser}`;
  if (!initial) throw new GroupBuyError('Purchase not found.', 404);
  return db.$transaction(async (tx) => {
    const [c] = await tx.$queryRaw<
      Campaign[]
    >`SELECT * FROM group_buy_campaigns WHERE id=${initial.campaignId} FOR UPDATE`;
    const [p] = await tx.$queryRaw<
      Purchase[]
    >`SELECT * FROM group_buy_purchases WHERE id=${id} AND pidUser=${pidUser} FOR UPDATE`;
    if (p.status === 'REFUND_AVAILABLE' || p.status === 'CANCELLED') return;
    if (c.status !== 'OPEN' || new Date(c.closesAt!) <= new Date())
      throw new GroupBuyError(
        'Purchasing is now locked. Contact support about this order.',
      );
    if (p.status === 'PAID')
      await refund(tx, p, 'Customer cancelled before campaign closing.');
    else if (p.status === 'RESERVED')
      await tx.$executeRaw`UPDATE group_buy_purchases SET status='CANCELLED',updatedAt=NOW(3) WHERE id=${id}`;
    else throw new GroupBuyError('This purchase cannot be cancelled.');
    await event(tx, c.id, pidUser, 'CUSTOMER_CANCELLED', {}, id);
  });
}

async function queueBatch(
  tx: Tx,
  campaignId: string,
  kind: string,
  suffix: string,
) {
  await tx.$executeRaw`INSERT IGNORE INTO group_buy_outbox(id,pidUser,campaignId,purchaseId,eventKey,kind) SELECT UUID(),pidUser,campaignId,id,CONCAT(id,':',${suffix}),${kind} FROM group_buy_purchases WHERE campaignId=${campaignId} AND status IN ('PAID','READY')`;
}
async function refundBatch(tx: Tx, campaignId: string, reason: string) {
  await tx.$executeRaw`INSERT INTO refund_records(pidRefund,pidUser,pidOrder,amount,currency,refundStatus,serviceType,ext1,ext2,xStatus,createdAt,updatedAt) SELECT CONCAT('GBREF_',id),pidUser,id,CAST(amountMinor/100 AS DECIMAL(18,2)),'NGN','pending','GROUP_BUY',reference,${reason},'GROUP_BUY',NOW(3),NOW(3) FROM group_buy_purchases WHERE campaignId=${campaignId} AND status='PAID' ON DUPLICATE KEY UPDATE pidRefund=refund_records.pidRefund`;
  await queueBatch(tx, campaignId, 'REFUND', 'refund');
  await tx.$executeRaw`UPDATE group_buy_purchases SET status='REFUND_AVAILABLE',refundId=CONCAT('GBREF_',id),updatedAt=NOW(3) WHERE campaignId=${campaignId} AND status='PAID'`;
}

export async function closeCampaign(
  id: string,
  db: Db = prisma,
  now = new Date(),
) {
  return db.$transaction(
    async (tx) => {
      const [c] = await tx.$queryRaw<
        Campaign[]
      >`SELECT * FROM group_buy_campaigns WHERE id=${id} FOR UPDATE`;
      if (
        !c ||
        c.status !== 'OPEN' ||
        new Date(c.closesAt!).getTime() + 15 * 60000 > now.getTime()
      )
        return null;
      const [total] = await tx.$queryRaw<
        Array<{ units: bigint }>
      >`SELECT COALESCE(SUM(quantity),0) units FROM group_buy_purchases WHERE campaignId=${id} AND status='PAID'`;
      const units = Number(total.units),
        status = units >= c.minimumQuantity ? 'LOCKED' : 'FAILED';
      await tx.$executeRaw`UPDATE group_buy_campaigns SET status=${status},revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
      if (status === 'FAILED')
        await refundBatch(
          tx,
          id,
          'The campaign did not reach its minimum paid quantity.',
        );
      else await queueBatch(tx, id, 'FUNDED', 'funded');
      await event(tx, id, 'SYSTEM', 'CLOSED', { status, paidQuantity: units });
      return status;
    },
    { timeout: 20000 },
  );
}
export async function adminAction(
  actor: string,
  id: string,
  action: string,
  input: any,
  db: Db = prisma,
) {
  return db.$transaction(
    async (tx) => {
      const [c] = await tx.$queryRaw<
        Campaign[]
      >`SELECT * FROM group_buy_campaigns WHERE id=${id} FOR UPDATE`;
      if (!c) throw new GroupBuyError('Campaign not found.', 404);
      if (c.revision !== input.revision)
        throw new GroupBuyError(
          'This campaign changed. Refresh before continuing.',
        );
      let status = c.status;
      if (action === 'publish') {
        if (c.unitPriceMinor == null) {
          if (!['DRAFT', 'SOURCING'].includes(c.status))
            throw new GroupBuyError('This campaign cannot collect interest.');
          if (input.confirmed !== true)
            throw new GroupBuyError(
              'Confirm the product details before collecting interest.',
            );
          if (!c.suggestionId)
            throw new GroupBuyError(
              'Save this campaign with its interest record first.',
            );
          await tx.$executeRaw`UPDATE group_buy_campaigns SET status='SOURCING',publishedAt=COALESCE(publishedAt,NOW(3)),revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
          await tx.$executeRaw`UPDATE group_buy_suggestions SET status='VISIBLE',updatedAt=NOW(3) WHERE id=${c.suggestionId}`;
          await event(tx, id, actor, 'INTEREST_OPENED', {});
          return { id, status: 'SOURCING' };
        }
        if (
          !c.closesAt ||
          !c.quoteValidUntil ||
          !c.arrivalFrom ||
          !c.arrivalTo ||
          !c.shippingMethod
        )
          throw new GroupBuyError(
            'Complete the confirmed quote and delivery plan before opening orders.',
          );
        if (
          c.minimumPerOrder !== RESELLER_LOT_SIZE ||
          c.quantityStep !== RESELLER_LOT_SIZE
        )
          throw new GroupBuyError(
            'Update this draft to 50-unit reseller lots before publishing.',
          );
        if (
          !['DRAFT', 'SOURCING'].includes(c.status) ||
          new Date(c.closesAt!) <= new Date() ||
          new Date(c.quoteValidUntil!) < new Date(c.closesAt!)
        )
          throw new GroupBuyError(
            'Check the draft, closing date and supplier quote before publishing.',
          );
        if (input.confirmed !== true)
          throw new GroupBuyError(
            'Confirm that this price includes all costs through Lagos.',
          );
        status = 'OPEN';
        await tx.$executeRaw`UPDATE group_buy_campaigns SET publishedAt=NOW(3) WHERE id=${id}`;
        if (c.suggestionId)
          await tx.$executeRaw`UPDATE group_buy_suggestions SET status='SELECTED',updatedAt=NOW(3) WHERE id=${c.suggestionId}`;
      } else if (action === 'cancel') {
        if (!['DRAFT', 'SOURCING', 'OPEN', 'LOCKED'].includes(c.status))
          throw new GroupBuyError(
            'This batch has entered purchasing. Resolve it with the finance team.',
          );
        await refundBatch(tx, id, 'Sure Imports cancelled this campaign.');
        status = 'CANCELLED';
      } else if (action === 'issue') {
        const note = String(input.note || '').trim();
        if (note.length > 1000)
          throw new GroupBuyError(
            'Keep the issue note within 1,000 characters.',
          );
        await tx.$executeRaw`UPDATE group_buy_campaigns SET issueNote=${note || null} WHERE id=${id}`;
      } else if (action === 'assign') {
        const assigned = String(input.adminId || '');
        const [person] = await tx.$queryRaw<
          any[]
        >`SELECT a.pidUser FROM admin a LEFT JOIN admin_permissions p ON p.pidUser=a.pidUser AND p.serviceKey='group_buy' WHERE a.pidUser=${assigned} AND (a.userStatus IN ('superadmin','L1') OR p.canEdit=1) LIMIT 1`;
        if (!person)
          throw new GroupBuyError(
            'Assign an admin with Group Buy editing access.',
          );
        await tx.$executeRaw`UPDATE group_buy_campaigns SET assignedAdminId=${assigned} WHERE id=${id}`;
      } else if (action === 'advance') {
        if (c.issueNote)
          throw new GroupBuyError(
            'Resolve the recorded issue before moving this batch forward.',
          );
        const index = (campaignStages as readonly string[]).indexOf(c.status);
        if (index < 0 || index >= campaignStages.length - 1)
          throw new GroupBuyError('This batch cannot move to another stage.');
        status = campaignStages[index + 1];
        const [totals] = await tx.$queryRaw<
          Array<{ units: bigint; outstanding: bigint }>
        >`SELECT COALESCE(SUM(quantity),0) units,COALESCE(SUM(status NOT IN ('COLLECTED','DELIVERED')),0) outstanding FROM group_buy_purchases WHERE campaignId=${id} AND status IN ('PAID','READY','COLLECTED','DELIVERED')`;
        if (status === 'PURCHASING' && !c.assignedAdminId)
          throw new GroupBuyError(
            'Assign the admin responsible for this purchase first.',
          );
        if (status === 'PURCHASING' && input.verified !== true)
          throw new GroupBuyError(
            'Confirm current supplier availability and that the inclusive customer price will be honoured.',
          );
        if (status === 'CHINA_RECEIVED') {
          if (
            !Number.isInteger(input.receivedQuantity) ||
            input.receivedQuantity !== Number(totals.units) ||
            input.verified !== true
          )
            throw new GroupBuyError(
              'Confirm the full paid quantity and that all options match the orders.',
            );
          await tx.$executeRaw`UPDATE group_buy_campaigns SET warehouseQuantity=${input.receivedQuantity} WHERE id=${id}`;
        }
        if (status === 'SHIPPED') {
          const tracking = String(input.shipmentReference || '').trim();
          if (tracking.length < 3 || tracking.length > 191)
            throw new GroupBuyError('Add the shipment reference.');
          await tx.$executeRaw`UPDATE group_buy_campaigns SET shipmentReference=${tracking} WHERE id=${id}`;
        }
        if (status === 'ARRIVED') {
          if (
            input.verified !== true ||
            input.receivedQuantity !== Number(totals.units)
          )
            throw new GroupBuyError(
              'Confirm the full batch was received in Lagos.',
            );
          await tx.$executeRaw`UPDATE group_buy_purchases SET status='READY',updatedAt=NOW(3) WHERE campaignId=${id} AND status='PAID'`;
        }
        if (status === 'COMPLETE' && Number(totals.outstanding) > 0)
          throw new GroupBuyError(
            'Some customers have not collected or received their products.',
          );
        await queueBatch(tx, id, status, status);
      } else throw new GroupBuyError('Unknown campaign action.', 400);
      await tx.$executeRaw`UPDATE group_buy_campaigns SET status=${status},revision=revision+1,updatedAt=NOW(3) WHERE id=${id}`;
      await event(tx, id, actor, action.toUpperCase(), { status, ...input });
      return { status };
    },
    { timeout: 20000 },
  );
}
export async function fulfil(
  actor: string,
  id: string,
  status: 'COLLECTED' | 'DELIVERED',
  note: string,
  db: Db = prisma,
) {
  if (
    !['COLLECTED', 'DELIVERED'].includes(status) ||
    note.trim().length < 3 ||
    note.length > 500
  )
    throw new GroupBuyError(
      'Add collection or delivery confirmation, within 500 characters.',
    );
  const [initial] = await db.$queryRaw<
    Purchase[]
  >`SELECT * FROM group_buy_purchases WHERE id=${id}`;
  if (!initial) throw new GroupBuyError('Purchase not found.', 404);
  return db.$transaction(async (tx) => {
    const [c] = await tx.$queryRaw<
      Campaign[]
    >`SELECT * FROM group_buy_campaigns WHERE id=${initial.campaignId} FOR UPDATE`;
    const [p] = await tx.$queryRaw<
      Purchase[]
    >`SELECT * FROM group_buy_purchases WHERE id=${id} FOR UPDATE`;
    if (c.status !== 'ARRIVED' || p.status !== 'READY')
      throw new GroupBuyError(
        'Only products ready in Lagos can be handed over.',
      );
    await tx.$executeRaw`UPDATE group_buy_purchases SET status=${status},fulfilmentNote=${note},updatedAt=NOW(3) WHERE id=${id}`;
    await queue(tx, p, 'COLLECTED', p.id + ':handed-over');
    await event(tx, c.id, actor, status, { note }, id);
  });
}
export async function myPurchases(pidUser: string, db: Db = prisma) {
  return db.$queryRaw<
    any[]
  >`SELECT p.*,c.title,c.slug,c.imageUrl,c.status campaignStatus,c.closesAt,c.arrivalFrom,c.arrivalTo,c.minimumQuantity,r.refundStatus,COALESCE((SELECT SUM(quantity) FROM group_buy_purchases g WHERE g.campaignId=c.id AND g.status IN ('PAID','READY','COLLECTED','DELIVERED')),0) paidQuantity FROM group_buy_purchases p JOIN group_buy_campaigns c ON c.id=p.campaignId LEFT JOIN refund_records r ON r.pidRefund=p.refundId WHERE p.pidUser=${pidUser} ORDER BY p.createdAt DESC LIMIT 100`;
}
export async function campaignInterest(
  c: Campaign,
  pidUser: string | null,
  db: Db = prisma,
) {
  if (!pidUser || !c.suggestionId) return 0;
  const [row] = await db.$queryRaw<
    Array<{ quantity: number }>
  >`SELECT quantity FROM group_buy_support WHERE suggestionId=${c.suggestionId} AND pidUser=${pidUser}`;
  return row?.quantity || 0;
}
export { publicCampaign, jsonSafe };

export async function paymentDispute(
  reference: string,
  kind: string,
  db: Db = prisma,
) {
  const [p] = await db.$queryRaw<
    Purchase[]
  >`SELECT * FROM group_buy_purchases WHERE reference=${reference}`;
  if (!p) return;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM group_buy_campaigns WHERE id=${p.campaignId} FOR UPDATE`;
    await tx.$executeRaw`UPDATE group_buy_campaigns SET issueNote='A payment dispute requires finance review before this batch can proceed.',revision=revision+1,updatedAt=NOW(3) WHERE id=${p.campaignId}`;
    await event(tx, p.campaignId, 'PAYSTACK', kind, { reference }, p.id);
  });
}

// Named integration exports keep the shared webhook dispatcher explicit.
export const settleGroupBuyPayment = settle;
export const holdGroupBuyDispute = paymentDispute;
