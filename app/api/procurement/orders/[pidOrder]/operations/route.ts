import {
  receiptApproved,
  type WarehouseDocument,
} from "@/lib/warehouse/policy";
import { dispatchWarehouseEmails } from "@/lib/warehouse/notifications";
import { after } from "next/server";
import { dispatchOperationsEmails } from "@/lib/procurement/operations-email";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withAdminActivity, describeActivity } from "@/lib/activity/route";
import { requireOperationsAccess } from "@/lib/procurement/operations-access";
import {
  ensureOperations,
  operationsStore,
  buyerFundingNet,
  decodeOperations,
} from "@/lib/procurement/operations-store";
import {
  OperationsError,
  budgetFor,
  receiptTotals,
  units,
  money,
  fundingState,
  type OperationsDoc,
} from "@/lib/procurement/operations-policy";
import { buyerText } from "@/lib/procurement/buyer-policy";
import { validPublicFormOrigin } from "@/lib/security/publicFormOrigin";
type Context = { params: Promise<{ pidOrder: string }> };
export async function GET(_request: NextRequest, ctx: Context) {
  const access = await requireOperationsAccess();
  if (!access.ok) return access.response;
  const { pidOrder } = await ctx.params;
  try {
    const record = await prisma.$transaction(async (tx) => {
      const [p] = await tx.$queryRaw<
        Array<{
          buyerId: string | null;
          state: string;
          orderNumber: number;
          claimedAt: Date | null;
          status: string;
        }>
      >`SELECT p.buyerId,p.state,p.orderNumber,p.claimedAt,o.status FROM procurement_purchasing p JOIN orders o ON o.pidOrder=p.pidOrder WHERE p.pidOrder=${pidOrder} FOR UPDATE`;
      if (
        !p ||
        p.state === "LEGACY_REVIEW" ||
        (!access.actor.reviewer &&
          !access.actor.warehouse &&
          access.role !== "funding" &&
          !(p.buyerId === access.actor.pidUser && p.state === "ACTIVE"))
      )
        throw new OperationsError(
          "Purchasing operations are not available for this order.",
          404,
        );
      if (!access.actor.reviewer && !p.buyerId)
        throw new OperationsError(
          "This order has not been claimed for purchasing.",
          404,
        );
      const record = await ensureOperations(tx, pidOrder),
        funding = await buyerFundingNet(tx, pidOrder);
      const [rate] = await tx.$queryRaw<
        Array<{ rate: string | null }>
      >`SELECT CAST(exYuanToDollar AS CHAR) rate FROM exchange_rate WHERE id=1`;
      const [workspace] = await tx.$queryRaw<
        { id: string; data: string }[]
      >`SELECT id,data FROM warehouse_workspaces WHERE originKind='PROCUREMENT' AND originId=${pidOrder}`;
      const warehouse = workspace
        ? ((typeof workspace.data === "string"
            ? JSON.parse(workspace.data)
            : workspace.data) as WarehouseDocument)
        : null;
      return {
        p,
        record,
        net: funding.net,
        rate: rate?.rate || null,
        receiptReview: {
          workspaceId: workspace?.id || null,
          complete:
            !!warehouse?.receipts.length &&
            warehouse.receipts.every((r) => receiptApproved(r)) &&
            !warehouse.requests.some((r) => !r.resolvedAt),
          separatePlans: !!warehouse?.dispatches.some(
            (d) => d.state !== "CANCELLED",
          ),
        },
      };
    });
    const doc = record.record.data,
      budget = budgetFor(doc);
    const finance =
      access.actor.canFund || access.actor.reviewer || access.actor.buyer;
    const payments = finance
      ? await prisma.$queryRaw<
          Array<{
            id: string;
            buyerId: string;
            budgetVersion: number;
            kind: string;
            amountRmb: string;
            reference: string;
            recordedBy: string;
            createdAt: Date;
          }>
        >`SELECT id,buyerId,budgetVersion,kind,CAST(amountRmb AS CHAR) amountRmb,reference,recordedBy,createdAt FROM procurement_buyer_funding WHERE pidOrder=${pidOrder} ORDER BY createdAt,id`
      : [];
    const events = await prisma.$queryRaw<
      Array<{
        id: string;
        revision: number;
        action: string;
        createdAt: Date;
        actorName: string | null;
      }>
    >`SELECT e.id,e.revision,e.action,e.createdAt,NULLIF(TRIM(CONCAT(COALESCE(a.userFirstname,''),' ',COALESCE(a.userLastname,''))),'') actorName FROM procurement_operation_events e LEFT JOIN admin a ON a.pidUser=e.actorId WHERE e.pidOrder=${pidOrder} ORDER BY e.revision DESC LIMIT 100`;
    const notifications = access.actor.reviewer
      ? await prisma.$queryRaw<
          Array<{ kind: string; status: string; total: bigint }>
        >`SELECT kind,status,COUNT(*) total FROM procurement_operations_emails WHERE pidOrder=${pidOrder} GROUP BY kind,status`
      : [];
    const safe = structuredClone(doc);
    if (!access.actor.reviewer) {
      safe.source = safe.source.map((p) => ({
        ...p,
        name: buyerText(p.name),
        info: buyerText(p.info),
        link: safeProductLink(p.link),
      }));
      safe.draft.note = buyerText(safe.draft.note);
      if (safe.changeRequest)
        safe.changeRequest.note = buyerText(safe.changeRequest.note);
      safe.budgets = safe.budgets.map((b) => ({
        ...b,
        reviewNote: buyerText(b.reviewNote),
        draft: { ...b.draft, note: buyerText(b.draft.note) },
      }));
      safe.shipments = safe.shipments.map((s) => ({
        ...s,
        noTrackingReason: buyerText(s.noTrackingReason),
        receipts: Object.fromEntries(
          Object.entries(s.receipts).map(([id, r]) => [
            id,
            {
              ...r,
              issue: buyerText(r.issue),
              resolution: buyerText(r.resolution),
            },
          ]),
        ),
      }));
    }
    if (access.role === "warehouse") {
      safe.budgets = [];
      safe.draft = { lines: [], domestic: [], note: "" };
    }
    const age = record.p.claimedAt
      ? (Date.now() - new Date(record.p.claimedAt).getTime()) / 3600000
      : 0;
    return NextResponse.json(
      {
        revision: record.record.revision,
        orderNumber: record.p.orderNumber,
        purchasingState: record.p.state,
        roles: access.actor,
        role: access.role,
        doc: safe,
        budget: finance ? budgetFor(safe) : null,
        funding: {
          state: fundingState(doc, record.net),
          netRmb: finance ? money(record.net) : null,
          dueRmb:
            finance && budget
              ? money(units(budget.totalRmb, 2) - record.net)
              : null,
          payments,
        },
        currentCnyPerUsd: finance ? record.rate : null,
        receiptReview: record.receiptReview,
        receipts: receiptTotals(doc).map((r) =>
          Object.fromEntries(
            Object.entries(r).map(([k, v]) => [
              k,
              typeof v === "bigint" ? Number(v) / 1e6 : v,
            ]),
          ),
        ),
        events,
        notifications: notifications.map((n) => ({
          ...n,
          total: Number(n.total),
        })),
        claimedAt: record.p.claimedAt,
        fundingAgeHours: age,
        urgency: age >= 48 ? "overdue" : age >= 24 ? "due" : "normal",
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    if (e instanceof OperationsError)
      return NextResponse.json({ message: e.message }, { status: e.status });
    console.error("Procurement operations unavailable");
    return NextResponse.json(
      { message: "Unable to load order operations. Retry shortly." },
      { status: 503 },
    );
  }
}
function safeProductLink(value: string | null) {
  try {
    const u = new URL(value || "");
    return ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !/whatsapp|wa\.me/i.test(u.hostname)
      ? u.toString()
      : null;
  } catch {
    return null;
  }
}
async function activityPOST(request: NextRequest, ctx: Context) {
  const access = await requireOperationsAccess("edit");
  if (!access.ok) return access.response;
  if (
    !request.headers.get("origin") ||
    !validPublicFormOrigin(request) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return NextResponse.json(
      { message: "Refresh your dashboard and retry." },
      { status: 403 },
    );
  const { pidOrder } = await ctx.params;
  try {
    const raw = await request.text();
    if (raw.length > 250000)
      return NextResponse.json(
        { message: "This order update is too large." },
        { status: 413 },
      );
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return NextResponse.json(
        { message: "Invalid operational update." },
        { status: 400 },
      );
    const result = await operationsStore(prisma).act(
      pidOrder,
      access.actor,
      body,
    );
    describeActivity({ pidOrder, action: body.action, ...result });
    after(async () => {
      await Promise.allSettled([
        dispatchOperationsEmails(pidOrder),
        dispatchWarehouseEmails(prisma),
      ]);
    });
    return NextResponse.json({
      message: result.orderReleased
        ? result.shippingMode === "STANDARD"
          ? "All goods verified. Order moved to Pay for Shipping and the buyer’s slot has been released."
          : "All goods verified. Continue the separate shipping plans in Warehouse. The buyer’s slot has been released."
        : "Order operations updated.",
      ...result,
    });
  } catch (e) {
    if (e instanceof OperationsError)
      return NextResponse.json({ message: e.message }, { status: e.status });
    if (e instanceof SyntaxError)
      return NextResponse.json(
        { message: "Invalid order update." },
        { status: 400 },
      );
    console.error("Procurement operations update failed");
    return NextResponse.json(
      { message: "Unable to save this update. Refresh and retry." },
      { status: 500 },
    );
  }
}
export const POST = withAdminActivity(
  "/api/procurement/orders/[pidOrder]/operations",
  activityPOST,
);
