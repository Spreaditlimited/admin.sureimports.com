import { receiptApproved, type WarehouseDocument } from "../warehouse/policy";
import { warehouseEvent, type WarehouseRow } from "../warehouse/store";
import { checkedTracking, trackingKey } from "../warehouse/parcels";
import { syncProcurementReceipts } from "../warehouse/procurement";
import { queueOperationsNotice } from "./operations-notifications";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  OperationsError,
  units,
  money,
  text,
  currency,
  calculateBudget,
  initialDomesticCharges,
  cleanExtraCharges,
  extraChargesTotal,
  budgetFor,
  receiptTotals,
  fundingState,
  assertWarehouseReady,
  canChangeBuyer,
  type OperationsDoc,
  type CostDraft,
  type SupplierShipment,
  type Measurements,
} from "./operations-policy";
type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
export type OperationsActor = {
  pidUser: string;
  reviewer: boolean;
  buyer: boolean;
  warehouse: boolean;
  canFund: boolean;
};
export type OperationsRecord = {
  pidOrder: string;
  revision: number;
  data: OperationsDoc;
  budgetState: string;
  fundingState: string;
  warehouseState: string;
  updatedAt: Date;
};
export function decodeOperations(row: OperationsRecord): OperationsRecord {
  return {
    ...row,
    data: typeof row.data === "string" ? JSON.parse(row.data) : row.data,
  };
}
export async function ensureOperations(tx: Tx, pidOrder: string) {
  const [row] = await tx.$queryRaw<
    OperationsRecord[]
  >`SELECT * FROM procurement_operations WHERE pidOrder=${pidOrder}`;
  if (row) return decodeOperations(row);
  const [order] = await tx.$queryRaw<
    Array<{
      currencyType: string | null;
      orderShippingCost: string | null;
      orderTotalCost: string | null;
      shippingMeasurementUnit: string | null;
      unit: string | null;
      devicePhoneRateNgn: number | null;
      deviceLaptopRateNgn: number | null;
    }>
  >`SELECT o.currencyType,o.orderShippingCost,o.orderTotalCost,o.shippingMeasurementUnit,o.devicePhoneRateNgn,o.deviceLaptopRateNgn,s.shippingPlanUnit unit FROM orders o LEFT JOIN shippingplan s ON s.pidShippingPlan=o.shippingPlan WHERE o.pidOrder=${pidOrder}`;
  if (!order) throw new OperationsError("Order not found.", 404);
  const products = await tx.$queryRaw<
    Array<{
      pidProduct: string;
      productName: string | null;
      productLink: string | null;
      productInfo: string | null;
      productQuantity: number | null;
      productPrice: number | null;
      productCategory: string | null;
    }>
  >`SELECT pidProduct,productName,productLink,productInfo,productQuantity,productPrice,productCategory FROM products WHERE pidOrder=${pidOrder} ORDER BY id`;
  const hasDevicePricing =
    order.devicePhoneRateNgn != null || order.deviceLaptopRateNgn != null;
  const deviceCount = hasDevicePricing
    ? products.filter((p) =>
        ["PHONE", "LAPTOP"].includes(p.productCategory || ""),
      ).length
    : 0;
  const doc: OperationsDoc = {
    version: 1,
    source: products.map((p) => ({
      id: p.pidProduct,
      name: p.productName || "Ordered product",
      link: p.productLink,
      info: p.productInfo || "",
      quantity: String(p.productQuantity || 0),
      estimatedUnit: p.productPrice == null ? null : String(p.productPrice),
      currency: order.currencyType || "USD",
    })),
    original: {
      domesticEstimateUsd: "5.00",
      shippingEstimateUsd: order.orderShippingCost,
      totalEstimateUsd: order.orderTotalCost,
      currency: order.currencyType || "USD",
      recordedAt: new Date().toISOString(),
    },
    draft: {
      lines: products.map((p) => ({
        productId: p.pidProduct,
        unitPrice: "",
        currency: order.currencyType === "USD" ? "USD" : "CNY",
      })),
      domestic: initialDomesticCharges(
        products.map((p) => ({
          id: p.pidProduct,
          name: p.productName || "Ordered product",
        })),
      ),
      note: "",
    },
    budgets: [],
    currentVersion: 0,
    budgetState: "DRAFT",
    shipments: [],
    measurements: null,
    warehouseVerified: null,
    billableUnit:
      order.shippingMeasurementUnit === "CBM" || order.unit === "CBM"
        ? "CBM"
        : "KG",
    deviceOnly: deviceCount > 0 && deviceCount === products.length,
    mixedDevices: deviceCount > 0 && deviceCount < products.length,
  };
  await tx.$executeRaw`INSERT IGNORE INTO procurement_operations (pidOrder,data) VALUES (${pidOrder},${JSON.stringify(doc)})`;
  const [saved] = await tx.$queryRaw<
    OperationsRecord[]
  >`SELECT * FROM procurement_operations WHERE pidOrder=${pidOrder}`;
  return decodeOperations(saved);
}
export async function buyerFundingNet(tx: Tx, pidOrder: string) {
  const [row] = await tx.$queryRaw<
    Array<{ net: string | null; count: bigint }>
  >`SELECT CAST(COALESCE(SUM(CASE WHEN kind='SENT' THEN amountRmb ELSE -amountRmb END),0) AS CHAR) net,COUNT(*) count FROM procurement_buyer_funding WHERE pidOrder=${pidOrder}`;
  return { net: units(row.net || "0", 2), count: Number(row.count) };
}
export async function assertBuyerChangeAllowed(tx: Tx, pidOrder: string) {
  const [row] = await tx.$queryRaw<
    OperationsRecord[]
  >`SELECT * FROM procurement_operations WHERE pidOrder=${pidOrder}`;
  const funding = await buyerFundingNet(tx, pidOrder);
  if (!canChangeBuyer(row ? decodeOperations(row).data : null, funding.count))
    throw new OperationsError(
      "This buyer remains responsible until warehouse verification. Resolve the budget, goods and funding before releasing or changing the buyer.",
    );
}
export async function verifiedShippingActuals(tx: Tx, pidOrder: string) {
  const [row] = await tx.$queryRaw<
    OperationsRecord[]
  >`SELECT * FROM procurement_operations WHERE pidOrder=${pidOrder} FOR UPDATE`;
  if (!row)
    throw new OperationsError(
      "Complete the buyer costing and warehouse checks before moving this order to shipping.",
    );
  const doc = decodeOperations(row).data;
  if (!doc.warehouseVerified)
    throw new OperationsError(
      "The warehouse must confirm all goods and measurements before moving this order to shipping.",
    );
  const funding = await buyerFundingNet(tx, pidOrder);
  assertWarehouseReady(doc, funding.net);
  const budget = budgetFor(doc)!;
  return {
    domesticRmb: budget.domesticRmb,
    billable: doc.measurements!.billable,
    unit: doc.billableUnit,
    warehouseVerified: doc.warehouseVerified,
  };
}
function cleanDraft(
  input: unknown,
  source: OperationsDoc["source"],
): CostDraft {
  if (!input || typeof input !== "object")
    throw new OperationsError("Enter the confirmed purchasing costs.", 400);
  const d = input as CostDraft;
  if (
    !Array.isArray(d.lines) ||
    !Array.isArray(d.domestic) ||
    d.lines.length !== source.length ||
    d.domestic.length > 200
  )
    throw new OperationsError(
      "Check each product and domestic transport charge.",
      400,
    );
  return {
    lines: source.map((p) => {
      const matches = d.lines.filter((l) => l.productId === p.id);
      if (matches.length !== 1)
        throw new OperationsError(
          "Confirm each original product exactly once.",
          400,
        );
      const l = matches[0];
      return {
        productId: text(l.productId, 191, true),
        unitPrice: String(l.unitPrice).trim(),
        currency: currency(l.currency),
      };
    }),
    domestic: d.domestic.map((c) => ({
      id: text(c.id, 80, true),
      supplier: text(c.supplier, 160, true),
      ...(c.productIds !== undefined
        ? {
            productIds: Array.isArray(c.productIds)
              ? c.productIds.map((id) => text(id, 191, true))
              : (() => {
                  throw new OperationsError(
                    "Select the products covered by this delivery charge.",
                    400,
                  );
                })(),
          }
        : {}),
      amount: String(c.amount).trim(),
      currency: currency(c.currency),
    })),
    note: text(d.note || "", 2000),
  };
}
async function activePermission(tx: Tx, actor: OperationsActor) {
  const [admin] = await tx.$queryRaw<
    Array<{ userStatus: string | null }>
  >`SELECT userStatus FROM admin WHERE pidUser=${actor.pidUser} FOR UPDATE`;
  if (!admin) throw new OperationsError("Sign in again.", 401);
  const permissions = await tx.$queryRaw<
    Array<{ serviceKey: string; canView: number; canEdit: number }>
  >`SELECT serviceKey,canView,canEdit FROM admin_permissions WHERE pidUser=${actor.pidUser} FOR UPDATE`;
  const superadmin = ["L1", "superadmin"].includes(admin.userStatus || "");
  const can = (key: string) =>
    permissions.some((p) => p.serviceKey === key && !!p.canView && !!p.canEdit);
  const buyer = can("procurement_buying"),
    warehouse = !buyer && can("procurement_warehouse"),
    restricted = buyer || warehouse;
  return {
    reviewer: superadmin || (!restricted && can("procurement")),
    buyer: !superadmin && buyer,
    warehouse: superadmin || warehouse,
    canFund: superadmin || (!restricted && can("procurement_funding")),
  };
}
export function operationsStore(db: Pick<PrismaClient, "$transaction">) {
  return {
    async act(
      pidOrder: string,
      actor: OperationsActor,
      input: Record<string, unknown>,
    ) {
      return db.$transaction(
        async (tx) => {
          const roles = await activePermission(tx, actor);
          const [order] = await tx.$queryRaw<
            Array<{ status: string | null }>
          >`SELECT status FROM orders WHERE pidOrder=${pidOrder} FOR UPDATE`;
          const [purchase] = await tx.$queryRaw<
            Array<{ buyerId: string | null; state: string }>
          >`SELECT buyerId,state FROM procurement_purchasing WHERE pidOrder=${pidOrder} FOR UPDATE`;
          if (!order || !purchase || purchase.state === "LEGACY_REVIEW")
            throw new OperationsError("Approved order not found.", 404);
          const record = await ensureOperations(tx, pidOrder);
          await tx.$queryRaw`SELECT pidOrder FROM procurement_operations WHERE pidOrder=${pidOrder} FOR UPDATE`;
          // The order lock serialises both reads and writes of this document.
          if (
            !Number.isSafeInteger(input.revision) ||
            input.revision !== record.revision
          )
            throw new OperationsError(
              "This order changed. Refresh before saving.",
            );
          const action = text(input.action, 40, true),
            doc = structuredClone(record.data),
            before = {
              budgetState: doc.budgetState,
              fundingState: record.fundingState,
              warehouseState: record.warehouseState,
              currentVersion: doc.currentVersion,
            };
          if (doc.warehouseVerified)
            throw new OperationsError(
              "Warehouse verification is complete. These operational records are locked.",
            );
          const owner =
            roles.buyer &&
            purchase.buyerId === actor.pidUser &&
            purchase.state === "ACTIVE";
          const buyerAction = [
            "save_costs",
            "submit_costs",
            "add_shipment",
            "update_shipment",
          ];
          const reviewAction = ["approve_costs", "request_changes"];
          const warehouseAction = [
            "receive_items",
            "resolve_issue",
            "measure",
            "verify_warehouse",
          ];
          const financeAction = ["record_funding", "record_return"];
          if (
            buyerAction.includes(action)
              ? !owner
              : reviewAction.includes(action)
                ? !roles.reviewer
                : warehouseAction.includes(action)
                  ? !roles.warehouse
                  : financeAction.includes(action)
                    ? !roles.canFund
                    : true
          )
            throw new OperationsError(
              "This action is not assigned to your role.",
              403,
            );
          if (
            purchase.state !== "ACTIVE" ||
            !purchase.buyerId ||
            !["approved", "on-hold"].includes(order.status || "")
          )
            throw new OperationsError(
              "This order must have an active buyer assignment.",
            );
          const funding = await buyerFundingNet(tx, pidOrder);
          let changes: unknown;
          if (action === "save_costs" || action === "submit_costs") {
            if (
              doc.budgetState === "SUBMITTED" ||
              doc.budgetState === "APPROVED"
            )
              throw new OperationsError(
                "Ask the reviewer to return the costs for amendment before changing them.",
              );
            const draft = cleanDraft(input.draft, doc.source);
            const [settings] = await tx.$queryRaw<
              Array<{ rate: string | null }>
            >`SELECT CAST(exYuanToDollar AS CHAR) rate FROM exchange_rate WHERE id=1`;
            if (!settings?.rate)
              throw new OperationsError(
                "Set the system RMB/USD rate before confirming costs.",
                503,
              );
            const totals =
              action === "submit_costs"
                ? calculateBudget(doc.source, draft, settings.rate)
                : null;
            if (action === "save_costs") {
              for (const l of draft.lines)
                if (l.unitPrice) units(l.unitPrice, 4);
              for (const c of draft.domestic) if (c.amount) units(c.amount, 4);
            }
            doc.draft = draft;
            if (action === "submit_costs") {
              if (input.confirmed !== true)
                throw new OperationsError(
                  "Confirm that these prices and transport charges have been checked with the suppliers.",
                  400,
                );
              const version = (doc.budgets.at(-1)?.version || 0) + 1;
              doc.budgets.push({
                version,
                draft: structuredClone(draft),
                cnyPerUsd: settings.rate,
                ...totals!,
                submittedBy: actor.pidUser,
                submittedAt: new Date().toISOString(),
              });
              doc.currentVersion = version;
              doc.budgetState = "SUBMITTED";
              doc.changeRequest = null;
            }
            changes = {
              draft,
              totals,
              rate: settings.rate,
              version: doc.currentVersion,
            };
          } else if (action === "approve_costs") {
            const b = budgetFor(doc);
            if (!b || doc.budgetState !== "SUBMITTED")
              throw new OperationsError(
                "There is no submitted costing to approve.",
              );
            b.approvedBy = actor.pidUser;
            b.approvedAt = new Date().toISOString();
            b.reviewNote = text(input.note || "", 2000, true);
            doc.budgetState = "APPROVED";
            changes = {
              version: b.version,
              rate: b.cnyPerUsd,
              totalRmb: b.totalRmb,
              note: b.reviewNote,
            };
          } else if (action === "request_changes") {
            if (!["SUBMITTED", "APPROVED"].includes(doc.budgetState))
              throw new OperationsError(
                "There is no submitted or approved costing to return.",
              );
            const note = text(input.note, 2000, true);
            doc.budgetState = "CHANGES_REQUESTED";
            doc.changeRequest = {
              by: actor.pidUser,
              at: new Date().toISOString(),
              note,
            };
            changes = { version: doc.currentVersion, note };
          } else if (
            action === "record_funding" ||
            action === "record_return"
          ) {
            const b = budgetFor(doc);
            if (!b || doc.budgetState !== "APPROVED")
              throw new OperationsError(
                "The reviewer must approve the current costing first.",
              );
            const amount = units(input.amountRmb, 2, false),
              total = units(b.totalRmb, 2),
              reference = text(input.reference, 160, true);
            if (action === "record_funding" && amount > total - funding.net)
              throw new OperationsError(
                "The payment exceeds the approved amount still needed.",
              );
            if (
              action === "record_return" &&
              (funding.net <= total || amount > funding.net - total)
            )
              throw new OperationsError(
                "Only record the buyer returning the surplus above the approved budget.",
              );
            const key = createHash("sha256")
              .update(reference.normalize("NFKC").toLowerCase())
              .digest("hex");
            const [duplicate] = await tx.$queryRaw<
              Array<{ id: string }>
            >`SELECT id FROM procurement_buyer_funding WHERE pidOrder=${pidOrder} AND referenceKey=${key}`;
            if (duplicate)
              throw new OperationsError(
                "This funding reference is already recorded for this order.",
              );
            const kind = action === "record_funding" ? "SENT" : "RETURNED",
              id = randomUUID();
            await tx.$executeRaw`INSERT INTO procurement_buyer_funding (id,pidOrder,buyerId,budgetVersion,kind,amountRmb,reference,referenceKey,recordedBy) VALUES (${id},${pidOrder},${purchase.buyerId},${b.version},${kind},${money(amount)},${reference},${key},${actor.pidUser})`;
            changes = {
              id,
              kind,
              buyerId: purchase.buyerId,
              amountRmb: money(amount),
              reference,
              version: b.version,
            };
          } else if (
            action === "add_shipment" ||
            action === "update_shipment"
          ) {
            if (!funding.count)
              throw new OperationsError(
                "Record the buyer funding before recording supplier dispatches.",
              );
            const raw = input.shipment as SupplierShipment;
            if (
              !raw ||
              !Array.isArray(raw.items) ||
              !raw.items.length ||
              raw.items.length > doc.source.length
            )
              throw new OperationsError(
                "Choose the products and quantities in this supplier shipment.",
                400,
              );
            const existing =
              action === "update_shipment"
                ? doc.shipments.find((s) => s.id === raw.id)
                : null;
            if (action === "update_shipment" && !existing)
              throw new OperationsError("Shipment not found.", 404);
            if (existing && Object.keys(existing.receipts).length)
              throw new OperationsError(
                "A received shipment is locked. Add a replacement shipment instead.",
              );
            let tracking: string;
            try {
              tracking = checkedTracking(raw.tracking);
            } catch (error) {
              throw new OperationsError((error as Error).message, 400);
            }
            const reason = text(raw.noTrackingReason || "", 500);
            const shipment: SupplierShipment = {
              id: existing?.id || randomUUID(),
              supplier: text(
                raw.supplier || existing?.supplier || "Supplier parcel",
                160,
                true,
              ),
              courier: text(raw.courier || "", 100, !!tracking),
              tracking,
              noTrackingReason: reason,
              dispatchedAt: text(
                raw.dispatchedAt || existing?.dispatchedAt || "",
                10,
              ),
              items: raw.items.map((i) => ({
                productId: text(i.productId, 191, true),
                quantity: String(i.quantity),
              })),
              receipts: {},
            };
            if (!tracking && !reason)
              throw new OperationsError(
                "Enter tracking details or explain why tracking is unavailable.",
                400,
              );
            if (
              shipment.dispatchedAt &&
              (!/^\d{4}-\d{2}-\d{2}$/.test(shipment.dispatchedAt) ||
                !Number.isFinite(Date.parse(shipment.dispatchedAt)))
            )
              throw new OperationsError("Enter a valid dispatch date.", 400);
            if (
              tracking &&
              doc.shipments.some(
                (s) =>
                  s.id !== shipment.id &&
                  trackingKey(s.tracking) === trackingKey(tracking),
              )
            )
              throw new OperationsError(
                "That courier tracking number is already recorded. Add the products to its existing dispatch.",
              );
            const ids = new Set<string>();
            for (const item of shipment.items) {
              if (
                !doc.source.some((p) => p.id === item.productId) ||
                ids.has(item.productId)
              )
                throw new OperationsError(
                  "Choose each ordered product once per shipment.",
                  400,
                );
              ids.add(item.productId);
              units(item.quantity, 6, false);
            }
            if (existing)
              doc.shipments[
                doc.shipments.findIndex((s) => s.id === existing.id)
              ] = shipment;
            else doc.shipments.push(shipment);
            for (const t of receiptTotals(doc))
              if (t.expected > t.ordered + t.rejected)
                throw new OperationsError(
                  "The dispatched quantity exceeds the order. Record a warehouse rejection before adding replacement quantities.",
                );
            changes = { shipment };
          } else if (action === "receive_items") {
            const shipment = doc.shipments.find(
              (s) => s.id === input.shipmentId,
            );
            if (!shipment)
              throw new OperationsError(
                "Choose a recorded supplier shipment.",
                404,
              );
            const items = input.receipts as Array<{
              productId: string;
              received: string;
              accepted: string;
              matches: boolean;
              issue: string;
            }>;
            if (!Array.isArray(items) || items.length !== shipment.items.length)
              throw new OperationsError(
                "Check every product in this shipment.",
                400,
              );
            const seen = new Set<string>();
            for (const item of items) {
              const expected = shipment.items.find(
                (i) => i.productId === item.productId,
              );
              if (!expected || seen.has(item.productId))
                throw new OperationsError(
                  "Each dispatched product needs one receipt check.",
                  400,
                );
              seen.add(item.productId);
              if (typeof item.matches !== "boolean")
                throw new OperationsError(
                  "Confirm whether the accepted items match the order.",
                  400,
                );
              const received = units(item.received, 6),
                accepted = units(item.accepted, 6),
                expectedUnits = units(expected.quantity, 6),
                issue = text(item.issue || "", 2000);
              if (
                accepted > received ||
                accepted > expectedUnits ||
                (!item.matches && accepted > BigInt("0"))
              )
                throw new OperationsError(
                  "Accepted quantities must be received, ordered and confirmed to match.",
                  400,
                );
              if (
                (received !== expectedUnits ||
                  accepted !== expectedUnits ||
                  item.matches !== true) &&
                !issue
              )
                throw new OperationsError(
                  "Explain missing, damaged, incorrect or unverified items.",
                  400,
                );
              shipment.receipts[item.productId] = {
                received: String(item.received),
                accepted: String(item.accepted),
                issue,
                resolved: !issue,
                resolution: "",
                checkedBy: actor.pidUser,
                checkedAt: new Date().toISOString(),
              };
            }
            for (const t of receiptTotals(doc))
              if (t.accepted > t.ordered)
                throw new OperationsError(
                  "Accepted quantities across shipments exceed the order.",
                );
            changes = { shipmentId: shipment.id, receipts: shipment.receipts };
          } else if (action === "resolve_issue") {
            const shipment = doc.shipments.find(
                (s) => s.id === input.shipmentId,
              ),
              receipt = shipment?.receipts[String(input.productId)];
            if (!receipt?.issue)
              throw new OperationsError(
                "There is no recorded issue for this item.",
              );
            receipt.resolution = text(input.note, 2000, true);
            receipt.resolved = true;
            changes = {
              shipmentId: shipment!.id,
              productId: input.productId,
              resolution: receipt.resolution,
            };
          } else if (action === "measure") {
            const raw = input.measurements as Measurements;
            if (!raw)
              throw new OperationsError("Enter packed measurements.", 400);
            const weight = String(raw.weightKg || "0"),
              cbm = String(raw.cbm || "0");
            units(weight, 6, doc.billableUnit !== "KG");
            units(cbm, 6, doc.billableUnit !== "CBM");
            const full = doc.billableUnit === "CBM" ? cbm : weight,
              billable = doc.deviceOnly
                ? "0"
                : doc.mixedDevices
                  ? String(raw.billable)
                  : full;
            if (
              units(billable, 6) > units(full, 6) ||
              (!doc.deviceOnly && units(billable, 6) === BigInt("0"))
            )
              throw new OperationsError(
                "Check the billable measurement for the goods.",
              );
            doc.measurements = {
              weightKg: weight,
              cbm,
              billable,
              note: text(raw.note || "", 2000),
              recordedBy: actor.pidUser,
              recordedAt: new Date().toISOString(),
              extraCharges: cleanExtraCharges(raw.extraCharges),
            };
            changes = { measurements: doc.measurements };
          } else if (action === "verify_warehouse") {
            if (input.confirmed !== true)
              throw new OperationsError(
                "Confirm that every item has arrived and matches the customer’s ordered specifications.",
                400,
              );
            if (order.status !== "approved" || purchase.state !== "ACTIVE")
              throw new OperationsError(
                "Only an active approved order can be completed by the warehouse.",
              );
            assertWarehouseReady(doc, funding.net);
            // Customer checks and the final warehouse check commit with the stage change.
            const [workspace] = await tx.$queryRaw<
              WarehouseRow[]
            >`SELECT * FROM warehouse_workspaces WHERE originKind='PROCUREMENT' AND originId=${pidOrder} FOR UPDATE`;
            if (!workspace)
              throw new OperationsError(
                "Open the warehouse record and complete the customer receipt reviews first.",
              );
            const warehouse = (
              typeof workspace.data === "string"
                ? JSON.parse(workspace.data)
                : workspace.data
            ) as WarehouseDocument;
            if (
              !warehouse.receipts.length ||
              warehouse.receipts.some((r) => !receiptApproved(r)) ||
              warehouse.requests.some((r) => !r.resolvedAt)
            )
              throw new OperationsError(
                "Complete every customer receipt review and resolve all warehouse requests before final confirmation.",
              );
            const at = new Date().toISOString();
            const extras = cleanExtraCharges(doc.measurements?.extraCharges);
            const extraRmb = extraChargesTotal(extras);
            const separatePlans = warehouse.dispatches.some(
              (d) => d.state !== "CANCELLED",
            );
            if (separatePlans && extras.length)
              throw new OperationsError(
                "This order has separate shipping plans. Add each extra charge to its relevant plan so it is quoted once; remove it from the single-route measurements before confirming.",
              );
            doc.shippingFinalization = {
              mode: separatePlans ? "WAREHOUSE" : "STANDARD",
              at,
              extraRmb,
            };
            warehouse.completedReceiptCheck = {
              by: actor.pidUser,
              at,
              note: "All ordered goods inspected and customer reviews completed.",
              receiptVersions: Object.fromEntries(
                warehouse.receipts.map((r) => [r.id, r.revision]),
              ),
            };
            const warehouseRevision = Number(workspace.revision) + 1;
            await tx.$executeRaw`UPDATE warehouse_workspaces SET data=${JSON.stringify(warehouse)},revision=${warehouseRevision},updatedAt=NOW(3) WHERE id=${workspace.id}`;
            await warehouseEvent(
              tx,
              workspace,
              { id: actor.pidUser, kind: "WAREHOUSE" },
              warehouseRevision,
              separatePlans
                ? "procurement_shipping_plans_ready"
                : "procurement_shipping_ready",
              separatePlans
                ? "All goods verified. The warehouse is finalising the separate shipping plans; no further routine reviewer approval is needed."
                : "All goods verified. Your order is now in Pay for Shipping. View the confirmed delivery charges and any additional shipping balance in your order. This balance does not hold up shipment movement.",
              {
                billable: doc.measurements!.billable,
                unit: doc.billableUnit,
                extraCharges: extras,
              },
              true,
              true,
              false,
            );
            if (!separatePlans) {
              const budget = budgetFor(doc)!;
              await tx.$executeRaw`UPDATE orders SET status='pay-for-shipping',orderWeight=${doc.measurements!.billable},shippingCost1=${budget.domesticRmb},additionalCost=${extraRmb},additionalCostDescription=${extras.map((c) => c.reason).join("; ")},updatedAt=NOW(3) WHERE pidOrder=${pidOrder} AND status='approved'`;
            }
            doc.warehouseVerified = {
              by: actor.pidUser,
              at: new Date().toISOString(),
              note: text(input.note || "", 2000),
            };
            await tx.$executeRaw`UPDATE procurement_purchasing SET state='HANDOVER',handedOverAt=NOW(3) WHERE pidOrder=${pidOrder}`;
            changes = {
              warehouseVerified: doc.warehouseVerified,
              measurements: doc.measurements,
            };
          }
          await syncProcurementReceipts(
            tx,
            {
              id: actor.pidUser,
              kind: actor.warehouse ? "WAREHOUSE" : "REVIEWER",
            },
            pidOrder,
            doc,
          );
          const net = (await buyerFundingNet(tx, pidOrder)).net,
            state = fundingState(doc, net),
            warehouseState = doc.warehouseVerified
              ? "VERIFIED"
              : doc.shipments.some((s) =>
                    Object.values(s.receipts).some(
                      (r) => r.issue && !r.resolved,
                    ),
                  )
                ? "ISSUES"
                : doc.shipments.length
                  ? "RECEIVING"
                  : "AWAITING_GOODS";
          const revision = record.revision + 1;
          await tx.$executeRaw`UPDATE procurement_operations SET data=${JSON.stringify(doc)},revision=${revision},budgetState=${doc.budgetState},fundingState=${state},warehouseState=${warehouseState},updatedAt=NOW(3) WHERE pidOrder=${pidOrder} AND revision=${record.revision}`;
          await tx.$executeRaw`UPDATE procurement_purchasing SET revision=revision+1 WHERE pidOrder=${pidOrder}`;
          await tx.$executeRaw`INSERT INTO procurement_operation_events (id,pidOrder,revision,actorId,action,payload) VALUES (${randomUUID()},${pidOrder},${revision},${actor.pidUser},${action},${JSON.stringify({ before, after: { budgetState: doc.budgetState, fundingState: state, warehouseState, currentVersion: doc.currentVersion }, changes })})`;
          const notifications: Record<
            string,
            { kind: string; targets: string[] }
          > = {
            submit_costs: {
              kind: "COSTS_SUBMITTED",
              targets: ["procurement", "super"],
            },
            approve_costs: {
              kind: "COSTS_APPROVED",
              targets: ["procurement_funding", "super"],
            },
            request_changes: { kind: "COSTS_RETURNED", targets: ["buyer"] },
            record_funding: {
              kind: "FUNDING_RECORDED",
              targets: ["buyer", "procurement"],
            },
            record_return: {
              kind: "FUNDING_RECORDED",
              targets: ["buyer", "procurement"],
            },
            add_shipment: {
              kind: "SUPPLIER_DISPATCHED",
              targets: ["procurement_warehouse"],
            },
            verify_warehouse: {
              kind: "WAREHOUSE_VERIFIED",
              targets: ["buyer", "procurement", "super"],
            },
          };
          if (action === "receive_items" && warehouseState === "ISSUES")
            notifications[action] = {
              kind: "WAREHOUSE_ISSUE",
              targets: ["buyer", "procurement", "super"],
            };
          const notice = notifications[action];
          if (notice)
            await queueOperationsNotice(
              tx,
              pidOrder,
              notice.kind,
              String(revision),
              notice.targets,
              purchase.buyerId,
            );
          return {
            revision,
            budgetState: doc.budgetState,
            fundingState: state,
            warehouseState,
            orderReleased: !!doc.warehouseVerified,
            shippingMode: doc.shippingFinalization?.mode || null,
          };
        },
        { timeout: 20000 },
      );
    },
  };
}
