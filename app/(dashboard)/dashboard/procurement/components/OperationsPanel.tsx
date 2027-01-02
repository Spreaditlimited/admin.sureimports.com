"use client";
import { procurementConfirmation } from "@/lib/procurement/confirmation";
import { useWarehouseConfirmation } from "@/components/warehouse/useWarehouseConfirmation";
import TrackingNumberInput from "@/components/warehouse/TrackingNumberInput";
import TrackingScanner from "@/components/warehouse/TrackingScanner";
import { trackingKey } from "@/lib/warehouse/parcels";
import { useAuth } from "@/lib/AuthContext";
import { hasServiceAccess } from "@/lib/accessControl";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Calculator,
  Wallet,
  Truck,
  PackageCheck,
  Plus,
  Trash2,
  History,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import {
  calculateBudget,
  compareCustomerCosts,
  initialDomesticCharges,
  type OperationsDoc,
  type CostDraft,
  type Budget,
  type SupplierShipment,
} from "@/lib/procurement/operations-policy";
const primary =
    "si-button si-button-default si-button-primary inline-flex items-center justify-center gap-2 px-4 py-2",
  button =
    "si-button si-button-default si-button-outline border border-border inline-flex items-center justify-center gap-2 px-4 py-2";
const input =
  "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm";
type Data = {
  revision: number;
  orderNumber: number;
  purchasingState: string;
  roles: {
    reviewer: boolean;
    buyer: boolean;
    warehouse: boolean;
    canFund: boolean;
  };
  role: string;
  doc: OperationsDoc;
  budget: Budget | null;
  funding: {
    state: string;
    netRmb: string | null;
    dueRmb: string | null;
    payments: {
      id: string;
      kind: string;
      amountRmb: string;
      reference: string;
      createdAt: string;
      budgetVersion: number;
    }[];
  };
  currentCnyPerUsd: string | null;
  receiptReview: {
    workspaceId: string | null;
    complete: boolean;
    separatePlans: boolean;
  };
  receipts: {
    productId: string;
    ordered: number;
    expected: number;
    received: number;
    accepted: number;
    rejected: number;
  }[];
  events: {
    id: string;
    revision: number;
    action: string;
    actorName: string | null;
    createdAt: string;
  }[];
  notifications: { kind: string; status: string; total: number }[];
  claimedAt: string | null;
  fundingAgeHours: number;
  urgency: string;
};
function rmb(value: string | number | null | undefined) {
  return value == null
    ? "—"
    : `¥${Number(value).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function human(value: string) {
  return value.toLowerCase().replaceAll("_", " ");
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="block text-xs font-medium text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}
export default function OperationsPanel({
  pidOrder,
  onChange,
}: {
  pidOrder: string;
  onChange?: () => void;
}) {
  const { confirm, confirmationDialog } = useWarehouseConfirmation();
  const submitting = useRef(false);
  const { user: warehouseAuthUser } = useAuth();
  const canOpenWarehouse = hasServiceAccess(
    "warehouse",
    warehouseAuthUser?.userStatus,
    warehouseAuthUser?.serviceKeys || [],
  );
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(
      null,
    ),
    [tab, setTab] = useState(""),
    [busy, setBusy] = useState(false),
    [draft, setDraft] = useState<CostDraft | null>(null),
    [editShipment, setEditShipment] = useState<SupplierShipment | null>(null);
  const [shipmentFormVersion, setShipmentFormVersion] = useState(0);
  const [parcelProducts, setParcelProducts] = useState<string[]>([]);
  const [measurementsDirty, setMeasurementsDirty] = useState(false);
  const [extraCharges, setExtraCharges] = useState<
    NonNullable<NonNullable<OperationsDoc["measurements"]>["extraCharges"]>
  >([]);
  const [arrivalTracking, setArrivalTracking] = useState("");
  const dirty = useRef(false),
    editRevision = useRef<number | null>(null),
    lastRevision = useRef<number | null>(null);
  const endpoint = `/api/procurement/orders/${encodeURIComponent(pidOrder)}/operations`;
  const load = useCallback(async () => {
    try {
      const r = await fetch(endpoint, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw Error(d.message || "Unable to load operations.");
      setData(d);
      if (!dirty.current) {
        const next = structuredClone(d.doc.draft) as CostDraft;
        if (
          ["DRAFT", "CHANGES_REQUESTED"].includes(d.doc.budgetState) &&
          next.domestic.length === 1 &&
          next.domestic[0].supplier === "Whole order" &&
          !next.domestic[0].amount &&
          !next.domestic[0].productIds
        )
          next.domestic = initialDomesticCharges(d.doc.source);
        setDraft(next);
        setExtraCharges(d.doc.measurements?.extraCharges || []);
      }
      setTab(
        (current) =>
          current ||
          (d.role === "warehouse"
            ? "warehouse"
            : d.role === "funding"
              ? "funding"
              : "costs"),
      );
      setError("");
      if (lastRevision.current !== null && lastRevision.current !== d.revision)
        window.dispatchEvent(
          new CustomEvent("procurement-operations-updated", {
            detail: pidOrder,
          }),
        );
      lastRevision.current = d.revision;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load operations.");
    }
  }, [endpoint, pidOrder]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [load]);
  function editing() {
    dirty.current = true;
    if (editRevision.current === null && data)
      editRevision.current = data.revision;
  }
  async function act(action: string, body: Record<string, unknown> = {}) {
    if (!data || submitting.current) return;
    submitting.current = true;
    try {
      const details = [{ label: "Order", value: `#${data.orderNumber}` }];
      const costDraft = body.draft as CostDraft | undefined;
      if (costDraft && data.currentCnyPerUsd) {
        try {
          const budget = calculateBudget(
            data.doc.source,
            costDraft,
            data.currentCnyPerUsd,
          );
          details.push({
            label: "Buyer funding total",
            value: `RMB ${budget.totalRmb}`,
          });
        } catch {
          /* The server validates incomplete costing. */
        }
      } else if (action === "approve_costs" && data.budget)
        details.push({
          label: "Buyer funding total",
          value: `RMB ${data.budget.totalRmb}`,
        });
      if (typeof body.amountRmb === "string")
        details.push({ label: "Amount", value: `RMB ${body.amountRmb}` });
      if (typeof body.reference === "string")
        details.push({ label: "Transfer reference", value: body.reference });
      if (typeof body.note === "string" && body.note.trim())
        details.push({ label: "Your note", value: body.note });
      const parcel = body.shipment as SupplierShipment | undefined;
      if (parcel) {
        details.push({
          label: "Courier / tracking",
          value: `${parcel.courier} · ${parcel.tracking}`,
        });
        details.push({
          label: "Products",
          value: parcel.items
            .map(
              (item) =>
                `${data.doc.source.find((p) => p.id === item.productId)?.name || "Product"} × ${item.quantity}`,
            )
            .join("\n"),
        });
      }
      if (action === "measure") {
        const measurement = body.measurements as {
          weightKg?: string;
          cbm?: string;
          billable?: string;
          extraCharges?: Array<{ reason: string; amountRmb: string }>;
        };
        details.push({
          label: "Measurements",
          value: `Packed weight: ${measurement.weightKg || "—"} kg · volume: ${measurement.cbm || "—"} CBM · billable: ${measurement.billable || "—"} ${data.doc.billableUnit}`,
        });
        const extras = measurement.extraCharges as
          Array<{ reason: string; amountRmb: string }> | undefined;
        if (extras?.length)
          details.push({
            label: "Extra charges",
            value: extras
              .map((charge) => `${charge.reason}: RMB ${charge.amountRmb}`)
              .join("\n"),
          });
      }
      if (action === "receive_items") {
        const receipts = body.receipts as
          | Array<{ productId: string; received: string; accepted: string }>
          | undefined;
        if (receipts?.length)
          details.push({
            label: "Inspection quantities",
            value: receipts
              .map(
                (receipt) =>
                  `${data.doc.source.find((p) => p.id === receipt.productId)?.name || "Product"}: received ${receipt.received}, passed inspection ${receipt.accepted}`,
              )
              .join("\n"),
          });
      }
      const copy = procurementConfirmation(action, details);
      if (action === "verify_warehouse" && data.receiptReview?.separatePlans)
        copy.description =
          "Confirm all goods and customer reviews are complete. Release the buyer’s slot and continue the separate shipping plans in Warehouse.";
      if (!(await confirm(copy))) return;
      setBusy(true);
      setFeedback(null);
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          revision: editRevision.current ?? data.revision,
          ...body,
        }),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.message);
      dirty.current = false;
      editRevision.current = null;
      setEditShipment(null);
      if (action === "add_shipment" || action === "update_shipment") {
        setShipmentFormVersion((version) => version + 1);
        setParcelProducts([]);
      }
      if (action === "measure") setMeasurementsDirty(false);
      toast.success(result.message);
      setFeedback({ text: result.message, error: false });
      await load();
      onChange?.();
      window.dispatchEvent(
        new CustomEvent("procurement-operations-updated", { detail: pidOrder }),
      );
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Unable to save operations.";
      toast.error(message);
      setFeedback({ text: message, error: true });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function form(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    return new FormData(e.currentTarget);
  }
  if (!data)
    return (
      <section data-si-card className="p-5">
        <p
          role={error ? "alert" : "status"}
          className="text-sm text-muted-foreground"
        >
          {error || "Loading costing and warehouse records…"}
        </p>
        {error && (
          <button className={`${button} mt-3`} onClick={() => void load()}>
            Try again
          </button>
        )}
      </section>
    );
  const d = data.doc,
    roles = data.roles,
    locked = !!d.warehouseVerified;
  const budgetEdit =
    roles.buyer &&
    !locked &&
    ["DRAFT", "CHANGES_REQUESTED"].includes(d.budgetState);
  let preview: ReturnType<typeof calculateBudget> | null = null;
  try {
    if (draft && data.currentCnyPerUsd)
      preview = calculateBudget(d.source, draft, data.currentCnyPerUsd);
  } catch {}
  const totals = budgetEdit ? preview : data.budget || preview;
  let costComparison: ReturnType<typeof compareCustomerCosts> | null = null;
  const comparisonRate = budgetEdit
    ? data.currentCnyPerUsd
    : data.budget?.cnyPerUsd || data.currentCnyPerUsd;
  try {
    const comparisonDraft = budgetEdit ? draft : data.budget?.draft || draft;
    if (comparisonDraft && comparisonRate)
      costComparison = compareCustomerCosts(
        d.source,
        d.original.domesticEstimateUsd,
        comparisonDraft,
        comparisonRate,
      );
  } catch {}
  function difference(value: string) {
    const amount = Number(value);
    return amount === 0
      ? "No change"
      : `${rmb(Math.abs(amount))} ${amount > 0 ? "higher" : "lower"}`;
  }
  const issues = d.shipments.flatMap((s) =>
    Object.entries(s.receipts)
      .filter(([, r]) => r.issue && !r.resolved)
      .map(([productId, r]) => ({
        shipmentId: s.id,
        productId,
        issue: r.issue,
        supplier: s.supplier,
      })),
  );
  const tabs = [
    ...(data.role !== "warehouse"
      ? [
          { id: "costs", label: "Costs", icon: Calculator },
          { id: "funding", label: "Funding", icon: Wallet },
        ]
      : []),
    { id: "dispatch", label: "Arrivals", icon: Truck },
    { id: "warehouse", label: "Inspected", icon: PackageCheck },
    { id: "history", label: "Activity", icon: History },
  ];
  const allAccepted =
    data.receipts.length > 0 &&
    data.receipts.every((r) => r.accepted === r.ordered);
  return (
    <section data-si-card className="overflow-hidden" onChangeCapture={editing}>
      {confirmationDialog}
      <header className="space-y-4 border-b border-border p-4 sm:p-5">
        {/* WarehouseAccessLinkMarker */}
        {canOpenWarehouse && (
          <a
            className={button}
            href={`/dashboard/warehouse?originKind=PROCUREMENT&originId=${encodeURIComponent(pidOrder)}`}
          >
            Photos & shipped goods
          </a>
        )}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">
              {data.role === "warehouse"
                ? "Warehouse receiving & checks"
                : "Costs, funding & China warehouse"}
            </h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Order #{data.orderNumber} ·{" "}
              {locked
                ? "Warehouse verified. Purchasing responsibility complete."
                : "Buyer responsibility continues until every item is checked at the warehouse."}
            </p>
          </div>
          <button
            className={button}
            aria-label="Reload saved operations"
            onClick={async () => {
              if (
                dirty.current &&
                !(await confirm({
                  title: "Discard unsaved entries?",
                  description:
                    "Reload the saved records and discard the changes you have not saved.",
                  confirmLabel: "Discard and reload",
                }))
              )
                return;
              dirty.current = false;
              editRevision.current = null;
              void load();
            }}
          >
            <RefreshCw size={16} />
            <span className="hidden sm:inline">Reload</span>
          </button>
        </div>
        <ol className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          {[
            ["Costs", human(d.budgetState)],
            ["Funding", human(data.funding.state)],
            ["Arrivals", `${d.shipments.length} supplier parcels`],
            [
              "Inspected",
              locked
                ? "Verified"
                : issues.length
                  ? `${issues.length} open issue${issues.length === 1 ? "" : "s"}`
                  : "Awaiting checks",
            ],
          ].map(([label, value]) => (
            <li key={label} className="rounded-lg bg-muted/50 p-3">
              <span className="block text-muted-foreground">{label}</span>
              <span className="mt-1 block font-semibold capitalize">
                {value}
              </span>
            </li>
          ))}
        </ol>
        {!locked && data.funding.state !== "FUNDED" && (
          <p
            className={`rounded-lg px-3 py-2 text-xs leading-5 ${data.urgency === "overdue" ? "bg-destructive/10 text-destructive" : "bg-primary/5 text-muted-foreground"}`}
          >
            Funding target: within 24 hours of claim; escalate at 48 hours.{" "}
            {data.claimedAt
              ? `${Math.floor(data.fundingAgeHours)} ${Math.floor(data.fundingAgeHours) === 1 ? "hour" : "hours"} since claim.`
              : ""}{" "}
            {d.budgetState === "SUBMITTED"
              ? "Waiting for reviewer approval."
              : d.budgetState === "APPROVED"
                ? "Waiting for funding reconciliation."
                : "Waiting for the buyer’s confirmed costs."}
          </p>
        )}
        <nav
          className="flex gap-1 overflow-x-auto pb-1"
          aria-label="Order operations"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              aria-pressed={tab === t.id}
              className={`si-button si-button-sm inline-flex shrink-0 items-center gap-2 px-3 py-2 ${tab === t.id ? "si-button-primary" : "si-button-ghost"}`}
              onClick={() => setTab(t.id)}
            >
              <t.icon size={15} />
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      <div className="space-y-5 p-4 sm:p-5">
        {error && (
          <div role="alert" data-si-notice="error">
            {error}
          </div>
        )}
        {tab === "costs" && data.role !== "warehouse" && (
          <div className="space-y-5">
            <div className="rounded-lg bg-muted/40 p-4 text-xs leading-6 text-muted-foreground">
              <p>
                Customer’s original domestic transport estimate:{" "}
                <strong className="text-foreground">
                  US${d.original.domesticEstimateUsd}
                </strong>
                . Original product prices remain below for comparison. Confirmed
                costs do not rewrite the paid order.
              </p>
              <p>
                Enter RMB or USD. Funding is always RMB. Buyer’s fee:{" "}
                <strong>5% of product costs only</strong>.
              </p>
              <p>
                {data.budget
                  ? `Submitted rate: US$1 = RMB ${data.budget.cnyPerUsd} · version ${data.budget.version}. This rate is fixed for this costing.`
                  : data.currentCnyPerUsd
                    ? `Current system rate: US$1 = RMB ${data.currentCnyPerUsd}. The rate will be saved when the buyer submits.`
                    : "Configure the system RMB/USD rate before submitting costs."}
              </p>
            </div>
            {d.changeRequest && (
              <div data-si-notice="warning">
                <p className="text-sm font-semibold">
                  Reviewer requested a correction
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm">
                  {d.changeRequest.note}
                </p>
              </div>
            )}
            <div>
              <h3 className="text-base font-semibold">
                Products you are responsible for purchasing
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Buy the exact products, quantities and specifications below.
                Confirm each unit price with the supplier.
              </p>
            </div>
            {d.source.map((p, i) => (
              <article
                key={p.id}
                className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_260px] sm:items-start"
              >
                <div className="min-w-0 space-y-1">
                  <h4 className="break-words text-sm font-semibold">
                    {p.name}
                  </h4>
                  <span className="block text-xs text-muted-foreground">
                    Quantity {p.quantity} · ordered unit price {p.currency}{" "}
                    {p.estimatedUnit ?? "not recorded"}
                  </span>
                  <p className="whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">
                    {p.info}
                  </p>
                  {p.link && (
                    <a
                      href={p.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-xs font-semibold text-primary"
                    >
                      Open supplier product
                      <ExternalLink size={13} />
                    </a>
                  )}
                </div>
                {budgetEdit && draft ? (
                  <div className="grid grid-cols-[minmax(0,1fr)_88px] items-end gap-2">
                    <Field label="Confirmed unit price">
                      <input
                        aria-label={`Confirmed price for ${p.name}`}
                        className={input}
                        inputMode="decimal"
                        value={draft.lines[i]?.unitPrice || ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            lines: draft.lines.map((l, n) =>
                              n === i ? { ...l, unitPrice: e.target.value } : l,
                            ),
                          })
                        }
                      />
                    </Field>
                    <Field label="Currency">
                      <select
                        aria-label={`Currency for ${p.name}`}
                        className={input}
                        value={draft.lines[i]?.currency || "CNY"}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            lines: draft.lines.map((l, n) =>
                              n === i
                                ? {
                                    ...l,
                                    currency: e.target.value as "CNY" | "USD",
                                  }
                                : l,
                            ),
                          })
                        }
                      >
                        <option value="CNY">RMB</option>
                        <option value="USD">USD</option>
                      </select>
                    </Field>
                  </div>
                ) : (
                  <p className="text-sm font-medium">
                    Confirmed:{" "}
                    {data.budget?.draft.lines[i]?.currency ||
                      draft?.lines[i]?.currency}{" "}
                    {data.budget?.draft.lines[i]?.unitPrice ||
                      draft?.lines[i]?.unitPrice ||
                      "Not submitted"}
                  </p>
                )}
              </article>
            ))}
            <div className="space-y-3">
              <div>
                <h4 className="text-sm font-semibold">
                  Delivery to our China warehouse
                </h4>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Enter the delivery charge for each product. We calculate the
                  total. Enter 0 if delivery is free or included in another
                  product’s delivery charge.
                </p>
              </div>
              {(budgetEdit
                ? draft?.domestic
                : data.budget?.draft.domestic || draft?.domestic
              )?.map((charge, i) => {
                const productNames = (charge.productIds || [])
                  .map(
                    (id) => d.source.find((product) => product.id === id)?.name,
                  )
                  .filter(Boolean)
                  .join(" · ");
                const label = productNames || charge.supplier;
                return (
                  <div
                    key={charge.id}
                    className="grid grid-cols-[minmax(0,1fr)_100px] items-end gap-3 rounded-lg bg-muted/30 p-4 sm:grid-cols-[minmax(0,1fr)_160px_100px]"
                  >
                    <p className="col-span-2 min-w-0 break-words text-sm font-medium sm:col-span-1 sm:self-center">
                      {label}
                    </p>
                    {budgetEdit && draft ? (
                      <>
                        <Field label="Delivery charge">
                          <input
                            className={input}
                            aria-label={`Delivery charge for ${label}`}
                            inputMode="decimal"
                            value={charge.amount}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                domestic: draft.domestic.map((row, index) =>
                                  index === i
                                    ? { ...row, amount: event.target.value }
                                    : row,
                                ),
                              })
                            }
                          />
                        </Field>
                        <Field label="Currency">
                          <select
                            className={input}
                            aria-label={`Delivery currency for ${label}`}
                            value={charge.currency}
                            onChange={(event) =>
                              setDraft({
                                ...draft,
                                domestic: draft.domestic.map((row, index) =>
                                  index === i
                                    ? {
                                        ...row,
                                        currency: event.target.value as
                                          "CNY" | "USD",
                                      }
                                    : row,
                                ),
                              })
                            }
                          >
                            <option value="CNY">RMB</option>
                            <option value="USD">USD</option>
                          </select>
                        </Field>
                      </>
                    ) : (
                      <p className="col-span-2 text-sm font-medium sm:text-right">
                        {charge.currency === "CNY" ? "RMB" : "USD"}{" "}
                        {charge.amount || "Not submitted"}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            <section
              className="space-y-3 rounded-lg border border-border p-3"
              aria-label="Customer estimate compared with buyer costs"
            >
              <div>
                <h4 className="text-sm font-semibold">
                  Customer estimate vs buyer costs
                </h4>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Product totals include quantity. Both columns use US$1 = RMB{" "}
                  {comparisonRate || "—"}
                  {data.budget && !budgetEdit
                    ? " from the submitted costing"
                    : " at the current system rate"}
                  . Excludes the buyer’s fee and international shipping.
                </p>
              </div>
              {costComparison ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[490px] text-sm">
                      <thead>
                        <tr className="border-b border-border text-left text-xs text-muted-foreground">
                          <th scope="col" className="py-2 pr-3 font-medium">
                            Cost
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-right font-medium"
                          >
                            Customer estimate
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-right font-medium"
                          >
                            Buyer actual
                          </th>
                          <th
                            scope="col"
                            className="py-2 pl-2 text-right font-medium"
                          >
                            Difference
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ...costComparison.products.map((row) => ({
                            ...row,
                            key: row.productId,
                            label: row.name,
                          })),
                          {
                            ...costComparison.domestic,
                            key: "domestic",
                            label: "Delivery to China warehouse",
                          },
                          {
                            ...costComparison.total,
                            key: "total",
                            label: "Products + domestic delivery",
                          },
                        ].map((row) => (
                          <tr
                            key={row.key}
                            className={`border-b border-border/60 last:border-0 ${row.key === "total" ? "font-semibold" : ""}`}
                          >
                            <th
                              scope="row"
                              className="py-2 pr-3 text-left font-inherit"
                            >
                              {row.label}
                            </th>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                              {rmb(row.estimatedRmb)}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                              {rmb(row.actualRmb)}
                            </td>
                            <td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">
                              {difference(row.differenceRmb)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-sm font-medium" role="status">
                    {Number(costComparison.total.differenceRmb) === 0
                      ? "The buyer’s product and domestic delivery costs match the customer’s estimate."
                      : `The buyer’s product and domestic delivery costs are ${difference(costComparison.total.differenceRmb)} than the customer’s estimate.`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    This comparison does not change the customer’s paid order or
                    issue a charge or refund.
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  The difference appears once all actual product and delivery
                  charges are entered and the original prices and exchange rate
                  are available.
                </p>
              )}
            </section>
            <dl className="grid gap-3 rounded-xl bg-primary/5 p-4 text-sm sm:grid-cols-2">
              {[
                ["Products", totals?.productsRmb],
                ["Domestic transport", totals?.domesticRmb],
                ["Buyer’s 5% · products only", totals?.buyerFeeRmb],
                ["Funding required · RMB", totals?.totalRmb],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-semibold">{rmb(value)}</dd>
                </div>
              ))}
            </dl>
            {budgetEdit && draft && (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  const f = form(e);
                  void act("submit_costs", {
                    draft,
                    confirmed: f.get("confirmed") === "on",
                  });
                }}
              >
                <Field label="Supplier confirmation / reason for any price difference">
                  <textarea
                    rows={3}
                    className={input}
                    maxLength={2000}
                    value={draft.note}
                    onChange={(e) =>
                      setDraft({ ...draft, note: e.target.value })
                    }
                  />
                </Field>
                <label className="flex items-start gap-3 text-sm leading-6">
                  <input
                    className="mt-1"
                    type="checkbox"
                    name="confirmed"
                    required
                  />
                  I have checked these product prices and domestic transport
                  charges with the suppliers.
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    disabled={busy}
                    type="button"
                    className={button}
                    onClick={() => void act("save_costs", { draft })}
                  >
                    Save draft
                  </button>
                  <button disabled={busy} className={primary}>
                    Submit costs to reviewer
                  </button>
                </div>
              </form>
            )}
            {roles.reviewer &&
              !locked &&
              ["SUBMITTED", "APPROVED"].includes(d.budgetState) && (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    const f = form(e);
                    const action =
                      (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                        "value",
                      ) || "approve_costs";
                    void act(action, { note: f.get("note") });
                  }}
                >
                  <Field label="Reviewer decision and notes">
                    <textarea
                      className={input}
                      rows={3}
                      name="note"
                      maxLength={2000}
                      required
                      placeholder="Record checks, any supplier price difference and how it is being handled."
                    />
                  </Field>
                  <p className="text-xs text-muted-foreground">
                    Approving this budget authorises an internal funding
                    request. It does not charge the customer or send money.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {d.budgetState === "SUBMITTED" && (
                      <button
                        className={primary}
                        disabled={busy}
                        name="decision"
                        value="approve_costs"
                      >
                        Approve costing
                      </button>
                    )}
                    <button
                      className={button}
                      disabled={busy}
                      name="decision"
                      value="request_changes"
                    >
                      Return to buyer for changes
                    </button>
                  </div>
                </form>
              )}
            {d.budgets.length > 1 && (
              <section className="space-y-2">
                <h4 className="text-sm font-semibold">
                  Previous costing versions
                </h4>
                {d.budgets
                  .filter((b) => b.version !== d.currentVersion)
                  .map((b) => (
                    <details
                      key={b.version}
                      className="rounded-lg border border-border p-3"
                    >
                      <summary className="cursor-pointer text-sm font-medium">
                        Version {b.version} · {rmb(b.totalRmb)} · US$1 = RMB{" "}
                        {b.cnyPerUsd}
                      </summary>
                      <div className="mt-3 space-y-2 text-xs text-muted-foreground">
                        <p>
                          Submitted{" "}
                          {new Date(b.submittedAt).toLocaleString("en-GB")}.{" "}
                          {b.approvedAt
                            ? `Approved ${new Date(b.approvedAt).toLocaleString("en-GB")}.`
                            : "Not approved."}
                        </p>
                        <p>
                          Products {rmb(b.productsRmb)} · domestic{" "}
                          {rmb(b.domesticRmb)} · buyer fee {rmb(b.buyerFeeRmb)}
                        </p>
                        {b.draft.lines.map((l) => (
                          <p key={l.productId}>
                            {d.source.find((p) => p.id === l.productId)?.name}:{" "}
                            {l.currency} {l.unitPrice} per unit
                          </p>
                        ))}
                        {b.reviewNote && <p>{b.reviewNote}</p>}
                      </div>
                    </details>
                  ))}
              </section>
            )}
            {!budgetEdit && !roles.reviewer && (
              <p className="text-xs text-muted-foreground">
                {locked
                  ? "These costing records are locked after warehouse verification."
                  : d.budgetState === "SUBMITTED"
                    ? "The reviewer is checking this costing."
                    : "Ask the reviewer to return the costing if confirmed costs need correcting."}
              </p>
            )}
          </div>
        )}
        {tab === "funding" && data.role !== "warehouse" && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["Approved / submitted budget", data.budget?.totalRmb],
                ["Net RMB recorded", data.funding.netRmb],
                ["Balance to send / recover", data.funding.dueRmb],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-muted/40 p-4">
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="mt-2 text-xl font-semibold">{rmb(value)}</p>
                </div>
              ))}
            </div>
            <p className="text-sm leading-6 text-muted-foreground">
              All buyer payments are in RMB. This records money already sent or
              returned; it does not initiate a bank transfer or create another
              customer payment.
            </p>
            {!locked && d.budgetState !== "APPROVED" && (
              <div className="rounded-lg bg-muted/40 p-4 text-sm">
                <p className="font-medium">
                  {d.budgetState === "SUBMITTED"
                    ? "Approve the buyer’s costs before recording funds"
                    : "Waiting for the buyer’s costs"}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {d.budgetState === "SUBMITTED"
                    ? "The costing has been submitted. Review and approve it in Costs, then return here to record the amount sent in RMB."
                    : "The buyer must submit confirmed product and domestic delivery costs. Once the reviewer approves them, you can record the funds sent here."}
                </p>
                {roles.reviewer && d.budgetState === "SUBMITTED" && (
                  <button
                    type="button"
                    className={`${button} mt-3`}
                    onClick={() => setTab("costs")}
                  >
                    Review submitted costs
                  </button>
                )}
              </div>
            )}
            {roles.canFund &&
              !locked &&
              d.budgetState === "APPROVED" &&
              Number(data.funding.dueRmb) !== 0 && (
                <form
                  className="space-y-4 rounded-xl border border-border p-4"
                  onSubmit={(e) => {
                    const f = form(e);
                    void act(
                      Number(data.funding.dueRmb) > 0
                        ? "record_funding"
                        : "record_return",
                      {
                        amountRmb: f.get("amountRmb"),
                        reference: f.get("reference"),
                      },
                    );
                  }}
                >
                  <h4 className="text-sm font-semibold">
                    {Number(data.funding.dueRmb) > 0
                      ? "Record funds already sent to the buyer"
                      : "Record surplus received back from the buyer"}
                  </h4>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Amount · RMB">
                      <input
                        className={input}
                        inputMode="decimal"
                        name="amountRmb"
                        required
                        placeholder={Math.abs(
                          Number(data.funding.dueRmb),
                        ).toFixed(2)}
                      />
                    </Field>
                    <Field label="Transfer / receipt reference">
                      <input
                        className={input}
                        name="reference"
                        maxLength={160}
                        required
                      />
                    </Field>
                  </div>
                  <button className={primary} disabled={busy}>
                    Confirm funding record
                  </button>
                </form>
              )}
            {!roles.canFund && roles.reviewer && (
              <p className="text-xs text-muted-foreground">
                Recording funds requires the separate Buyer Funding permission
                in Manage Admin.
              </p>
            )}
            <div className="space-y-3">
              {data.funding.payments.length ? (
                data.funding.payments.map((p) => (
                  <article
                    key={p.id}
                    className="rounded-lg border border-border p-4"
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <h4 className="text-sm font-semibold">
                        {p.kind === "SENT"
                          ? "Sent to buyer"
                          : "Returned by buyer"}{" "}
                        · {rmb(p.amountRmb)}
                      </h4>
                      <span className="text-xs text-muted-foreground">
                        Costing v{p.budgetVersion}
                      </span>
                    </div>
                    <p className="mt-2 break-all text-sm">{p.reference}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Recorded {new Date(p.createdAt).toLocaleString("en-GB")}
                    </p>
                  </article>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  No buyer funding recorded yet.
                </p>
              )}
            </div>
          </div>
        )}
        {tab === "dispatch" && (
          <div className="space-y-5">
            <p className="text-sm leading-6 text-muted-foreground">
              Add one record for each parcel a supplier sends to our China
              warehouse. A parcel can contain several products. If another
              supplier sends goods, or the same supplier sends a separate
              parcel, add another record with its own tracking number. The
              warehouse manager confirms receipt under Inspected.
            </p>
            <h4 className="text-sm font-semibold">
              Recorded supplier parcels · {d.shipments.length}
            </h4>
            {!d.shipments.length && (
              <p className="text-sm text-muted-foreground">
                No supplier parcels recorded yet. Add the first one below.
              </p>
            )}
            {d.shipments.map((s, parcelIndex) => (
              <article
                key={s.id}
                className="space-y-3 rounded-xl border border-border p-4"
              >
                <div className="flex flex-wrap justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold">
                      Parcel {parcelIndex + 1}
                    </h4>
                    <p className="mt-1 break-all text-sm text-muted-foreground">
                      {s.tracking
                        ? `${s.courier} · ${s.tracking}`
                        : `Tracking unavailable: ${s.noTrackingReason}`}
                    </p>
                  </div>
                  {roles.buyer &&
                    !locked &&
                    !Object.keys(s.receipts).length && (
                      <button
                        className={button}
                        onClick={() => {
                          setEditShipment(s);
                          setParcelProducts(
                            s.items.map((item) => item.productId),
                          );
                          editRevision.current = data.revision;
                        }}
                      >
                        Edit parcel
                      </button>
                    )}
                </div>
                <ul className="space-y-2 text-sm">
                  {s.items.map((i) => (
                    <li key={i.productId}>
                      {d.source.find((p) => p.id === i.productId)?.name} ×{" "}
                      {i.quantity}{" "}
                      <span className="text-muted-foreground">
                        ·{" "}
                        {s.receipts[i.productId]
                          ? `Received ${s.receipts[i.productId].received}, accepted ${s.receipts[i.productId].accepted}`
                          : "Awaiting warehouse check"}
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
            {roles.buyer && !locked && (
              <form
                key={editShipment?.id || `new-${shipmentFormVersion}`}
                className="space-y-4 rounded-xl bg-muted/30 p-4"
                onSubmit={(e) => {
                  const f = form(e);
                  const items = d.source
                    .filter((p) => parcelProducts.includes(p.id))
                    .map((p) => ({
                      productId: p.id,
                      quantity: String(f.get(`quantity:${p.id}`) || ""),
                    }))
                    .filter((i) => i.quantity && Number(i.quantity) > 0);
                  void act(editShipment ? "update_shipment" : "add_shipment", {
                    shipment: {
                      id: editShipment?.id,
                      courier: f.get("courier"),
                      tracking: f.get("tracking"),
                      noTrackingReason: f.get("reason"),
                      items,
                    },
                  });
                }}
              >
                <h4 className="text-sm font-semibold">
                  {editShipment
                    ? "Edit supplier parcel"
                    : d.shipments.length
                      ? "Add another supplier parcel"
                      : "Add the first supplier parcel"}
                </h4>
                <p className="text-xs leading-5 text-muted-foreground">
                  Select the product first, then enter its quantity, courier and
                  tracking number. You can add more products if they are in the
                  same parcel.
                </p>
                <Field
                  label={
                    parcelProducts.length
                      ? "Add another product to this parcel"
                      : "Select a product"
                  }
                >
                  <select
                    className={input}
                    aria-label="Select a product for this parcel"
                    value=""
                    disabled={busy || parcelProducts.length === d.source.length}
                    onChange={(event) => {
                      const id = event.target.value;
                      if (id)
                        setParcelProducts((current) =>
                          current.includes(id) ? current : [...current, id],
                        );
                    }}
                  >
                    <option value="">
                      {parcelProducts.length === d.source.length
                        ? "All products selected"
                        : "Choose an ordered product"}
                    </option>
                    {d.source
                      .filter((product) => !parcelProducts.includes(product.id))
                      .map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.name}
                        </option>
                      ))}
                  </select>
                </Field>
                {parcelProducts.length > 0 && (
                  <>
                    <fieldset className="space-y-2">
                      <legend className="mb-2 text-sm font-semibold">
                        Selected products
                      </legend>
                      {d.source
                        .filter((product) =>
                          parcelProducts.includes(product.id),
                        )
                        .map((p) => {
                          const assigned = d.shipments
                            .filter(
                              (shipment) => shipment.id !== editShipment?.id,
                            )
                            .flatMap((shipment) => shipment.items)
                            .filter((item) => item.productId === p.id)
                            .reduce(
                              (sum, item) => sum + Number(item.quantity),
                              0,
                            );
                          return (
                            <div
                              key={p.id}
                              className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_160px] sm:items-center"
                            >
                              <div className="min-w-0">
                                <p className="break-words text-sm font-medium">
                                  {p.name}
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  Ordered {p.quantity} · recorded in other
                                  parcels {assigned}
                                </p>
                                <button
                                  type="button"
                                  className="si-button si-button-ghost si-button-sm mt-1"
                                  disabled={busy}
                                  onClick={() =>
                                    setParcelProducts((current) =>
                                      current.filter((id) => id !== p.id),
                                    )
                                  }
                                >
                                  Remove product
                                </button>
                              </div>
                              <Field label="Quantity in this parcel">
                                <input
                                  className={input}
                                  name={`quantity:${p.id}`}
                                  aria-label={`Quantity of ${p.name} in this parcel`}
                                  inputMode="decimal"
                                  placeholder="Enter quantity"
                                  required
                                  defaultValue={
                                    editShipment?.items.find(
                                      (item) => item.productId === p.id,
                                    )?.quantity || ""
                                  }
                                />
                              </Field>
                            </div>
                          );
                        })}
                    </fieldset>
                    <h5 className="text-sm font-semibold">
                      Courier and tracking
                    </h5>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Courier">
                        <input
                          className={input}
                          name="courier"
                          defaultValue={editShipment?.courier}
                          maxLength={100}
                          required
                        />
                      </Field>
                      <Field label="Tracking number">
                        <TrackingNumberInput
                          className={input}
                          defaultValue={editShipment?.tracking}
                          disabled={busy}
                        />
                      </Field>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button className={primary} disabled={busy}>
                        {busy
                          ? "Saving parcel…"
                          : editShipment
                            ? "Save parcel changes"
                            : "Save parcel & add another"}
                      </button>
                      {editShipment && (
                        <button
                          type="button"
                          className={button}
                          onClick={() => {
                            setEditShipment(null);
                            setParcelProducts([]);
                          }}
                        >
                          Cancel editing
                        </button>
                      )}
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        )}
        {tab === "warehouse" && (
          <div className="space-y-5">
            <div>
              <h4 className="text-base font-semibold">
                Goods checked by the warehouse manager
              </h4>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Record the quantities received and the inspection results for
                each supplier parcel. Goods leaving our warehouse are recorded
                separately as Shipped.
              </p>
            </div>
            <div className="space-y-3">
              {d.source.map((p) => {
                const t = data.receipts.find((r) => r.productId === p.id);
                return (
                  <article key={p.id} className="rounded-xl bg-muted/40 p-4">
                    <h4 className="text-sm font-semibold">{p.name}</h4>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">
                      {p.info}
                    </p>
                    {p.link && (
                      <a
                        className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-primary"
                        target="_blank"
                        rel="noopener noreferrer"
                        href={p.link}
                      >
                        Original supplier product
                        <ExternalLink size={13} />
                      </a>
                    )}
                    <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
                      <span>
                        Ordered{" "}
                        <strong className="block text-base">
                          {p.quantity}
                        </strong>
                      </span>
                      <span>
                        Received{" "}
                        <strong className="block text-base">
                          {t?.received || 0}
                        </strong>
                      </span>
                      <span>
                        Passed warehouse inspection{" "}
                        <strong className="block text-base">
                          {t?.accepted || 0}
                        </strong>
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
            {roles.warehouse && !locked && (
              <section className="space-y-3 rounded-xl bg-muted/30 p-4">
                <h4 className="font-semibold">Find a supplier parcel</h4>
                <label className="grid gap-2 text-sm">
                  Supplier tracking number
                  <input
                    className={input}
                    maxLength={160}
                    value={arrivalTracking}
                    onChange={(e) => setArrivalTracking(e.target.value)}
                    placeholder="Enter or scan the complete number"
                  />
                </label>
                <TrackingScanner
                  disabled={busy}
                  expected={d.shipments.map((s) => s.tracking).filter(Boolean)}
                  onConfirm={setArrivalTracking}
                />
                {arrivalTracking.trim() &&
                  !d.shipments.some(
                    (s) =>
                      trackingKey(s.tracking) === trackingKey(arrivalTracking),
                  ) && (
                    <p role="alert" className="text-sm text-destructive">
                      No supplier parcel matches this number. Ask the assigned
                      buyer to check the dispatch record.
                    </p>
                  )}
              </section>
            )}
            {roles.warehouse &&
              !locked &&
              d.shipments
                .filter(
                  (s) =>
                    !arrivalTracking.trim() ||
                    trackingKey(s.tracking) === trackingKey(arrivalTracking),
                )
                .map((s) => (
                  <details
                    key={`${s.id}-${s.items.length}`}
                    open={!Object.keys(s.receipts).length}
                    className="rounded-xl border border-border"
                  >
                    <summary className="cursor-pointer p-4 text-sm font-semibold">
                      {s.supplier} · {s.courier} {s.tracking} ·{" "}
                      {Object.keys(s.receipts).length
                        ? "Receipt recorded"
                        : "Receive and check"}
                    </summary>
                    <form
                      className="space-y-4 p-4"
                      onSubmit={(e) => {
                        const f = form(e);
                        void act("receive_items", {
                          shipmentId: s.id,
                          receipts: s.items.map((i) => ({
                            productId: i.productId,
                            received: String(
                              f.get(`received:${i.productId}`) || "0",
                            ),
                            accepted: String(
                              f.get(`accepted:${i.productId}`) || "0",
                            ),
                            matches: f.get(`matches:${i.productId}`) === "on",
                            issue: String(f.get(`issue:${i.productId}`) || ""),
                          })),
                        });
                      }}
                    >
                      <h4 className="text-sm font-semibold">
                        Check {s.supplier} · {s.courier} {s.tracking}
                      </h4>
                      {s.items.map((i) => {
                        const receipt = s.receipts[i.productId];
                        return (
                          <div
                            className="space-y-3 border-t border-border pt-4"
                            key={i.productId}
                          >
                            <p className="text-sm font-medium">
                              {d.source.find((p) => p.id === i.productId)?.name}{" "}
                              · expected {i.quantity}
                            </p>
                            <div className="grid grid-cols-2 gap-3">
                              <Field label="Quantity actually received">
                                <input
                                  className={input}
                                  name={`received:${i.productId}`}
                                  inputMode="decimal"
                                  required
                                  defaultValue={receipt?.received || ""}
                                />
                              </Field>
                              <Field label="Quantity that passed inspection">
                                <input
                                  className={input}
                                  name={`accepted:${i.productId}`}
                                  inputMode="decimal"
                                  required
                                  defaultValue={receipt?.accepted || ""}
                                />
                              </Field>
                            </div>
                            <label className="flex items-start gap-3 text-xs leading-5">
                              <input
                                type="checkbox"
                                className="mt-1"
                                name={`matches:${i.productId}`}
                                defaultChecked={
                                  !!receipt && Number(receipt.accepted) > 0
                                }
                              />
                              The accepted items match the ordered model, size,
                              colour, quantity and specifications.
                            </label>
                            <Field label="Explain any shortage, damage or incorrect item">
                              <textarea
                                className={input}
                                rows={2}
                                name={`issue:${i.productId}`}
                                maxLength={2000}
                                defaultValue={receipt?.issue || ""}
                              />
                            </Field>
                          </div>
                        );
                      })}
                      <button className={primary} disabled={busy}>
                        Save receipt check
                      </button>
                    </form>
                  </details>
                ))}
            {!!issues.length && (
              <div className="space-y-3 rounded-xl bg-destructive/5 p-4">
                <h4 className="flex items-center gap-2 text-sm font-semibold">
                  <AlertCircle size={16} />
                  Issues to resolve
                </h4>
                {issues.map((issue) => (
                  <div
                    key={`${issue.shipmentId}-${issue.productId}`}
                    className="space-y-2"
                  >
                    <p className="whitespace-pre-wrap text-sm">
                      {issue.supplier}: {issue.issue}
                    </p>
                    {roles.warehouse && !locked && (
                      <form
                        className="flex flex-col gap-2 sm:flex-row"
                        onSubmit={(e) => {
                          const f = form(e);
                          void act("resolve_issue", {
                            shipmentId: issue.shipmentId,
                            productId: issue.productId,
                            note: f.get("resolution"),
                          });
                        }}
                      >
                        <input
                          className={input}
                          aria-label="How was this receipt issue resolved?"
                          name="resolution"
                          maxLength={2000}
                          required
                          placeholder="Describe replacement, correction or agreed resolution"
                        />
                        <button
                          className={`${button} shrink-0`}
                          disabled={busy}
                        >
                          Record resolution
                        </button>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            )}
            <section className="space-y-3 rounded-xl border border-border p-4">
              <h4 className="text-sm font-semibold">
                Final packed measurements
              </h4>
              <p className="text-xs leading-5 text-muted-foreground">
                Shipping is measured in {d.billableUnit}.{" "}
                {d.deviceOnly
                  ? "This order uses per-device shipping rates; billable weight/volume remains zero. Record the packed measurement for the warehouse history."
                  : d.mixedDevices
                    ? "Enter the packed measurement for all goods and the billable measurement of other goods separately. Device-priced items must be excluded from the billable measurement."
                    : "Record the packed weight or volume, including the packaging."}
              </p>
              {roles.warehouse && !locked ? (
                <form
                  className="space-y-3"
                  onChange={() => setMeasurementsDirty(true)}
                  onSubmit={(e) => {
                    const f = form(e);
                    void act("measure", {
                      measurements: {
                        weightKg: f.get("weightKg"),
                        cbm: f.get("cbm"),
                        billable: f.get("billable"),
                        note: f.get("note"),
                        extraCharges,
                      },
                    });
                  }}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={`Packed weight · KG${d.billableUnit === "KG" ? " (required)" : ""}`}
                    >
                      <input
                        className={input}
                        name="weightKg"
                        inputMode="decimal"
                        defaultValue={d.measurements?.weightKg || ""}
                        required={d.billableUnit === "KG"}
                      />
                    </Field>
                    <Field
                      label={`Packed volume · CBM${d.billableUnit === "CBM" ? " (required)" : ""}`}
                    >
                      <input
                        className={input}
                        name="cbm"
                        inputMode="decimal"
                        defaultValue={d.measurements?.cbm || ""}
                        required={d.billableUnit === "CBM"}
                      />
                    </Field>
                    {d.mixedDevices && (
                      <Field
                        label={`Billable OTHER goods only · ${d.billableUnit}`}
                      >
                        <input
                          className={input}
                          name="billable"
                          inputMode="decimal"
                          defaultValue={d.measurements?.billable || ""}
                          required
                        />
                      </Field>
                    )}
                  </div>
                  <div className="space-y-3 rounded-xl bg-muted/30 p-4">
                    <h4 className="text-sm font-semibold">
                      Additional shipping charges
                    </h4>
                    {data.receiptReview?.separatePlans && (
                      <p className="text-xs leading-5 text-primary">
                        This order has separate shipping plans. Enter extras on
                        the relevant plan in Warehouse, rather than here.
                      </p>
                    )}
                    <p className="text-xs leading-5 text-muted-foreground">
                      Only add genuine extra charges. Give a clear reason for
                      each one; the customer will see it. Standard consolidation
                      and checking remain free when Sure Imports ships the
                      goods.
                    </p>
                    {extraCharges.map((charge, i) => (
                      <div
                        key={charge.id}
                        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px_auto]"
                      >
                        <Field label="Reason for the charge">
                          <input
                            className={input}
                            required
                            maxLength={400}
                            value={charge.reason}
                            onChange={(e) =>
                              setExtraCharges(
                                extraCharges.map((c, n) =>
                                  n === i
                                    ? { ...c, reason: e.target.value }
                                    : c,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field label="Amount · RMB">
                          <input
                            className={input}
                            required
                            inputMode="decimal"
                            value={charge.amountRmb}
                            onChange={(e) =>
                              setExtraCharges(
                                extraCharges.map((c, n) =>
                                  n === i
                                    ? { ...c, amountRmb: e.target.value }
                                    : c,
                                ),
                              )
                            }
                          />
                        </Field>
                        <button
                          type="button"
                          className="si-button si-button-icon si-button-outline inline-flex h-10 w-10 items-center justify-center justify-self-end self-start border border-border p-0 sm:mt-6"
                          aria-label={`Remove additional charge ${i + 1}`}
                          onClick={() => {
                            editing();
                            setMeasurementsDirty(true);
                            setExtraCharges(
                              extraCharges.filter((_, n) => n !== i),
                            );
                          }}
                        >
                          <Trash2 size={15} className="shrink-0" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className={button}
                      disabled={busy || extraCharges.length >= 50}
                      onClick={() => {
                        editing();
                        setMeasurementsDirty(true);
                        setExtraCharges([
                          ...extraCharges,
                          {
                            id: crypto.randomUUID(),
                            reason: "",
                            amountRmb: "",
                          },
                        ]);
                      }}
                    >
                      <Plus size={15} />
                      Add an extra charge
                    </button>
                  </div>
                  <Field label="Warehouse measurement note">
                    <input
                      className={input}
                      name="note"
                      maxLength={2000}
                      defaultValue={d.measurements?.note || ""}
                    />
                  </Field>
                  <button className={button} disabled={busy}>
                    Save measurements
                  </button>
                </form>
              ) : d.measurements ? (
                <p className="text-sm">
                  {d.measurements.weightKg} KG · {d.measurements.cbm} CBM ·
                  billable {d.measurements.billable} {d.billableUnit}
                  {d.measurements.extraCharges?.map((c) => (
                    <span key={c.id} className="mt-2 block">
                      {c.reason} · {rmb(c.amountRmb)}
                    </span>
                  ))}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Awaiting Warehouse Manager measurements.
                </p>
              )}
            </section>
            {roles.warehouse && !locked && (
              <form
                className="space-y-4 rounded-xl bg-primary/5 p-4"
                onSubmit={(e) => {
                  const f = form(e);
                  void act("verify_warehouse", {
                    confirmed: f.get("verified") === "on",
                    note: f.get("note"),
                  });
                }}
              >
                <h4 className="text-sm font-semibold">
                  Confirm goods and move to shipping
                </h4>
                <p className="text-xs leading-5 text-muted-foreground">
                  Complete the customer receipt reviews in the warehouse record
                  first. Your final confirmation uses the saved measurements and
                  additional charges to move this order to Pay for Shipping. No
                  further routine reviewer approval is needed. Separate shipping
                  plans keep their own calculations.
                </p>
                <ul className="space-y-2 text-xs leading-5">
                  {[
                    [allAccepted, "Every ordered quantity accepted as correct"],
                    [
                      !issues.length && !!d.shipments.length,
                      "All supplier shipment issues resolved",
                    ],
                    [
                      !!data.receiptReview?.complete,
                      "Customer receipt reviews completed",
                    ],
                    [
                      !!d.measurements,
                      "Packed measurements and extra charges saved",
                    ],
                    [
                      data.funding.state === "FUNDED",
                      "Buyer funding fully reconciled",
                    ],
                  ].map(([ready, label]) => (
                    <li className="flex items-center gap-2" key={String(label)}>
                      <CheckCircle2
                        size={15}
                        className={
                          ready ? "text-primary" : "text-muted-foreground"
                        }
                      />
                      {label} · {ready ? "ready" : "outstanding"}
                    </li>
                  ))}
                </ul>
                {!data.receiptReview?.complete &&
                  data.receiptReview?.workspaceId &&
                  canOpenWarehouse && (
                    <a
                      className="inline-flex text-sm font-semibold text-primary"
                      href={`/dashboard/warehouse?record=${encodeURIComponent(data.receiptReview.workspaceId)}`}
                    >
                      Open receipt reviews in Warehouse
                    </a>
                  )}
                <Field label="Final warehouse note">
                  <textarea
                    className={input}
                    name="note"
                    rows={2}
                    maxLength={2000}
                  />
                </Field>
                <label className="flex items-start gap-3 text-sm leading-6">
                  <input
                    className="mt-1"
                    type="checkbox"
                    name="verified"
                    required
                  />
                  I confirm that every ordered item is at our China office,
                  checked against the original specifications, and all
                  discrepancies are resolved.
                </label>
                {measurementsDirty && (
                  <p role="status" className="text-xs text-primary">
                    Save the updated measurements and charges before final
                    confirmation.
                  </p>
                )}
                <button
                  className={primary}
                  disabled={
                    busy ||
                    !allAccepted ||
                    !!issues.length ||
                    !d.measurements ||
                    !data.receiptReview?.complete ||
                    measurementsDirty ||
                    data.funding.state !== "FUNDED"
                  }
                >
                  <PackageCheck size={16} />
                  Confirm goods &amp; move to shipping
                </button>
              </form>
            )}
            {locked && (
              <div data-si-notice="success">
                <p className="font-semibold">Warehouse verified</p>
                <p className="mt-1 text-sm">
                  Confirmed{" "}
                  {new Date(d.warehouseVerified!.at).toLocaleString("en-GB")}.
                  The buyer’s active-order slot has been released.{" "}
                  {d.shippingFinalization?.mode === "STANDARD"
                    ? "The order is now in Pay for Shipping; the customer can view and pay any shipping balance."
                    : "Continue the separate shipping plans in the warehouse record."}
                </p>
              </div>
            )}
          </div>
        )}
        {tab === "history" && (
          <ol className="space-y-4">
            {data.events.length ? (
              data.events.map((e) => (
                <li key={e.id} className="flex gap-3">
                  <History
                    className="mt-1 shrink-0 text-muted-foreground"
                    size={16}
                  />
                  <div>
                    <p className="text-sm font-medium capitalize">
                      {human(e.action)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {e.actorName || "Sure Imports team"} ·{" "}
                      {new Date(e.createdAt).toLocaleString("en-GB")} · revision{" "}
                      {e.revision}
                    </p>
                  </div>
                </li>
              ))
            ) : (
              <li className="text-sm text-muted-foreground">
                No operational changes recorded yet.
              </li>
            )}
          </ol>
        )}
        {tab === "history" && roles.reviewer && !!data.notifications.length && (
          <section className="rounded-lg bg-muted/40 p-4">
            <h4 className="text-sm font-semibold">
              Operational email delivery
            </h4>
            <ul className="mt-3 space-y-2 text-xs text-muted-foreground">
              {data.notifications.map((n) => (
                <li key={`${n.kind}-${n.status}`} className="capitalize">
                  {human(n.kind)} · {n.total} {human(n.status)}
                </li>
              ))}
            </ul>
            {data.notifications.some((n) =>
              ["FAILED", "REVIEW_REQUIRED"].includes(n.status),
            ) && (
              <p className="mt-2 text-xs text-destructive">
                Check the delivery outcome before retrying an uncertain email.
              </p>
            )}
          </section>
        )}
        {feedback && (
          <div
            data-si-notice={feedback.error ? "error" : "success"}
            role={feedback.error ? "alert" : "status"}
          >
            {feedback.text}
          </div>
        )}
      </div>
    </section>
  );
}
