import {
  cleanExpectedProducts,
  checkedTracking,
  validateParcel,
  parcelArrivalLine,
  assertExpectedGoodsReceived,
  type SupplierParcel,
} from './parcels';
import { applyWarehouseProjection } from './projection';
import { warehouseStaffRecipients } from './recipients';
import { readShippingIntake } from './intake';
import { readWarehouseFees } from './settings';
import type { RequestedShipping } from './shipment';
import { randomUUID, createHash } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  WarehouseError,
  emptyWarehouseDocument,
  warehouseText as text,
  decimalUnits,
  quoteAmounts,
  feeLines,
  checkAllocations,
  assertReceiptEditable,
  resetReceiptReview,
  assertDispatchReady,
  receiptApproved,
  hasUndispatchedGoods,
  paymentRequiredBeforeChinaDispatch,
  type WarehouseDocument,
  type WarehouseReceipt,
  type WarehouseLine,
  type WarehouseDispatch,
  type WarehouseActor,
  type WarehouseKind,
  type WarehouseCharge,
} from './policy';
type Tx = Prisma.TransactionClient;
export type WarehouseRow = {
  id: string;
  originKind: WarehouseKind;
  originId: string;
  pidUser: string;
  revision: number;
  data: string;
  updatedAt: Date;
};
export async function warehouseOrigin(
  db: Pick<Tx, '$queryRaw'>,
  kind: WarehouseKind,
  reference: string,
  lock = false,
) {
  if (!['PROCUREMENT', 'SHIPPING_ONLY'].includes(kind))
    throw new WarehouseError('Choose a valid order type.', 400);
  const rows =
    kind === 'PROCUREMENT'
      ? await db.$queryRaw<
          Array<{
            pidUser: string;
            status: string;
            countryId: string;
            sourceType: string | null;
            title: string | null;
            description: string | null;
            expectedShipments: string | null;
            requestedPlanId: string | null;
          }>
        >`SELECT o.pidUser,o.status,o.destinationCountry countryId,o.orderType sourceType,o.orderName title,NULL description,NULL expectedShipments,o.shippingPlan requestedPlanId FROM orders o WHERE o.pidOrder=${reference} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`
      : await db.$queryRaw<
          Array<{
            pidUser: string;
            status: string;
            countryId: string;
            sourceType: string | null;
            title: string | null;
            description: string | null;
            expectedShipments: string | null;
            requestedPlanId: string | null;
          }>
        >`SELECT s.pidUser,s.status,s.shippingTo countryId,s.ext2 sourceType,s.shippingName title,s.description,s.expectedShipments,s.shippingPlan requestedPlanId FROM shipping_only s WHERE s.pidShippingOnly=${reference} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
  if (!rows[0]?.pidUser) throw new WarehouseError('Order unavailable.', 404);
  return rows[0];
}
export async function warehouseAccess(
  db: Pick<Tx, '$queryRaw'>,
  actor: WarehouseActor,
  id: string,
  lock = false,
) {
  const [hint] = await db.$queryRaw<
    WarehouseRow[]
  >`SELECT * FROM warehouse_workspaces WHERE id=${id}`;
  if (!hint || (actor.kind === 'CUSTOMER' && hint.pidUser !== actor.id))
    throw new WarehouseError('Warehouse updates are not available yet.', 404);
  if (
    actor.kind !== 'CUSTOMER' &&
    actor.scopes &&
    !actor.scopes.includes(hint.originKind)
  )
    throw new WarehouseError(
      'This order is outside your assigned service.',
      403,
    );
  // Match the existing procurement lock order: original order first, warehouse record second.
  const origin = await warehouseOrigin(
    db,
    hint.originKind,
    hint.originId,
    lock,
  );
  const row = lock
    ? (
        await db.$queryRaw<
          WarehouseRow[]
        >`SELECT * FROM warehouse_workspaces WHERE id=${id} FOR UPDATE`
      )[0]
    : hint;
  if (
    !row ||
    row.pidUser !== origin.pidUser ||
    (actor.kind === 'CUSTOMER' && actor.id !== origin.pidUser)
  )
    throw new WarehouseError('Order unavailable.', 404);
  return {
    ...row,
    countryId: origin.countryId,
    requestedPlanId: origin.requestedPlanId,
    originStatus: origin.status,
    title: origin.title,
    source: {
      description: origin.description,
      expectedShipments: origin.expectedShipments,
    },
    revision: Number(row.revision),
    document: JSON.parse(row.data) as WarehouseDocument,
  };
}
export async function initializeWarehouse(
  db: PrismaClient,
  actor: WarehouseActor,
  kind: WarehouseKind,
  reference: string,
) {
  if (
    (actor.kind === 'CUSTOMER' && kind !== 'SHIPPING_ONLY') ||
    actor.canEdit === false ||
    (actor.scopes && !actor.scopes.includes(kind))
  )
    throw new WarehouseError(
      'Warehouse access required for this service.',
      403,
    );
  const origin = await warehouseOrigin(db, kind, reference);
  if (actor.kind === 'CUSTOMER' && origin.pidUser !== actor.id)
    throw new WarehouseError('Order unavailable.', 404);
  const [existing] = await db.$queryRaw<
    Array<{ id: string }>
  >`SELECT id FROM warehouse_workspaces WHERE originKind=${kind} AND originId=${reference}`;
  if (existing) return warehouseAccess(db, actor, existing.id);
  if (origin.sourceType === 'PARTNER_API')
    throw new WarehouseError(
      'Partner shipments retain their agreed partner pricing and fulfilment workflow.',
    );
  if (kind === 'PROCUREMENT') {
    const [purchase] = await db.$queryRaw<
      Array<{ state: string }>
    >`SELECT state FROM procurement_purchasing WHERE pidOrder=${reference}`;
    if (!purchase || purchase.state === 'LEGACY_REVIEW')
      throw new WarehouseError(
        'This order uses its original reviewer workflow. New warehouse checks apply to orders approved after cutover.',
      );
  } else if (
    [
      'product-shipped',
      'product-arrived',
      'product-delivered',
      'completed',
      'cancelled',
      'request-cancelled',
      'cancelled-request',
    ].includes(origin.status || '')
  )
    throw new WarehouseError(
      'This historical shipment is already dispatched or closed. Its existing history is unchanged.',
    );
  const initialDocument = emptyWarehouseDocument();
  initialDocument.intake = await readShippingIntake(db, kind, reference);
  const id = randomUUID();
  await db.$executeRaw`INSERT IGNORE INTO warehouse_workspaces(id,originKind,originId,pidUser,data) VALUES(${id},${kind},${reference},${origin.pidUser},${JSON.stringify(initialDocument)})`;
  const [row] = await db.$queryRaw<
    WarehouseRow[]
  >`SELECT * FROM warehouse_workspaces WHERE originKind=${kind} AND originId=${reference}`;
  return warehouseAccess(db, actor, row.id);
}
export async function warehouseEvent(
  tx: Tx,
  row: WarehouseRow,
  actor: WarehouseActor | { id: string; kind: 'SYSTEM' },
  revision: number,
  action: string,
  summary: string,
  payload: unknown,
  customerVisible: boolean,
  notifyCustomer = false,
  notifyStaff = false,
) {
  const eventId = randomUUID();
  await tx.$executeRaw`INSERT INTO warehouse_events(id,workspaceId,revision,actorId,actorKind,action,summary,payload,customerVisible) VALUES(${eventId},${row.id},${revision},${actor.id},${actor.kind},${action},${summary},${JSON.stringify(payload)},${customerVisible})`;
  const recipients: Array<{ id: string; kind: string }> = notifyCustomer
    ? [{ id: row.pidUser, kind: 'CUSTOMER' }]
    : [];
  if (notifyStaff) {
    const ids = await warehouseStaffRecipients(tx, row.originKind);
    recipients.push(...ids.map((id) => ({ id, kind: 'ADMIN' })));
  }
  for (const recipient of recipients) {
    const key = createHash('sha256')
      .update(eventId + ':' + recipient.kind + ':' + recipient.id)
      .digest('hex');
    await tx.$executeRaw`INSERT IGNORE INTO warehouse_notifications(id,workspaceId,eventId,recipientId,recipientKind) VALUES(${key},${row.id},${eventId},${recipient.id},${recipient.kind})`;
  }
}
function staff(actor: WarehouseActor, role?: 'REVIEWER' | 'WAREHOUSE') {
  if (
    actor.kind === 'CUSTOMER' ||
    actor.canEdit === false ||
    (role && actor.kind !== role && !actor.superadmin)
  )
    throw new WarehouseError('This action is not assigned to your role.', 403);
}
function customer(actor: WarehouseActor) {
  if (actor.kind !== 'CUSTOMER')
    throw new WarehouseError('This action is for the customer.', 403);
}
async function issueConfiguredShippingQuote(
  tx: Tx,
  dispatch: WarehouseDispatch,
  actor: WarehouseActor,
  revision: number,
  now: string,
) {
  const [fx] = await tx.$queryRaw<
    Array<{ ngnPerRmb: string; rmbPerUsd: string }>
  >`SELECT CAST(exNairaToYuan AS CHAR) ngnPerRmb,CAST(exYuanToDollar AS CHAR) rmbPerUsd FROM exchange_rate WHERE id=1`;
  if (!fx) throw new WarehouseError('Set the system exchange rates first.');
  // Validate positive exchange rates before using either conversion.
  decimalUnits(fx.ngnPerRmb, 6, false);
  decimalUnits(fx.rmbPerUsd, 6, false);
  let included: WarehouseCharge[];
  if (dispatch.method === 'EXTERNAL') {
    included = feeLines(await readWarehouseFees(tx), dispatch.forwardingRmb);
  } else {
    const [plan] = await tx.$queryRaw<
      Array<{
        name: string;
        unit: string;
        country: string;
        rate: string;
        currency: string;
      }>
    >`SELECT p.shippingPlanName name,COALESCE(p.shippingPlanUnit,'KG') unit,c.countryName country,CAST(CASE WHEN c.countryName='Nigeria' AND p.shippingPlanName='SEA_SHIPPING' THEN e.quotationSeaRateNgnPerCbm ELSE p.shippingPlanRate END AS CHAR) rate,CASE WHEN c.countryName='Nigeria' AND p.shippingPlanName='SEA_SHIPPING' THEN 'NGN' ELSE 'USD' END currency FROM shippingplan p JOIN country c ON c.pidCountry=p.countryId CROSS JOIN exchange_rate e WHERE e.id=1 AND p.pidShippingPlan=${dispatch.planId} AND COALESCE(p.status,'') NOT IN ('inactive','disabled','deleted','archived','draft','0') AND COALESCE(c.status,'') NOT IN ('inactive','disabled','deleted','archived','draft','0')`;
    if (!plan || (dispatch.method === 'SEA') !== /SEA/i.test(plan.name))
      throw new WarehouseError(
        'Choose an active shipping plan for these goods.',
      );
    decimalUnits(plan.rate, 6, false);
    const unit =
      dispatch.method === 'SEA' && /nigeria|ghana/i.test(plan.country)
        ? 'CBM'
        : plan.unit.toUpperCase() === 'CBM'
          ? 'CBM'
          : 'KG';
    if (dispatch.unit !== unit)
      throw new WarehouseError(`This route uses ${unit}.`);
    const charge = new Prisma.Decimal(dispatch.measurement).mul(plan.rate);
    const rmb =
      plan.currency === 'NGN'
        ? charge.div(fx.ngnPerRmb)
        : charge.mul(fx.rmbPerUsd);
    included = [
      {
        label: `${dispatch.method === 'SEA' ? 'Sea' : 'Air'} shipping: ${dispatch.measurement} ${unit} × ${plan.currency} ${plan.rate}/${unit}`,
        quantity: '1',
        unitRmb: rmb.toFixed(4),
      },
    ];
  }
  const extras = (dispatch.proposedCharges || []).map((line) => ({
    label: text(line.label, 'the reason for each additional charge', 240),
    quantity: line.quantity,
    unitRmb: line.unitRmb,
  }));
  const lines = [...included, ...extras];
  dispatch.quote = {
    id: randomUUID(),
    revision,
    lines,
    fx,
    ...quoteAmounts(lines, fx),
    issuedBy: actor.id,
    issuedAt: now,
  };
  dispatch.state = 'QUOTED';
}
function findReceipt(doc: WarehouseDocument, id: unknown) {
  const r = doc.receipts.find((r) => r.id === id);
  if (!r) throw new WarehouseError('Choose a received parcel.', 404);
  return r;
}
function findDispatch(doc: WarehouseDocument, id: unknown) {
  const d = doc.dispatches.find((d) => d.id === id);
  if (!d) throw new WarehouseError('Choose a dispatch.', 404);
  return d;
}
export function warehouseStore(db: PrismaClient) {
  return {
    async read(actor: WarehouseActor, id: string) {
      const row = await warehouseAccess(db, actor, id);
      const events =
        actor.kind === 'CUSTOMER'
          ? await db.$queryRaw<
              Array<{
                id: string;
                summary: string;
                createdAt: Date;
                action: string;
              }>
            >`SELECT id,summary,createdAt,action FROM warehouse_events WHERE workspaceId=${id} AND customerVisible=1 ORDER BY revision DESC LIMIT 100`
          : await db.$queryRaw<
              Array<{
                id: string;
                summary: string;
                createdAt: Date;
                action: string;
                actorId: string;
                actorKind: string;
              }>
            >`SELECT id,summary,createdAt,action,actorId,actorKind FROM warehouse_events WHERE workspaceId=${id} ORDER BY revision DESC LIMIT 200`;
      const notifications =
        actor.kind === 'CUSTOMER'
          ? []
          : await db.$queryRaw<
              Array<{
                id: string;
                recipientKind: string;
                status: string;
                providerId: string | null;
                errorCode: string | null;
                createdAt: Date;
              }>
            >`SELECT id,recipientKind,status,providerId,errorCode,createdAt FROM warehouse_notifications WHERE workspaceId=${id} ORDER BY createdAt DESC LIMIT 100`;
      const document = structuredClone(row.document);
      if (document.supplierParcels)
        document.supplierParcels = document.supplierParcels.map((p) => ({
          ...p,
          warehouseReceived: document.receipts.some((r) => r.sourceId === p.id),
        }));
      if (actor.kind === 'CUSTOMER') {
        delete document.publicRequestFingerprint;
        document.receipts = document.receipts.filter((r) => r.published);
        for (const receipt of document.receipts) {
          delete receipt.createKey;
          delete receipt.createFingerprint;
        }
        document.dispatches = document.dispatches.filter(
          (d) => d.state !== 'DRAFT',
        );
      }
      const [originalRoute] = await db.$queryRaw<
        Array<{
          country: string;
          planId: string | null;
          planName: string | null;
          unit: string | null;
        }>
      >`SELECT c.countryName country,p.pidShippingPlan planId,p.shippingPlanName planName,p.shippingPlanUnit unit FROM country c LEFT JOIN shippingplan p ON p.countryId=c.pidCountry AND (p.pidShippingPlan=${row.requestedPlanId} OR p.shippingPlanName=${row.requestedPlanId}) WHERE c.pidCountry=${row.countryId} OR LOWER(c.countryName)=LOWER(${row.countryId}) ORDER BY (p.pidShippingPlan=${row.requestedPlanId}) DESC LIMIT 1`;
      const requestedShipping: RequestedShipping = {
        country: originalRoute?.country || null,
        planId: originalRoute?.planId || row.requestedPlanId,
        planName: originalRoute?.planName || null,
        unit:
          /nigeria|ghana/i.test(originalRoute?.country || '') &&
          /SEA/i.test(originalRoute?.planName || '')
            ? 'CBM'
            : originalRoute?.unit?.toUpperCase() === 'CBM'
              ? 'CBM'
              : 'KG',
        destination:
          originalRoute?.country?.toLowerCase() === 'nigeria'
            ? 'Sure Imports Lagos office'
            : originalRoute?.country || '',
      };
      const invoiceIds = [
        ...new Set(
          document.dispatches.flatMap((d) =>
            d.quote?.invoiceId ? [d.quote.invoiceId] : [],
          ),
        ),
      ];
      const invoices = invoiceIds.length
        ? await db.$queryRaw<
            Array<{
              pidInvoice: string;
              invoiceNumber: string;
              status: string;
              balanceDue: string;
              currency: string;
            }>
          >`SELECT pidInvoice,invoiceNumber,status,CAST(balanceDue AS CHAR) balanceDue,currency FROM invoices WHERE pidUser=${row.pidUser} AND pidInvoice IN (${Prisma.join(invoiceIds)})`
        : [];
      return {
        invoices,
        id: row.id,
        originKind: row.originKind,
        originId: row.originId,
        originStatus: row.originStatus,
        countryId: row.countryId,
        requestedShipping,
        title: row.title,
        source: row.source,
        revision: row.revision,
        document,
        events,
        notifications,
      };
    },
    async mutate(
      actor: WarehouseActor,
      id: string,
      input: Record<string, unknown>,
    ) {
      return db.$transaction(
        async (tx) => {
          const row = await warehouseAccess(tx, actor, id, true),
            doc = row.document;
          if (
            input.action === 'save_receipt' &&
            !input.receiptId &&
            input.createKey
          ) {
            staff(actor, 'WAREHOUSE');
            const key = text(input.createKey, 'the arrival save reference', 80);
            const existing = doc.receipts.find((r) => r.createKey === key);
            if (existing) {
              if (!input.receipt || typeof input.receipt !== 'object')
                throw new WarehouseError('Enter valid arrival details.', 400);
              const fingerprint = createHash('sha256')
                .update(
                  JSON.stringify(
                    input.overageConfirmation
                      ? {
                          receipt: input.receipt,
                          overageConfirmation: input.overageConfirmation,
                        }
                      : input.receipt,
                  ),
                )
                .digest('hex');
              if (fingerprint !== existing.createFingerprint)
                throw new WarehouseError(
                  'This arrival was already saved. Refresh and edit its saved checks instead of creating another arrival.',
                );
              return {
                revision: row.revision,
                receiptId: existing.id,
                existing: true,
              };
            }
          }
          if (
            !Number.isSafeInteger(input.revision) ||
            input.revision !== row.revision
          )
            throw new WarehouseError(
              'This order was updated. Refresh before saving.',
            );
          if (
            [
              'request-cancelled',
              'cancelled-request',
              'cancelled',
              'product-delivered',
              'handed-to-shipper',
              'completed',
            ].includes(row.originStatus || '') &&
            input.action !== 'retry_notification'
          )
            throw new WarehouseError(
              'This order is closed. Its warehouse history is read-only.',
            );
          const action = text(input.action, 'an action', 48),
            now = new Date().toISOString();
          let summary = '',
            visible = false,
            notifyCustomer = false,
            notifyStaff = false;
          let savedReceiptId: string | undefined;
          if (action === 'retry_notification') {
            staff(actor, 'REVIEWER');
            const noticeId = text(input.notificationId, 'a notification', 80);
            if (input.confirmedNotDelivered !== true)
              throw new WarehouseError(
                'Check delivery before retrying this notice.',
              );
            text(input.note, 'the delivery check and retry reason');
            const [notice] = await tx.$queryRaw<
              Array<{ status: string }>
            >`SELECT status FROM warehouse_notifications WHERE id=${noticeId} AND workspaceId=${id} FOR UPDATE`;
            if (
              !notice ||
              !['REVIEW_REQUIRED', 'FAILED'].includes(notice.status)
            )
              throw new WarehouseError(
                'This notification cannot be retried. Accepted mail is not resent.',
              );
            await tx.$executeRaw`UPDATE warehouse_notifications SET status='PENDING',availableAt=NOW(3),claimedAt=NULL,errorCode=NULL WHERE id=${noticeId}`;
            summary =
              'Reviewer checked delivery and queued a notification retry.';
          } else if (
            action === 'save_expected_products' ||
            action === 'supplier_dispatch' ||
            action === 'cancel_supplier_dispatch'
          ) {
            if (row.originKind !== 'SHIPPING_ONLY')
              throw new WarehouseError(
                'The assigned buyer records procurement supplier dispatches.',
                403,
              );
            if (actor.canEdit === false || actor.kind !== 'CUSTOMER')
              throw new WarehouseError(
                'Only the customer can update expected products and supplier parcels.',
                403,
              );
            doc.expectedProducts ||= [];
            doc.supplierParcels ||= [];
            if (action === 'save_expected_products') {
              const next = cleanExpectedProducts(
                input.products,
                randomUUID,
                doc.expectedProducts,
              );
              for (const old of doc.expectedProducts) {
                const used = doc.supplierParcels.some((p) =>
                  p.items.some((i) => i.productId === old.id),
                );
                const updated = next.find((p) => p.id === old.id);
                if (
                  used &&
                  (!updated || JSON.stringify(updated) !== JSON.stringify(old))
                )
                  throw new WarehouseError(
                    'A dispatched product is locked. Add a separate product for additional goods.',
                  );
              }
              doc.expectedProducts = next;
              summary = 'Expected products updated.';
            } else {
              const old = input.parcelId
                ? doc.supplierParcels.find((p) => p.id === input.parcelId)
                : undefined;
              if (input.parcelId && !old)
                throw new WarehouseError('Supplier parcel unavailable.', 404);
              if (old && doc.receipts.some((r) => r.sourceId === old.id))
                throw new WarehouseError(
                  'This parcel has a warehouse arrival and its dispatch details are locked.',
                );
              if (action === 'cancel_supplier_dispatch') {
                if (!old)
                  throw new WarehouseError('Choose a supplier parcel.', 400);
                doc.supplierParcels = doc.supplierParcels.filter(
                  (p) => p.id !== old.id,
                );
                summary =
                  'Supplier dispatch cancelled before warehouse receipt.';
              } else {
                if (doc.supplierParcels.length >= 200 && !old)
                  throw new WarehouseError(
                    'This request has reached its supplier parcel limit.',
                  );
                const raw = input.parcel as SupplierParcel;
                if (!raw || !Array.isArray(raw.items))
                  throw new WarehouseError(
                    'Select the products in this parcel.',
                    400,
                  );
                const parcel: SupplierParcel = {
                  id: old?.id || randomUUID(),
                  supplier: text(raw.supplier, 'the supplier', 160),
                  courier: text(raw.courier, 'the courier', 100),
                  tracking: checkedTracking(raw.tracking),
                  items: raw.items.map((i) => ({
                    productId: text(i.productId, 'a product', 191),
                    quantity: String(i.quantity),
                  })),
                  dispatchedAt: old?.dispatchedAt || now,
                  recordedBy: actor.id,
                };
                validateParcel(
                  parcel,
                  doc.expectedProducts,
                  doc.supplierParcels,
                  doc,
                );
                if (old)
                  doc.supplierParcels[doc.supplierParcels.indexOf(old)] =
                    parcel;
                else doc.supplierParcels.push(parcel);
                summary = old
                  ? 'Supplier dispatch details corrected.'
                  : 'Supplier has shipped a parcel to our China warehouse.';
              }
            }
            delete doc.completedReceiptCheck;
            visible = true;
            notifyStaff = true;
          } else if (action === 'save_receipt') {
            staff(actor, 'WAREHOUSE');
            if (row.originKind === 'PROCUREMENT')
              throw new WarehouseError(
                'Record procurement quantities through the existing supplier receipt checks.',
              );
            if (doc.receipts.length >= 200 && !input.receiptId)
              throw new WarehouseError(
                'The order has reached its receipt limit.',
              );
            const old = input.receiptId
              ? findReceipt(doc, input.receiptId)
              : null;
            if (old) assertReceiptEditable(doc, old.id);
            const raw = input.receipt as WarehouseReceipt;
            if (
              !raw ||
              !Array.isArray(raw.lines) ||
              !raw.lines.length ||
              raw.lines.length > 100
            )
              throw new WarehouseError('Add the goods in this arrival.', 400);
            if (
              (!old && raw.lines.length !== 1) ||
              (old?.inspectionScope === 'PRODUCT' && raw.lines.length !== 1) ||
              (old && raw.lines.length > old.lines.length)
            )
              throw new WarehouseError(
                'Record each received product separately, with its own inspection photos.',
                400,
              );
            const sourceId = raw.sourceId || old?.sourceId;
            const parcel = sourceId
              ? doc.supplierParcels?.find((p) => p.id === sourceId)
              : undefined;
            const linked = !!doc.expectedProducts?.length;
            if ((!old || old.sourceId) && (!linked || !parcel))
              throw new WarehouseError(
                'Select an expected supplier parcel. The customer must record their products and supplier tracking first.',
              );
            if (old?.sourceId && old.sourceId !== parcel?.id)
              throw new WarehouseError(
                'A saved arrival cannot be moved to a different supplier parcel.',
              );
            if (
              parcel &&
              new Set(raw.lines.map((l) => l.productId)).size !==
                raw.lines.length
            )
              throw new WarehouseError('Select each parcel product once.', 400);
            const suppliedIds = raw.lines
              .map((line) => line.id)
              .filter(Boolean);
            if (
              old &&
              old.lines.length !== raw.lines.length &&
              raw.lines.some(
                (line) => !Object.prototype.hasOwnProperty.call(line, 'id'),
              )
            )
              throw new WarehouseError(
                'Refresh this screen before adding or removing saved products.',
              );
            if (new Set(suppliedIds).size !== suppliedIds.length)
              throw new WarehouseError(
                'A product is listed twice. Refresh the arrival and check its products.',
                400,
              );
            const receipt: WarehouseReceipt = {
              ...(!old || old.inspectionScope === 'PRODUCT'
                ? { inspectionScope: 'PRODUCT' as const }
                : {}),
              id: old?.id || randomUUID(),
              ...(old?.createKey
                ? {
                    createKey: old.createKey,
                    createFingerprint: old.createFingerprint,
                  }
                : !old && input.createKey
                  ? {
                      createKey: text(
                        input.createKey,
                        'the arrival save reference',
                        80,
                      ),
                      createFingerprint: createHash('sha256')
                        .update(
                          JSON.stringify(
                            input.overageConfirmation
                              ? {
                                  receipt: input.receipt,
                                  overageConfirmation:
                                    input.overageConfirmation,
                                }
                              : input.receipt,
                          ),
                        )
                        .digest('hex'),
                    }
                  : {}),
              supplier:
                parcel?.supplier || text(raw.supplier, 'the supplier', 240),
              tracking:
                parcel?.tracking ||
                text(raw.tracking, 'tracking or an arrival reference', 240),
              receivedAt: old?.receivedAt || now,
              sourceId: parcel?.id || old?.sourceId || null,
              lines: raw.lines.map((line, index) => {
                const previous = old
                  ? Object.prototype.hasOwnProperty.call(line, 'id')
                    ? old.lines.find((l) => l.id === line.id)
                    : old.lines[index]
                  : undefined;
                if (old && line.id && !previous)
                  throw new WarehouseError(
                    'A product no longer belongs to this arrival. Refresh and retry.',
                    409,
                  );
                const received = String(line.received),
                  accepted = String(line.accepted);
                if (decimalUnits(accepted) > decimalUnits(received, 6, false))
                  throw new WarehouseError(
                    'Quantity that passed inspection cannot exceed quantity received.',
                    400,
                  );
                const product = parcel
                  ? doc.expectedProducts?.find((p) => p.id === line.productId)
                  : undefined;
                let overage: WarehouseLine['overage'];
                if (parcel) {
                  const confirmedExtra = parcelArrivalLine(
                    doc,
                    parcel,
                    line.productId,
                    received,
                    old?.id,
                    input.overageConfirmation as
                      | { confirmed?: unknown; reason?: unknown }
                      | undefined,
                  );
                  if (confirmedExtra)
                    overage = { ...confirmedExtra, by: actor.id, at: now };
                  if (!product)
                    throw new WarehouseError(
                      'Choose an expected product.',
                      400,
                    );
                  const acceptedElsewhere = doc.receipts
                    .filter((r) => r.id !== old?.id)
                    .flatMap((r) => r.lines)
                    .filter((l) => l.productId === product.id)
                    .reduce(
                      (sum, l) => sum + decimalUnits(l.accepted),
                      BigInt(0),
                    );
                  const confirmedExtras = doc.receipts
                    .filter((r) => r.id !== old?.id)
                    .flatMap((r) => r.lines)
                    .filter((l) => l.productId === product.id)
                    .reduce(
                      (sum, l) =>
                        sum + decimalUnits(l.overage?.quantity || '0'),
                      decimalUnits(overage?.quantity || '0'),
                    );
                  if (
                    acceptedElsewhere + decimalUnits(accepted) >
                    decimalUnits(product.quantity) + confirmedExtras
                  )
                    throw new WarehouseError(
                      'Accepted quantities exceed the expected product total. Check previous arrivals before saving.',
                    );
                  if (previous && previous.productId !== line.productId)
                    throw new WarehouseError(
                      'Remove the previous row before selecting a different product.',
                    );
                }
                return {
                  ...(overage ? { overage } : {}),
                  id: previous?.id || randomUUID(),
                  productId: product?.id || previous?.productId || randomUUID(),
                  name:
                    product?.name || text(line.name, 'the product name', 240),
                  received,
                  accepted,
                  note: text(line.note || '', 'inspection notes', 2000, false),
                };
              }),
              photoIds: old?.photoIds || [],
              revision: old?.revision || 0,
              published: false,
              review: { state: 'PENDING', revision: 0 },
            };
            if (old) {
              const removed = old.lines.filter(
                (line) => !receipt.lines.some((l) => l.id === line.id),
              );
              if (
                doc.dispatches.some(
                  (d) =>
                    d.state !== 'CANCELLED' &&
                    d.allocations.some(
                      (a) =>
                        a.receiptId === old.id &&
                        removed.some((line) => line.id === a.lineId),
                    ),
                )
              )
                throw new WarehouseError(
                  'This product is included in a shipment. Update or cancel that shipment before removing it.',
                );
            }
            resetReceiptReview(receipt);
            if (old) doc.receipts[doc.receipts.indexOf(old)] = receipt;
            else doc.receipts.push(receipt);
            savedReceiptId = receipt.id;
            summary = old
              ? 'Warehouse receipt checks updated.'
              : `${receipt.lines[0].received} × ${receipt.lines[0].name} received in China${receipt.lines[0].overage ? `, including ${receipt.lines[0].overage.quantity} confirmed extra units` : ''}. Inspection is under way.`;
            if (!old) {
              visible = true;
              notifyCustomer = true;
            }
          } else if (action === 'publish_receipt') {
            staff(actor, 'WAREHOUSE');
            const receipt = findReceipt(doc, input.receiptId);
            assertReceiptEditable(doc, receipt.id);
            if (!receipt.photoIds.length)
              throw new WarehouseError(
                'Add at least one inspection photo before asking the customer to confirm.',
              );
            if (receipt.published)
              throw new WarehouseError(
                'This receipt is already available to the customer.',
              );
            receipt.published = true;
            receipt.review = { state: 'PENDING', revision: receipt.revision };
            visible = true;
            notifyCustomer = true;
            summary =
              receipt.lines.length === 1
                ? `${receipt.lines[0].name}: inspection photos are ready. Please confirm this product or flag a problem.`
                : 'New goods received in China. Please review the inspection photos and confirm or flag a problem.';
          } else if (
            ['confirm_receipt', 'flag_receipt', 'override_receipt'].includes(
              action,
            )
          ) {
            const receipt = findReceipt(doc, input.receiptId);
            assertReceiptEditable(doc, receipt.id);
            if (
              !receipt.published ||
              input.receiptRevision !== receipt.revision
            )
              throw new WarehouseError(
                'These inspection details changed. Refresh before responding.',
              );
            if (action === 'override_receipt') {
              staff(actor, 'REVIEWER');
              receipt.review = {
                state: 'OVERRIDDEN',
                revision: receipt.revision,
                by: actor.id,
                at: now,
                note: text(
                  input.note,
                  'the reason for overriding confirmation',
                ),
                agreement: text(
                  input.agreement,
                  'how and when the customer agreed',
                ),
              };
              summary =
                'A reviewer recorded the customer’s agreement to release these goods.';
              notifyCustomer = true;
            } else {
              customer(actor);
              const flag = action === 'flag_receipt';
              receipt.review = {
                state: flag ? 'FLAGGED' : 'CONFIRMED',
                revision: receipt.revision,
                by: actor.id,
                at: now,
                note: text(
                  input.note || '',
                  flag ? 'the problem' : 'a note',
                  2000,
                  flag,
                ),
              };
              summary = flag
                ? 'Customer flagged a problem with received goods.'
                : 'Customer confirmed the received goods.';
              notifyStaff = true;
            }
            visible = true;
          } else if (action === 'report_parcel_issue') {
            staff(actor, 'WAREHOUSE');
            if (doc.requests.filter((r) => !r.resolvedAt).length >= 5)
              throw new WarehouseError(
                'The existing parcel issues need review before adding another.',
              );
            doc.requests.push({
              id: randomUUID(),
              kind: 'PARCEL_ISSUE',
              tracking: text(
                input.tracking || '',
                'the number on the parcel',
                160,
                false,
              ),
              by: actor.id,
              at: now,
              text: text(input.note, 'the parcel discrepancy'),
            });
            delete doc.completedReceiptCheck;
            summary =
              'The warehouse reported a parcel discrepancy for reviewer attention.';
            visible = true;
            notifyCustomer = true;
            notifyStaff = true;
          } else if (action === 'request_change') {
            customer(actor);
            if (doc.completedReceiptCheck && !hasUndispatchedGoods(doc))
              throw new WarehouseError(
                'All confirmed goods are already dispatched. Contact our team about a shipment in transit.',
              );
            if (doc.requests.filter((r) => !r.resolvedAt).length >= 5)
              throw new WarehouseError(
                'Your existing shipping requests are being reviewed.',
              );
            doc.requests.push({
              id: randomUUID(),
              by: actor.id,
              at: now,
              text: text(input.note, 'your shipping change request'),
            });
            summary = 'Customer requested a shipping change.';
            visible = true;
            notifyStaff = true;
          } else if (action === 'resolve_request') {
            staff(actor, 'REVIEWER');
            const request = doc.requests.find((r) => r.id === input.requestId);
            if (!request || request.resolvedAt)
              throw new WarehouseError(
                'This request is already resolved or unavailable.',
              );
            text(input.note, 'the agreed resolution');
            request.resolvedAt = now;
            request.resolvedBy = actor.id;
            request.resolutionNote = text(
              input.note,
              'the agreed resolution',
              400,
            );
            summary =
              (request.kind === 'PARCEL_ISSUE'
                ? 'Parcel issue resolved: '
                : 'Shipping change request resolved: ') +
              text(input.note, 'the agreed resolution', 400);
            visible = true;
            notifyCustomer = true;
          } else if (action === 'confirm_all_received') {
            staff(actor, 'WAREHOUSE');
            assertExpectedGoodsReceived(doc);
            if (doc.requests.some((r) => !r.resolvedAt))
              throw new WarehouseError(
                'Resolve the open parcel issues and shipping requests first.',
              );
            if (
              !doc.receipts.length ||
              doc.receipts.some((r) => !receiptApproved(r))
            )
              throw new WarehouseError(
                'Every arrival needs completed customer review first.',
              );
            if (row.originKind === 'PROCUREMENT') {
              const [operations] = await tx.$queryRaw<
                Array<{ data: string }>
              >`SELECT data FROM procurement_operations WHERE pidOrder=${row.originId}`;
              if (!operations || !JSON.parse(operations.data).warehouseVerified)
                throw new WarehouseError(
                  'Complete the existing procurement warehouse verification first.',
                );
            }
            doc.completedReceiptCheck = {
              by: actor.id,
              at: now,
              note: text(
                input.note,
                'confirmation of the full expected shipment',
              ),
              receiptVersions: Object.fromEntries(
                doc.receipts.map((r) => [r.id, r.revision]),
              ),
            };
            summary =
              'The warehouse confirmed all expected goods have arrived and receipt checks are complete.';
            visible = true;
            notifyCustomer = true;
          } else if (
            action === 'save_dispatch' ||
            action === 'issue_dispatch'
          ) {
            staff(actor);
            if (action === 'issue_dispatch') {
              staff(actor, 'WAREHOUSE');
              if (row.originKind !== 'SHIPPING_ONLY')
                throw new WarehouseError(
                  'Procurement orders retain their prepaid shipping reconciliation.',
                );
            }
            if (
              row.originKind === 'PROCUREMENT' &&
              !['approved', 'warehouse-balance-due'].includes(row.originStatus)
            )
              throw new WarehouseError(
                'This order is already in another fulfilment or payment stage. Resolve that stage with the reviewer before preparing a warehouse dispatch.',
              );
            const old = input.dispatchId
              ? findDispatch(doc, input.dispatchId)
              : null;
            const raw = (input.dispatch || old) as WarehouseDispatch;
            if (!raw) throw new WarehouseError('Enter dispatch details.', 400);
            if (old && old.state !== 'DRAFT')
              throw new WarehouseError(
                'This dispatch is locked. Use the recorded shipping-change process to replace a quoted plan.',
              );
            if (old?.quote?.invoiceId)
              throw new WarehouseError(
                'This dispatch has an invoice. Reconcile or cancel it with a reviewer before replacing the quote.',
              );
            if (
              !['AIR', 'SEA', 'EXTERNAL'].includes(raw.method) ||
              !['KG', 'CBM'].includes(raw.unit)
            )
              throw new WarehouseError(
                'Choose a shipping method and measurement unit.',
                400,
              );
            if (!Array.isArray(raw.allocations))
              throw new WarehouseError('Choose the goods.', 400);
            const dispatch: WarehouseDispatch = {
              id: old?.id || randomUUID(),
              method: raw.method,
              planId:
                raw.method === 'EXTERNAL'
                  ? null
                  : text(raw.planId, 'a shipping plan', 191),
              allocations: raw.allocations.map((a) => ({
                receiptId: text(a.receiptId, 'a receipt', 80),
                lineId: text(a.lineId, 'an item', 80),
                quantity: String(a.quantity),
              })),
              measurement: String(raw.measurement),
              unit: raw.unit,
              state: 'DRAFT',
              quote: null,
              shipper: text(raw.shipper || '', 'the shipper', 240, false),
              destination: text(
                raw.destination,
                'the delivery or handover destination',
                1000,
              ),
              tracking: text(
                raw.tracking || '',
                'the tracking reference',
                240,
                false,
              ),
              dispatchedAt: null,
              dispatchedBy: null,
              note: text(raw.note || '', 'a dispatch note', 2000, false),
            };
            if (raw.arrangement !== undefined) {
              if (
                !['REQUESTED', 'SPLIT', 'EXTERNAL'].includes(raw.arrangement) ||
                (raw.arrangement === 'EXTERNAL') !==
                  (dispatch.method === 'EXTERNAL')
              )
                throw new WarehouseError(
                  'Choose how Sure Imports will ship these goods, or explicitly select another agent in China.',
                  400,
                );
              dispatch.arrangement = raw.arrangement;
              if (raw.arrangement !== 'REQUESTED')
                dispatch.arrangementNote = text(
                  raw.arrangementNote,
                  'the customer’s requested shipping change or agreement',
                  2000,
                );
            }
            if (raw.proposedCharges !== undefined) {
              if (!Array.isArray(raw.proposedCharges))
                throw new WarehouseError(
                  'Check the proposed extra charges.',
                  400,
                );
              if (raw.proposedCharges.length) {
                quoteAmounts(raw.proposedCharges, {
                  ngnPerRmb: '1',
                  rmbPerUsd: '1',
                });
                dispatch.proposedCharges = structuredClone(raw.proposedCharges);
              }
            }
            if (dispatch.method === 'EXTERNAL') {
              dispatch.forwardingRmb =
                raw.forwardingRmb == null || raw.forwardingRmb === ''
                  ? null
                  : String(raw.forwardingRmb).trim();
              if (dispatch.forwardingRmb !== null) {
                staff(actor, 'WAREHOUSE');
                decimalUnits(dispatch.forwardingRmb, 4);
              }
            }
            decimalUnits(dispatch.measurement, 6, false);
            checkAllocations(doc, dispatch);
            if (dispatch.planId) {
              const [plan] = await tx.$queryRaw<
                Array<{ unit: string; name: string; countryId: string }>
              >`SELECT shippingPlanUnit unit,shippingPlanName name,countryId FROM shippingplan WHERE pidShippingPlan=${dispatch.planId} AND COALESCE(status,'') NOT IN ('inactive','disabled','deleted','archived','draft','0')`;
              if (
                !plan ||
                (dispatch.method === 'SEA') !== /SEA/i.test(plan.name)
              )
                throw new WarehouseError(
                  'Choose a configured plan for this shipping method.',
                );
              if (
                dispatch.arrangement === 'REQUESTED' &&
                (!row.requestedPlanId ||
                  (dispatch.planId !== row.requestedPlanId &&
                    plan.name !== row.requestedPlanId))
              )
                throw new WarehouseError(
                  'This differs from the order’s original shipping method. Record the customer’s agreed change instead.',
                );
              const [country] = await tx.$queryRaw<
                Array<{ countryName: string }>
              >`SELECT countryName FROM country WHERE pidCountry=${plan.countryId}`;
              if (
                row.countryId &&
                plan.countryId !== row.countryId &&
                country?.countryName?.toLowerCase() !==
                  row.countryId.toLowerCase()
              )
                throw new WarehouseError(
                  'Choose a shipping plan for this order’s destination.',
                );
              dispatch.countryName = country?.countryName;
              const unit =
                /nigeria|ghana/i.test(country?.countryName || '') &&
                dispatch.method === 'SEA'
                  ? 'CBM'
                  : plan.unit?.toUpperCase() === 'CBM'
                    ? 'CBM'
                    : 'KG';
              if (dispatch.unit !== unit)
                throw new WarehouseError(`This route uses ${unit}.`);
            }
            if (old) doc.dispatches[doc.dispatches.indexOf(old)] = dispatch;
            else {
              if (doc.dispatches.length >= 100)
                throw new WarehouseError(
                  'The order has reached its dispatch limit.',
                );
              doc.dispatches.push(dispatch);
            }
            summary = 'Dispatch plan saved.';
            if (action === 'issue_dispatch') {
              checkAllocations(doc, dispatch, true);
              await issueConfiguredShippingQuote(
                tx,
                dispatch,
                actor,
                row.revision + 1,
                now,
              );
              summary =
                'Your shipping charges are ready. Review and approve the shipment in your dashboard.';
              visible = true;
              notifyCustomer = true;
            }
          } else if (action === 'set_forwarding_cost') {
            staff(actor, 'WAREHOUSE');
            const dispatch = findDispatch(doc, input.dispatchId);
            if (
              dispatch.method !== 'EXTERNAL' ||
              dispatch.state !== 'DRAFT' ||
              dispatch.quote
            )
              throw new WarehouseError(
                'Forwarding can only be updated on a draft nominated-shipper dispatch. Agreed quotes must follow the shipping-change process.',
              );
            const amount = text(
              input.forwardingRmb,
              'the actual forwarding cost in RMB',
              30,
            );
            decimalUnits(amount, 4);
            dispatch.forwardingRmb = amount;
            summary =
              'Actual forwarding cost recorded for this nominated-shipper dispatch.';
          } else if (action === 'quote_dispatch') {
            staff(actor, row.originKind === 'PROCUREMENT' ? undefined : 'REVIEWER');
            if (row.originKind === 'PROCUREMENT' && !doc.completedReceiptCheck)
              throw new WarehouseError('Complete the final procurement warehouse confirmation before issuing a shipping quote.');
            const dispatch = findDispatch(doc, input.dispatchId);
            if (dispatch.state !== 'DRAFT')
              throw new WarehouseError('Only a draft dispatch can be quoted.');
            if (input.eligibilityConfirmed !== true)
              throw new WarehouseError(
                'Check route eligibility and the complete charges before issuing this quote.',
              );
            const [fx] = await tx.$queryRaw<
              Array<{ ngnPerRmb: string; rmbPerUsd: string }>
            >`SELECT CAST(exNairaToYuan AS CHAR) ngnPerRmb,CAST(exYuanToDollar AS CHAR) rmbPerUsd FROM exchange_rate WHERE id=1`;
            if (!fx)
              throw new WarehouseError('Set the system exchange rates first.');
            let rawLines = input.lines as WarehouseCharge[];
            if (dispatch.method === 'EXTERNAL') {
              const fees = await readWarehouseFees(tx);
              if (input.feeSettingsRevision !== fees.revision)
                throw new WarehouseError(
                  'Outside-shipper settings changed. Refresh the quote before continuing.',
                );
              if (!Array.isArray(rawLines))
                throw new WarehouseError('Check the additional charges.', 400);
              rawLines = [
                ...feeLines(fees, dispatch.forwardingRmb),
                ...rawLines,
              ];
            }
            const amounts = quoteAmounts(rawLines, fx);
            const lines = rawLines.map((line) => ({
              label: text(line.label, 'a charge description', 240),
              quantity: line.quantity.trim(),
              unitRmb: line.unitRmb.trim(),
            }));
            dispatch.quote = {
              id: randomUUID(),
              revision: row.revision + 1,
              lines: structuredClone(lines),
              fx,
              ...amounts,
              issuedBy: actor.id,
              issuedAt: now,
            };
            dispatch.state = 'QUOTED';
            summary =
              'Your shipping plan and itemised charges are ready for review.';
            visible = true;
            notifyCustomer = true;
          } else if (action === 'accept_dispatch') {
            customer(actor);
            const dispatch = findDispatch(doc, input.dispatchId);
            if (
              dispatch.state !== 'QUOTED' ||
              !dispatch.quote ||
              input.quoteId !== dispatch.quote.id
            )
              throw new WarehouseError(
                'The quote changed. Review the latest plan.',
              );
            checkAllocations(doc, dispatch, true);
            dispatch.quote.acceptedBy = actor.id;
            dispatch.quote.acceptedAt = now;
            dispatch.state = 'ACCEPTED';

            summary = 'Customer accepted the shipping plan and charges.';
            visible = true;
            notifyStaff = true;
          } else if (action === 'link_invoice') {
            staff(actor, 'REVIEWER');
            const dispatch = findDispatch(doc, input.dispatchId),
              quote = dispatch.quote;
            if (
              !quote ||
              ['CANCELLED', 'CHANGE_PENDING'].includes(dispatch.state) ||
              dispatch.releasedAt ||
              quote.invoiceId
            )
              throw new WarehouseError(
                'This quote cannot accept another invoice.',
              );
            const invoiceId = text(
                input.invoiceId,
                'an issued invoice reference',
                191,
              ),
              [invoice] = await tx.$queryRaw<
                Array<{
                  pidUser: string;
                  status: string;
                  currency: string;
                  grandTotal: string;
                  notes: string | null;
                }>
              >`SELECT pidUser,status,currency,notes,CAST(grandTotal AS CHAR) grandTotal FROM invoices WHERE pidInvoice=${invoiceId} FOR UPDATE`;
            if (
              !invoice ||
              invoice.pidUser !== row.pidUser ||
              ['DRAFT', 'CANCELLED', 'VOID'].includes(invoice.status)
            )
              throw new WarehouseError(
                'Choose an issued invoice belonging to this customer.',
              );
            if (!invoice.notes?.includes('WAREHOUSE_QUOTE:' + quote.id))
              throw new WarehouseError(
                'Create this invoice from the warehouse quote. An unrelated paid invoice cannot fund this dispatch.',
              );
            const [bound] = await tx.$queryRaw<
              Array<{ quoteId: string }>
            >`SELECT quoteId FROM warehouse_invoice_links WHERE invoiceId=${invoiceId} AND workspaceId=${id} AND dispatchId=${dispatch.id} AND quoteId=${quote.id}`;
            if (!bound)
              throw new WarehouseError(
                'Prepare a new invoice from the agreed warehouse quote. Existing payments cannot be reused for another charge.',
              );
            const expected =
              invoice.currency === 'NGN'
                ? quote.totalNgn
                : invoice.currency === 'USD'
                  ? quote.totalUsd
                  : null;
            if (
              expected === null ||
              decimalUnits(String(invoice.grandTotal), 2) !==
                decimalUnits(expected, 2)
            )
              throw new WarehouseError(
                'The invoice currency and total must match this quote exactly.',
              );
            await tx.$executeRaw`INSERT IGNORE INTO warehouse_invoice_links(invoiceId,workspaceId,dispatchId,quoteId) VALUES(${invoiceId},${id},${dispatch.id},${quote.id})`;
            quote.invoiceId = invoiceId;
            summary = 'Existing invoice linked to the dispatch charges.';
            visible = true;
            notifyCustomer = true;
          } else if (action === 'dispatch') {
            staff(actor, 'WAREHOUSE');
            const dispatch = findDispatch(doc, input.dispatchId);
            if (
              row.originKind === 'SHIPPING_ONLY' &&
              doc.expectedProducts?.length
            ) {
              assertExpectedGoodsReceived(doc);
              if (
                !doc.receipts.length ||
                doc.receipts.some((receipt) => !receiptApproved(receipt))
              )
                throw new WarehouseError(
                  'Every arrival needs completed customer review before dispatch.',
                );
              if (doc.requests.some((request) => !request.resolvedAt))
                throw new WarehouseError(
                  'Resolve the open parcel issues and shipping requests before dispatch.',
                );
              // Recording dispatch is the warehouse manager's final confirmation.
              // Verify the actual records under the workspace lock instead of
              // requiring a second, separately saved confirmation flag.
              doc.completedReceiptCheck = {
                by: actor.id,
                at: now,
                note: 'All expected goods received, inspection passed and customer reviews complete; verified when the warehouse manager recorded dispatch.',
                receiptVersions: Object.fromEntries(
                  doc.receipts.map((receipt) => [receipt.id, receipt.revision]),
                ),
              };
            }
            dispatch.tracking = text(
              dispatch.method === 'EXTERNAL' ? input.tracking : row.originId,
              'tracking or a handover reference',
              240,
            );
            let settled = false;
            if (dispatch.quote?.invoiceId) {
              const [invoice] = await tx.$queryRaw<
                Array<{
                  status: string;
                  balanceDue: string;
                  pidUser: string;
                  currency: string;
                  grandTotal: string;
                }>
              >`SELECT status,currency,CAST(grandTotal AS CHAR) grandTotal,CAST(balanceDue AS CHAR) balanceDue,pidUser FROM invoices WHERE pidInvoice=${dispatch.quote.invoiceId} FOR UPDATE`;
              settled =
                !!invoice &&
                invoice.pidUser === row.pidUser &&
                invoice.status === 'PAID' &&
                Number(invoice.balanceDue) === 0 &&
                ((invoice.currency === 'NGN' &&
                  String(invoice.grandTotal) === dispatch.quote.totalNgn) ||
                  (invoice.currency === 'USD' &&
                    String(invoice.grandTotal) === dispatch.quote.totalUsd));
            }
            assertDispatchReady(
              doc,
              dispatch,
              settled,
              paymentRequiredBeforeChinaDispatch(
                row.originKind,
                dispatch.countryName,
                dispatch.method,
              ),
            );
            dispatch.state = 'DISPATCHED';
            dispatch.dispatchedAt = now;
            dispatch.dispatchedBy = actor.id;
            summary =
              dispatch.method === 'EXTERNAL'
                ? 'Goods handed to the customer’s nominated shipper.'
                : 'Goods dispatched from China by ' +
                  dispatch.method.toLowerCase() +
                  '.';
            visible = true;
            notifyCustomer = true;
          } else if (action === 'mark_arrived') {
            staff(actor, 'REVIEWER');
            const dispatch = findDispatch(doc, input.dispatchId);
            if (
              dispatch.state !== 'DISPATCHED' ||
              dispatch.method === 'EXTERNAL' ||
              dispatch.arrivedAt
            )
              throw new WarehouseError(
                'Choose a dispatched consignment awaiting arrival.',
              );
            text(input.note, 'the arrival confirmation or reference');
            dispatch.arrivedAt = now;
            dispatch.arrivedBy = actor.id;
            summary =
              'A consignment has arrived at our destination office. Any remaining shipping balance is available for payment before collection or onward delivery.';
            visible = true;
            notifyCustomer = true;
          } else if (action === 'release_dispatch') {
            staff(actor, 'REVIEWER');
            const dispatch = findDispatch(doc, input.dispatchId);
            if (
              dispatch.state !== 'DISPATCHED' ||
              !dispatch.arrivedAt ||
              dispatch.releasedAt
            )
              throw new WarehouseError(
                'Confirm this consignment’s arrival before releasing it.',
              );
            if (!['PICKUP', 'WAYBILL'].includes(String(input.method)))
              throw new WarehouseError(
                'Choose customer collection or onward delivery.',
              );
            if (!dispatch.quote)
              throw new WarehouseError(
                'The agreed shipping quote is unavailable.',
              );
            if (decimalUnits(dispatch.quote.totalRmb, 2) > BigInt(0)) {
              const [invoice] = await tx.$queryRaw<
                Array<{
                  pidUser: string;
                  status: string;
                  currency: string;
                  grandTotal: string;
                  balanceDue: string;
                }>
              >`SELECT pidUser,status,currency,CAST(grandTotal AS CHAR) grandTotal,CAST(balanceDue AS CHAR) balanceDue FROM invoices WHERE pidInvoice=${dispatch.quote.invoiceId || ''} FOR UPDATE`;
              if (
                !invoice ||
                invoice.pidUser !== row.pidUser ||
                invoice.status !== 'PAID' ||
                Number(invoice.balanceDue) !== 0 ||
                !(
                  (invoice.currency === 'NGN' &&
                    invoice.grandTotal === dispatch.quote.totalNgn) ||
                  (invoice.currency === 'USD' &&
                    invoice.grandTotal === dispatch.quote.totalUsd)
                )
              )
                throw new WarehouseError(
                  'Settle this consignment’s agreed balance before collection or onward delivery.',
                );
            }
            dispatch.releasedAt = now;
            dispatch.releasedBy = actor.id;
            dispatch.releaseMethod = input.method as 'PICKUP' | 'WAYBILL';
            dispatch.releaseReference = text(
              input.reference,
              'the collection or waybill reference',
              240,
            );
            summary =
              input.method === 'PICKUP'
                ? 'The customer collected this consignment.'
                : 'This consignment was released for onward delivery.';
            visible = true;
            notifyCustomer = true;
          } else if (action === 'prepare_dispatch_change') {
            staff(actor, 'REVIEWER');
            const dispatch = findDispatch(doc, input.dispatchId);
            if (
              dispatch.state === 'DISPATCHED' ||
              dispatch.state === 'CANCELLED' ||
              dispatch.state === 'CHANGE_PENDING'
            )
              throw new WarehouseError(
                'This dispatch cannot start another change.',
              );
            const reason = text(
              input.note,
              'the requested change and customer agreement',
            );
            const invoiceId = dispatch.quote?.invoiceId;
            if (!invoiceId)
              throw new WarehouseError(
                'Cancel the unbilled plan and prepare its replacement.',
              );
            const [invoice] = await tx.$queryRaw<
              Array<{
                pidUser: string;
                status: string;
                currency: string;
                amountPaid: string;
              }>
            >`SELECT pidUser,status,currency,CAST(amountPaid AS CHAR) amountPaid FROM invoices WHERE pidInvoice=${invoiceId} FOR UPDATE`;
            if (!invoice || invoice.pidUser !== row.pidUser)
              throw new WarehouseError('Invoice unavailable.');
            if (decimalUnits(String(invoice.amountPaid), 2) === BigInt(0)) {
              if (invoice.status !== 'CANCELLED')
                throw new WarehouseError(
                  'Cancel the unpaid invoice in Invoicing first. Its customer payment link must be closed before replacing the plan.',
                );
              dispatch.state = 'CANCELLED';
            } else {
              if (invoice.status !== 'PAID' && invoice.status !== 'CANCELLED')
                throw new WarehouseError(
                  'Cancel the remaining balance on the partially paid invoice in Invoicing first.',
                );
              const refundId =
                'WHREF' +
                createHash('sha256')
                  .update(invoiceId)
                  .digest('hex')
                  .slice(0, 32);
              const prior = await tx.$queryRaw<
                Array<{ pidRefund: string }>
              >`SELECT pidRefund FROM refund_records WHERE serviceType='SHIPPING_INVOICE' AND pidOrder=${invoiceId} AND refundStatus NOT IN ('cancelled','void') FOR UPDATE`;
              if (prior.length)
                throw new WarehouseError(
                  'This invoice already has a refund record. Reconcile that refund before making another change.',
                );
              const details = JSON.stringify({
                warehouseRecord: id,
                dispatchId: dispatch.id,
                quoteId: dispatch.quote!.id,
                invoiceId,
                reason,
                sourceCurrency: invoice.currency,
                sourceAmount: invoice.amountPaid,
              });
              await tx.refund_records.create({
                data: {
                  pidRefund: refundId,
                  pidUser: row.pidUser,
                  pidOrder: invoiceId,
                  amount: invoice.amountPaid,
                  currency: invoice.currency,
                  serviceType: 'SHIPPING_INVOICE',
                  refundStatus: 'pending',
                  ext1: 'WAREHOUSE_PLAN_CHANGE',
                  ext2: details,
                  updatedAt: new Date(),
                },
              });
              await tx.refund_events.create({
                data: {
                  id: randomUUID(),
                  refundId,
                  eventType: 'WAREHOUSE_CHANGE_CREDIT',
                  actorPid: actor.id,
                  detailsJson: details,
                },
              });
              dispatch.quote!.refundId = refundId;
              dispatch.state = 'CHANGE_PENDING';
            }
            summary =
              dispatch.state === 'CANCELLED'
                ? 'The unbilled shipping plan was cancelled for replacement.'
                : 'Your shipping change is awaiting refund settlement. Your credit is available in Dashboard → Refunds.';
            visible = true;
            notifyCustomer = true;
          } else if (action === 'finish_dispatch_change') {
            staff(actor, 'REVIEWER');
            const dispatch = findDispatch(doc, input.dispatchId),
              refundId = dispatch.quote?.refundId;
            if (dispatch.state !== 'CHANGE_PENDING' || !refundId)
              throw new WarehouseError(
                'This plan has no pending refund change.',
              );
            const [refund] = await tx.$queryRaw<
              Array<{ amount: string; currency: string; pidUser: string }>
            >`SELECT amount,currency,pidUser FROM refund_records WHERE pidRefund=${refundId} FOR UPDATE`;
            const [settlement] = await tx.$queryRaw<
              Array<{
                sourceAmount: string;
                sourceCurrency: string;
                status: string;
              }>
            >`SELECT CAST(sourceAmount AS CHAR) sourceAmount,sourceCurrency,status FROM refund_settlements WHERE refundId=${refundId} AND status='SETTLED' FOR UPDATE`;
            if (
              !refund ||
              refund.pidUser !== row.pidUser ||
              !settlement ||
              settlement.sourceCurrency !== refund.currency ||
              decimalUnits(String(settlement.sourceAmount), 2) !==
                decimalUnits(String(refund.amount), 2)
            )
              throw new WarehouseError(
                'Settle the existing refund before replacing this paid shipping plan.',
              );
            await tx.$executeRaw`UPDATE invoice_affiliate_commission_snapshots SET status='VOIDED' WHERE pidInvoice=${dispatch.quote!.invoiceId!}`;
            dispatch.state = 'CANCELLED';
            summary =
              'The earlier shipping payment was refunded. The remaining goods can now receive a replacement plan.';
            visible = true;
            notifyCustomer = true;
          } else if (action === 'cancel_dispatch') {
            staff(actor, 'REVIEWER');
            const dispatch = findDispatch(doc, input.dispatchId);
            if (dispatch.state === 'DISPATCHED' || dispatch.quote?.invoiceId)
              throw new WarehouseError(
                'Dispatched or invoiced plans need reconciliation before cancellation.',
              );
            text(input.note, 'the cancellation reason');
            dispatch.state = 'CANCELLED';
            summary =
              'Undispatched shipping plan cancelled: ' +
              text(input.note, 'the reason', 400);
            visible = true;
            notifyCustomer = true;
          } else throw new WarehouseError('Choose a supported action.', 400);
          if (JSON.stringify(doc).length > 1500000)
            throw new WarehouseError(
              'This record is too large. Contact a reviewer.',
            );
          await applyWarehouseProjection(tx, row, doc);
          const revision = row.revision + 1;
          await tx.$executeRaw`UPDATE warehouse_workspaces SET data=${JSON.stringify(doc)},revision=${revision},updatedAt=NOW(3) WHERE id=${id} AND revision=${row.revision}`;
          await warehouseEvent(
            tx,
            row,
            actor,
            revision,
            action,
            summary,
            { input, before: row.data, after: doc },
            visible,
            notifyCustomer,
            notifyStaff,
          );
          return {
            revision,
            ...(savedReceiptId ? { receiptId: savedReceiptId } : {}),
          };
        },
        { timeout: 20000 },
      );
    },
  };
}
