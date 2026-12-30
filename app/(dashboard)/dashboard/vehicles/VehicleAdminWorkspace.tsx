"use client";

import { DisclosureSummary } from '@/components/ui/disclosure';
import { Badge } from "@/components/ui/badge";
import VehicleGalleryEditor, { VehiclePhoto } from "./VehicleGalleryEditor";
import CommerceEditor from "../store/content/CommerceEditor";
import ListingContentFields from "@/components/commerce/ListingContentFields";
import {
  AdminSearchInput,
  AdminSearchButton,
} from "@/components/search/AdminSearchInput";
import { VehiclePlanAdmin, VehiclePlanSettings } from "./VehiclePlanAdmin";
import {
  DEFAULT_PLAN_SETTINGS,
  planSchedule,
  moneyMinor,
  type PlanSettings,
  type VehiclePlan,
} from "@/lib/vehicles/installments";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search, RefreshCcw, ExternalLink, Package } from "lucide-react";
import {
  type VehicleModel,
  type VehicleSpec,
  type Rates,
  priceVehicle,
  requestedVehicleOptionals,
  vehicleOptionalPrice,
  vehicleShippingVariant,
  vehiclePricingRates,
  referenceVehiclePrice,
  STAGE_LABELS,
  VEHICLE_STAGES,
  naira,
} from "@/lib/vehicles/policy";
import "./vehicles-admin.css";

type Order = {
  plan: VehiclePlan | null;
  reversals: { claimId: string; status: string; reason: string }[];
  id: string;
  vehicleName: string;
  quantity: number;
  customerName: string;
  email: string;
  phone: string;
  destination: string;
  notes: string | null;
  selectedOptions?: { id: string; name: string }[] | null;
  status: string;
  eta: string | null;
  createdAt: string;
  invoice: {
    invoiceNumber: string;
    grandTotal: string;
    balanceDue: string;
    amountPaid: string;
    paymentClaims: {
      pidClaim: string;
      claimedAmount: string;
      status: string;
      paymentReference: string | null;
      note: string | null;
    }[];
  } | null;
  proofs: { id: string; claimId: string }[];
  events: {
    id: string;
    type: string;
    message: string;
    createdAt: string;
    notifications: {
      id: string;
      channel: string;
      status: string;
      attempts: number;
      lastError: string | null;
    }[];
  }[];
};
const freshVariant = (): VehicleSpec => ({
  id: crypto.randomUUID(),
  name: "New configuration",
  manufacturerRmb: null,
  lengthMm: null,
  widthMm: null,
  heightMm: null,
  batteryKwh: null,
  rangeKm: null,
  rangeStandard: "",
  seats: null,
  cargoM3: null,
  priceConfirmed: false,
  specificationsConfirmed: false,
  source: "",
});
function scrollVehicleSection(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  if (target instanceof HTMLDetailsElement) target.open = true;
  const scroller = target.closest("main.admin-theme-surface");
  if (!(scroller instanceof HTMLElement)) return;
  const bar = document.querySelector(".vehicle-editor-bar");
  const offset =
    id === "vehicle-workspace-title"
      ? 16
      : (bar?.getBoundingClientRect().height || 0) + 16;
  scroller.scrollTo({
    top:
      scroller.scrollTop +
      target.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top -
      offset,
    behavior: "smooth",
  });
}
export default function VehicleAdminWorkspace() {
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const [status, setStatus] = useState("");
  const [filter, setFilter] = useState({ search: "", status: "" });
  const [tab, setTab] = useState("catalogue");
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [rates, setRates] = useState<Rates>({ ngnPerRmb: 0, ngnPerCbm: 0 });
  const [planSettings, setPlanSettings] = useState<PlanSettings>(
    DEFAULT_PLAN_SETTINGS,
  );
  const [markup, setMarkup] = useState("10");
  const [electricShipping, setElectricShipping] = useState("");
  const [conventionalShipping, setConventionalShipping] = useState("");
  const [canEditPricing, setCanEditPricing] = useState(false);
  const [edit, setEdit] = useState<VehicleModel | null>(null);
  const [vehicleSearch, setVehicleSearch] = useState("");
  const [vehicleVisibility, setVehicleVisibility] = useState("all");
  const [dirty, setDirty] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [canEditCatalogue, setCanEditCatalogue] = useState(false);
  const [originalUpdatedAt, setOriginalUpdatedAt] = useState<string | null>(
    null,
  );
  const [originalSlug, setOriginalSlug] = useState<string | null>(null);
  const [orderId, setOrderId] = useState("");
  const order = orders.find((o) => o.id === orderId);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const responses = await Promise.all([
        fetch("/api/vehicles/catalogue"),
        fetch("/api/vehicles/orders"),
      ]);
      const [c, o] = await Promise.all(responses.map((r) => r.json()));
      if (responses.some((r) => !r.ok))
        throw new Error(c.message || o.message || "Unable to load vehicles.");
      setModels(c.models);
      setCanEditCatalogue(c.canEditCatalogue === true);
      setRates(c.rates);
      setPlanSettings(c.planSettings || DEFAULT_PLAN_SETTINGS);
      setMarkup(String(c.rates.markupPercent ?? 10));
      setElectricShipping(
        String(c.rates.electricNgnPerCbm ?? c.rates.ngnPerCbm),
      );
      setConventionalShipping(
        String(c.rates.conventionalNgnPerCbm ?? c.rates.ngnPerCbm),
      );
      setCanEditPricing(c.canEditPricing === true);
      setOrders(o.orders);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function action(url: string, body: unknown) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || "Unable to save.");
      setNotice("Saved successfully.");
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const updateVariant = (index: number, patch: Partial<VehicleSpec>) => {
    setDirty(true);
    setEdit((m) =>
      m
        ? {
            ...m,
            variants: m.variants.map((v, i) =>
              i === index ? { ...v, ...patch } : v,
            ),
          }
        : m,
    );
  };
  function leaveEditor() {
    if (dirty && !window.confirm("Discard unsaved vehicle changes?"))
      return false;
    setEdit(null);
    setDirty(false);
    setError("");
    scrollVehicleSection("vehicle-workspace-title");
    return true;
  }
  function switchTab(next: string) {
    if (edit && !leaveEditor()) return;
    setTab(next);
  }
  const visibleModels = models.filter(
    (model) =>
      `${model.name} ${model.category} ${model.powertrain}`
        .toLowerCase()
        .includes(vehicleSearch.trim().toLowerCase()) &&
      (vehicleVisibility === "all" ||
        model.published === (vehicleVisibility === "published")),
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const filteredOrders = orders.filter(
    (o) =>
      (!filter.status || o.status === filter.status) &&
      (!paymentFilter ||
        (paymentFilter === "plans"
          ? !!o.plan
          : paymentFilter === "review"
            ? [
                "CANCELLATION_REQUESTED",
                "REFUND_PENDING",
                "PAYMENT_REVIEW",
              ].includes(o.plan?.status || "")
            : paymentFilter === "overdue"
              ? !!o.plan?.terms &&
                o.plan.status === "ACTIVE" &&
                planSchedule(
                  o.plan.terms,
                  o.plan.activatedAt,
                  moneyMinor(String(o.invoice?.amountPaid || 0)),
                ).some(
                  (r) => !r.paid && r.dueAt && new Date(r.dueAt) < new Date(),
                )
              : o.plan?.status === paymentFilter)) &&
      `${o.id} ${o.vehicleName} ${o.customerName} ${o.email}`
        .toLowerCase()
        .includes(filter.search.toLowerCase().trim()),
  );
  return (
    <main className="va-workspace">
      <div className="va-heading">
        <div>
          <h1 id="vehicle-workspace-title">
            {tab === "orders"
              ? "Vehicle orders"
              : tab === "settings"
                ? "Vehicle settings"
                : "Vehicles"}
          </h1>
          <p>
            {tab === "orders"
              ? "Review enquiries, quotations, payments and shipments."
              : tab === "settings"
                ? "Manage shared shop copy, pricing and payment settings."
                : "Choose a vehicle to manage its photos, description, buying guide and specifications."}
          </p>
        </div>
        <div className="va-header-actions">
          <div className="va-count">
            {tab === "orders"
              ? `${filteredOrders.length} requests`
              : `${models.length} vehicles`}
          </div>
          <a
            href="https://sureimports.com/cars"
            target="_blank"
            rel="noreferrer"
            className="va-secondary"
          >
            Open storefront <ExternalLink size={16} />
          </a>
        </div>
      </div>
      {tab === "orders" && (
        <div className="va-stats">
          <div>
            <small>Requests loaded</small>
            <strong>{orders.length}</strong>
          </div>
          <div>
            <small>Awaiting quotation</small>
            <strong>
              {orders.filter((o) => o.status === "ENQUIRY").length}
            </strong>
          </div>
          <div>
            <small>Payments to review</small>
            <strong>
              {orders.reduce(
                (n, o) =>
                  n +
                  (o.invoice?.paymentClaims.filter(
                    (c) => c.status === "PENDING_CONFIRMATION",
                  ).length || 0),
                0,
              )}
            </strong>
          </div>
          <div>
            <small>Supplier price + {rates.markupPercent ?? 10}% markup</small>
            <strong>
              ₦{rates.ngnPerRmb}/RMB · ₦{rates.ngnPerUsd || 0}/USD
            </strong>
            <Link href="/dashboard/exchange-rates">
              Manage central rates ↗
            </Link>
          </div>
        </div>
      )}
      <div className="va-tabs" aria-label="Vehicle management">
        <button
          disabled={busy || uploadingPhotos}
          aria-pressed={tab === "catalogue"}
          onClick={() => switchTab("catalogue")}
        >
          Vehicles
        </button>
        <button
          disabled={busy || uploadingPhotos}
          aria-pressed={tab === "orders"}
          onClick={() => switchTab("orders")}
        >
          Orders & enquiries
        </button>
        <button
          disabled={busy || uploadingPhotos}
          aria-pressed={tab === "settings"}
          onClick={() => switchTab("settings")}
        >
          Storefront & settings
        </button>
      </div>
      {error && (
        <p className="va-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="va-notice" role="status">
          {notice}
        </p>
      )}
      {loading && <p>Loading vehicle workspace…</p>}
      {tab === "settings" && (
        <>
          <form
            className="va-panel"
            onSubmit={(event) => {
              event.preventDefault();
              void action("/api/vehicles/settings", {
                markupPercent: Number(markup),
                electricNgnPerCbm: Number(electricShipping),
                conventionalNgnPerCbm: Number(conventionalShipping),
              });
            }}
          >
            <h2>Vehicle pricing</h2>
            <p>
              Apply this markup to the supplier’s RMB or USD price before
              converting with the current system exchange rate. Shipping is
              calculated separately. Changes apply to catalogue estimates and
              new quotations; issued quotations and invoices keep their agreed
              prices.
            </p>
            <label htmlFor="vehicle-markup">
              Price markup (%)
              <input
                id="vehicle-markup"
                type="number"
                min="0"
                max="99999999.99"
                step="0.01"
                required
                value={markup}
                onChange={(event) => setMarkup(event.target.value)}
                disabled={busy || loading || !canEditPricing}
              />
            </label>
            <div className="va-fields">
              <label htmlFor="electric-vehicle-shipping">
                Electric vehicles — shipping and clearing (₦/CBM)
                <input
                  id="electric-vehicle-shipping"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={electricShipping}
                  onChange={(e) => setElectricShipping(e.target.value)}
                  disabled={busy || loading || !canEditPricing}
                />
                <small>
                  Battery-electric and range-extended electric vehicles.
                </small>
              </label>
              <label htmlFor="conventional-vehicle-shipping">
                Conventional cars — shipping and clearing (₦/CBM)
                <input
                  id="conventional-vehicle-shipping"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={conventionalShipping}
                  onChange={(e) => setConventionalShipping(e.target.value)}
                  disabled={busy || loading || !canEditPricing}
                />
                <small>
                  Petrol and diesel vehicles. Procurement shipping rates are
                  separate.
                </small>
              </label>
            </div>
            <p>
              Estimated shipping uses exterior length × width × height. Landed
              totals are estimates, subject to confirmation when ordering.
            </p>
            <button
              className="va-primary"
              type="submit"
              disabled={
                busy ||
                loading ||
                !canEditPricing ||
                markup === "" ||
                electricShipping === "" ||
                conventionalShipping === "" ||
                (Number(markup) === (rates.markupPercent ?? 10) &&
                  Number(electricShipping) ===
                    (rates.electricNgnPerCbm ?? rates.ngnPerCbm) &&
                  Number(conventionalShipping) ===
                    (rates.conventionalNgnPerCbm ?? rates.ngnPerCbm))
              }
            >
              Save vehicle pricing
            </button>
          </form>
          <VehiclePlanSettings
            settings={planSettings}
            busy={busy}
            canEdit={canEditPricing}
            action={action}
          />
          <details className="va-panel">
            <DisclosureSummary className="cursor-pointer font-semibold">
              Catalogue import
            </DisclosureSummary>
            <p>Import missing supplied models and their reference galleries.</p>
            <button
              type="button"
              className="si-button si-button-default si-button-outline"
              disabled={busy || !canEditCatalogue}
              onClick={() =>
                action("/api/vehicles/catalogue", { action: "import" })
              }
            >
              Import supplied vehicle catalogue
            </button>
          </details>
          <details className="va-panel">
            <DisclosureSummary className="cursor-pointer text-lg font-semibold">
              Shared storefront copy & FAQs
            </DisclosureSummary>
            <div className="mt-6">
              <CommerceEditor scope="cars" embedded />
            </div>
          </details>
        </>
      )}
      {tab === "catalogue" && (
        <>
          {!edit && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-4 py-4">
                <div className="flex min-w-0 flex-wrap gap-3">
                  <label className="flex w-full min-w-0 flex-col gap-2 text-sm font-medium sm:w-72">
                    Find a vehicle
                    <AdminSearchInput
                      showAction={false}
                      placeholder="Name, category or powertrain"
                      value={vehicleSearch}
                      onChange={(e) => setVehicleSearch(e.target.value)}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
                    Visibility
                    <select
                      className="block px-3 py-2.5"
                      value={vehicleVisibility}
                      onChange={(e) => setVehicleVisibility(e.target.value)}
                    >
                      <option value="all">All vehicles</option>
                      <option value="published">Published</option>
                      <option value="draft">Drafts</option>
                    </select>
                  </label>
                </div>
                <button
                  className="si-button si-button-default si-button-primary inline-flex items-center justify-center px-4 py-2"
                  disabled={loading || busy || !canEditCatalogue}
                  onClick={() => {
                    setOriginalSlug(null);
                    setOriginalUpdatedAt(null);
                    setDirty(false);
                    setError("");
                    setNotice("");
                    setEdit({
                      slug: "",
                      name: "",
                      category: "",
                      powertrain: "Electric",
                      description: "",
                      images: [],
                      youtubeUrls: [],
                      published: false,
                      variants: [freshVariant()],
                    });
                  }}
                >
                  Add vehicle
                </button>
              </div>
              <p className="mb-4 text-sm text-muted-foreground">
                {visibleModels.length} vehicles · Select a vehicle to edit all
                its content and photos.
              </p>
              <div className="grid min-w-0 gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {visibleModels.map((model) => (
                  <button
                    key={model.slug}
                    type="button"
                    data-si-card=""
                    className="min-w-0 overflow-hidden text-left transition-shadow hover:shadow-md"
                    onClick={() => {
                      setOriginalSlug(model.slug);
                      setOriginalUpdatedAt(
                        (model as VehicleModel & { updatedAt?: string })
                          .updatedAt || null,
                      );
                      setEdit(structuredClone(model));
                      setDirty(false);
                      setError("");
                      setNotice("");
                      document
                        .getElementById("vehicle-workspace-title")
                        ?.scrollIntoView({
                          block: "start",
                          behavior: "smooth",
                        });
                    }}
                  >
                    <VehiclePhoto
                      key={model.images[0] || model.slug}
                      src={model.images[0]}
                      name={model.name}
                      className="aspect-[16/10]"
                    />
                    <div className="space-y-3 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-muted-foreground">
                          {model.category}
                        </span>
                        <Badge
                          variant="outline"
                          style={
                            model.published
                              ? {
                                  color: "var(--si-success)",
                                  backgroundColor: "var(--si-success-soft)",
                                  borderColor: "var(--si-success)",
                                }
                              : undefined
                          }
                        >
                          {model.published ? "Published" : "Draft"}
                        </Badge>
                      </div>
                      <h2 className="text-lg font-semibold">{model.name}</h2>
                      <p className="text-sm text-muted-foreground">
                        {model.images.length} photos · {model.variants.length}{" "}
                        configurations
                      </p>
                      <span className="inline-block text-sm font-semibold text-primary">
                        Manage vehicle →
                      </span>
                    </div>
                  </button>
                ))}
              </div>
              {!loading && !visibleModels.length && (
                <div
                  data-si-card=""
                  className="p-8 text-center text-muted-foreground"
                >
                  No vehicles match your filters.
                </div>
              )}
            </>
          )}
          {edit && (
            <form
              className="va-panel vehicle-editor"
              onChangeCapture={() => setDirty(true)}
              onSubmit={async (e) => {
                e.preventDefault();
                const listingContent = new FormData(e.currentTarget).get(
                  "listingContent",
                );
                if (typeof listingContent !== "string" || !listingContent) {
                  setError("Wait for listing content to load before saving.");
                  return;
                }
                if (
                  await action("/api/vehicles/catalogue", {
                    model: edit,
                    originalSlug,
                    originalUpdatedAt,
                    listingContent: JSON.parse(listingContent),
                  })
                ) {
                  setEdit(null);
                  setDirty(false);
                }
              }}
            >
              <div className="vehicle-editor-bar sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-border bg-card py-4">
                <div className="flex min-w-0 flex-wrap items-center gap-4">
                  <button
                    type="button"
                    className="si-button si-button-default si-button-ghost inline-flex items-center justify-center px-3 py-2"
                    disabled={busy || uploadingPhotos}
                    onClick={() => leaveEditor()}
                  >
                    ← All vehicles
                  </button>
                  <div>
                    <h2>{edit.name || "New vehicle"}</h2>
                    <p className="text-sm text-muted-foreground">
                      {dirty
                        ? "Unsaved changes"
                        : "Photos, content and configurations"}{" "}
                      · {edit.published ? "Published" : "Draft"}
                    </p>
                  </div>
                </div>
                <button
                  type="submit"
                  className="si-button si-button-default si-button-primary inline-flex items-center justify-center px-4 py-2"
                  disabled={
                    busy || uploadingPhotos || loading || !canEditCatalogue
                  }
                >
                  {busy ? "Saving…" : "Save vehicle"}
                </button>
              </div>
              <nav
                className="vehicle-section-nav"
                aria-label="Vehicle editor sections"
              >
                {[
                  ["vehicle-photos", "Photos"],
                  ["vehicle-overview", "Overview"],
                  ["vehicle-buying", "Buying information"],
                  ["vehicle-configurations", "Configurations"],
                ].map(([id, text]) => (
                  <button
                    type="button"
                    key={id}
                    onClick={() => {
                      scrollVehicleSection(id);
                    }}
                  >
                    {text}
                  </button>
                ))}
              </nav>
              <fieldset
                disabled={busy || !canEditCatalogue}
                className="min-w-0 space-y-6"
              >
                <VehicleGalleryEditor
                  images={edit.images}
                  name={edit.name}
                  disabled={busy || !canEditCatalogue}
                  onUploadingChange={setUploadingPhotos}
                  onChange={(images) => {
                    setEdit((current) =>
                      current ? { ...current, images } : current,
                    );
                    setDirty(true);
                  }}
                />
                <section
                  id="vehicle-overview"
                  data-si-card=""
                  className="p-5 sm:p-6"
                >
                  <h3 className="text-lg font-semibold">Vehicle overview</h3>
                  <div className="va-fields">
                    <label>
                      Model name
                      <input
                        required
                        value={edit.name}
                        onChange={(e) =>
                          setEdit({ ...edit, name: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      URL slug
                      <input
                        required
                        pattern="[a-z0-9]+(-[a-z0-9]+)*"
                        readOnly={originalSlug !== null}
                        value={edit.slug}
                        onChange={(e) =>
                          setEdit({ ...edit, slug: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Category
                      <input
                        required
                        value={edit.category}
                        onChange={(e) =>
                          setEdit({ ...edit, category: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Powertrain
                      <select
                        value={edit.powertrain}
                        onChange={(e) =>
                          setEdit({ ...edit, powertrain: e.target.value })
                        }
                      >
                        {["Electric", "Hybrid", "Petrol", "Diesel"].map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    Description
                    <textarea
                      required
                      value={edit.description}
                      onChange={(e) =>
                        setEdit({ ...edit, description: e.target.value })
                      }
                    />
                  </label>
                  <details className="rounded-lg border border-border p-4">
                    <DisclosureSummary className="cursor-pointer font-semibold">
                      Product videos ({edit.youtubeUrls.length})
                    </DisclosureSummary>
                    <label>
                      YouTube or Cloudinary MP4 links · one per line
                      <textarea
                        value={edit.youtubeUrls.join("\n")}
                        onChange={(e) =>
                          setEdit({
                            ...edit,
                            youtubeUrls: e.target.value
                              .split("\n")
                              .filter(Boolean),
                          })
                        }
                      />
                    </label>
                  </details>
                  <label className="va-check">
                    <input
                      type="checkbox"
                      checked={edit.published}
                      onChange={(e) =>
                        setEdit({ ...edit, published: e.target.checked })
                      }
                    />
                    Publish this model in the storefront
                  </label>
                </section>
                <ListingContentFields
                  key={originalSlug ?? "new"}
                  kind="vehicle"
                  canEdit={canEditCatalogue}
                  id={edit.slug}
                  isNew={originalSlug === null}
                />
                <details
                  id="vehicle-configurations"
                  className="vehicle-configurations"
                  open={originalSlug === null}
                >
                  <DisclosureSummary className="cursor-pointer rounded-lg border border-border p-4 font-semibold">
                    Configurations & supplier specifications (
                    {edit.variants.length})
                  </DisclosureSummary>

                  {edit.variants.map((input, i) => {
                    const v = vehicleShippingVariant(input, edit.powertrain);
                    const reference = referenceVehiclePrice(v, rates);
                    let price = null;
                    try {
                      price = priceVehicle(v, rates);
                    } catch {
                      /* Invalid input stays unpriced until corrected. */
                    }
                    return (
                      <fieldset key={v.id} className="va-variant">
                        <legend>{v.name}</legend>
                        <label>
                          Configuration name
                          <input
                            required
                            value={v.name}
                            onChange={(e) =>
                              updateVariant(i, { name: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Supplier price currency
                          <select
                            value={v.priceCurrency || "RMB"}
                            onChange={(e) =>
                              updateVariant(i, {
                                priceCurrency: e.target.value as "RMB" | "USD",
                                priceConfirmed: false,
                                referenceOnly: false,
                              })
                            }
                          >
                            <option value="RMB">RMB (Chinese yuan)</option>
                            <option value="USD">USD (US dollar)</option>
                          </select>
                        </label>
                        {v.priceCurrency === "USD" && (
                          <>
                            <label>
                              Supplier price (USD)
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={v.manufacturerUsd ?? ""}
                                onChange={(e) =>
                                  updateVariant(i, {
                                    manufacturerUsd:
                                      e.target.value === ""
                                        ? null
                                        : Number(e.target.value),
                                  })
                                }
                              />
                            </label>
                            <label className="va-check">
                              <input
                                type="checkbox"
                                checked={v.referenceOnly || false}
                                onChange={(e) =>
                                  updateVariant(i, {
                                    referenceOnly: e.target.checked,
                                    manufacturerUsdMax: e.target.checked
                                      ? v.manufacturerUsdMax
                                      : null,
                                    priceConfirmed: false,
                                  })
                                }
                              />
                              Indicative supplier range — exact trim price
                              pending
                            </label>
                            {v.referenceOnly && (
                              <label>
                                Upper supplier price (USD)
                                <input
                                  type="number"
                                  min={v.manufacturerUsd || 0.01}
                                  step="0.01"
                                  value={v.manufacturerUsdMax ?? ""}
                                  onChange={(e) =>
                                    updateVariant(i, {
                                      manufacturerUsdMax:
                                        e.target.value === ""
                                          ? null
                                          : Number(e.target.value),
                                    })
                                  }
                                />
                              </label>
                            )}
                          </>
                        )}
                        <div className="va-fields">
                          {(
                            [
                              ["manufacturerRmb", "Supplier price (RMB)"],
                              ["lengthMm", "Exterior length (mm)"],
                              ["widthMm", "Exterior width (mm)"],
                              ["heightMm", "Exterior height (mm)"],
                              ["batteryKwh", "Battery (kWh)"],
                              ["rangeKm", "Stated range (km)"],
                              ["seats", "Seats"],
                              ["cargoM3", "Interior cargo capacity (m³)"],
                            ] as const
                          )
                            .filter(
                              ([key]) =>
                                key !== "manufacturerRmb" ||
                                v.priceCurrency !== "USD",
                            )
                            .map(([key, label]) => (
                              <label key={key}>
                                {label}
                                <input
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  value={v[key] ?? ""}
                                  onChange={(e) =>
                                    updateVariant(i, {
                                      [key]:
                                        e.target.value === ""
                                          ? null
                                          : Number(e.target.value),
                                    })
                                  }
                                />
                              </label>
                            ))}
                          <label>
                            Range test standard
                            <input
                              value={v.rangeStandard}
                              onChange={(e) =>
                                updateVariant(i, {
                                  rangeStandard: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            Supplier source / price reference
                            <input
                              value={v.source}
                              onChange={(e) =>
                                updateVariant(i, { source: e.target.value })
                              }
                            />
                          </label>
                        </div>
                        <div className="va-fields">
                          <label>
                            Dimension reference URL
                            <input
                              type="url"
                              value={v.dimensionsSource || ""}
                              onChange={(e) =>
                                updateVariant(i, {
                                  dimensionsSource: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            Dimension / model-year note
                            <textarea
                              value={v.dimensionsNote || ""}
                              onChange={(e) =>
                                updateVariant(i, {
                                  dimensionsNote: e.target.value,
                                })
                              }
                            />
                          </label>
                        </div>
                        <details className="rounded-lg border border-border p-4">
                          <DisclosureSummary className="cursor-pointer font-semibold">
                            Configuration pricing
                          </DisclosureSummary>
                          <p className="text-sm text-muted-foreground">
                            Use the shared vehicle rates, or set the agreed
                            rates for this configuration. Existing order
                            quotations keep their saved prices.
                          </p>
                          <div className="va-fields">
                            <label>
                              Shipping category
                              <select
                                value={v.shippingClass}
                                disabled={!canEditPricing}
                                onChange={(e) =>
                                  updateVariant(i, {
                                    shippingClass: e.target.value as
                                      | "electric"
                                      | "conventional",
                                  })
                                }
                              >
                                <option value="electric">
                                  Electric / range-extended electric
                                </option>
                                <option value="conventional">
                                  Conventional petrol / diesel
                                </option>
                              </select>
                            </label>
                            <label>
                              Agreed shipping and clearing estimate (₦ per
                              vehicle)
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={v.shippingEstimateNgn ?? ""}
                                placeholder="Use exterior volume × category rate"
                                disabled={!canEditPricing}
                                onChange={(e) =>
                                  updateVariant(i, {
                                    shippingEstimateNgn:
                                      e.target.value === ""
                                        ? undefined
                                        : Number(e.target.value),
                                  })
                                }
                              />
                              <small>
                                Leave blank to use the shared category rate. An
                                agreed amount replaces the CBM estimate; it is
                                not added twice.
                              </small>
                            </label>
                          </div>
                          <label className="va-check">
                            <input
                              type="checkbox"
                              checked={!!v.pricingRates}
                              disabled={!canEditPricing}
                              onChange={(e) =>
                                updateVariant(i, {
                                  pricingRates: e.target.checked
                                    ? {
                                        markupPercent:
                                          rates.markupPercent ?? 10,
                                        ngnPerRmb: rates.ngnPerRmb,
                                        ngnPerCbm:
                                          vehiclePricingRates(v, rates)?.ngnPerCbm ?? rates.ngnPerCbm,
                                        ...(rates.ngnPerUsd
                                          ? { ngnPerUsd: rates.ngnPerUsd }
                                          : {}),
                                      }
                                    : undefined,
                                })
                              }
                            />
                            Use rates specific to this configuration
                          </label>
                          {v.pricingRates && (
                            <div className="va-fields">
                              {(
                                [
                                  ["markupPercent", "Vehicle markup (%)"],
                                  ["ngnPerRmb", "Naira per RMB"],
                                  [
                                    "ngnPerCbm",
                                    "Shipping and clearing per CBM (₦)",
                                  ],
                                  ...(v.priceCurrency === "USD"
                                    ? [["ngnPerUsd", "Naira per USD"]]
                                    : []),
                                ] as [keyof Rates, string][]
                              ).map(([key, label]) => (
                                <label key={key}>
                                  {label}
                                  <input
                                    type="number"
                                    min={key === "markupPercent" ? 0 : 0.01}
                                    step="0.01"
                                    disabled={!canEditPricing}
                                    value={v.pricingRates?.[key] ?? ""}
                                    onChange={(e) =>
                                      updateVariant(i, {
                                        pricingRates: {
                                          ...v.pricingRates!,
                                          [key]:
                                            e.target.value === ""
                                              ? 0
                                              : Number(e.target.value),
                                        },
                                      })
                                    }
                                  />
                                </label>
                              ))}
                            </div>
                          )}
                        </details>
                        <details className="rounded-lg border border-border p-4">
                          <DisclosureSummary className="cursor-pointer font-semibold">
                            Optional extras ({v.optionals?.length || 0})
                          </DisclosureSummary>
                          <p className="text-sm text-muted-foreground">
                            Add extras available for this configuration.
                            Customers choose them individually; nothing is
                            included by default. Prices use this configuration’s
                            markup and exchange rate, per vehicle.
                          </p>
                          {(v.optionals || []).map((o, oi) => {
                            const change = (patch: Partial<typeof o>) =>
                              updateVariant(i, {
                                optionals: v.optionals!.map((item, j) =>
                                  j === oi ? { ...item, ...patch } : item,
                                ),
                              });
                            const extraPrice = vehicleOptionalPrice(
                              o,
                              v,
                              rates,
                            );
                            return (
                              <fieldset
                                key={o.id}
                                className="mt-4 rounded-lg border border-border p-4"
                                disabled={!canEditPricing}
                              >
                                <legend className="px-2 font-semibold">
                                  {o.name || "New optional extra"}
                                </legend>
                                <div className="va-fields">
                                  <label>
                                    Extra name
                                    <input
                                      maxLength={160}
                                      value={o.name}
                                      onChange={(e) =>
                                        change({ name: e.target.value })
                                      }
                                    />
                                  </label>
                                  <label>
                                    Supplier currency
                                    <select
                                      value={o.currency}
                                      onChange={(e) =>
                                        change({
                                          currency: e.target.value as
                                            | "RMB"
                                            | "USD",
                                        })
                                      }
                                    >
                                      <option value="RMB">RMB</option>
                                      <option value="USD">USD</option>
                                    </select>
                                  </label>
                                  <label>
                                    Supplier price per vehicle
                                    <input
                                      type="number"
                                      min="0.01"
                                      step="0.01"
                                      value={o.supplierPrice ?? ""}
                                      onChange={(e) =>
                                        change({
                                          supplierPrice: e.target.value
                                            ? Number(e.target.value)
                                            : null,
                                          priceConfirmed: e.target.value
                                            ? o.priceConfirmed
                                            : false,
                                        })
                                      }
                                    />
                                  </label>
                                  <label>
                                    Customer description
                                    <textarea
                                      maxLength={500}
                                      value={o.description || ""}
                                      onChange={(e) =>
                                        change({ description: e.target.value })
                                      }
                                    />
                                  </label>
                                </div>
                                <label className="va-check">
                                  <input
                                    type="checkbox"
                                    checked={o.priceConfirmed}
                                    onChange={(e) =>
                                      change({
                                        priceConfirmed: e.target.checked,
                                      })
                                    }
                                  />
                                  Price confirmed and available to select
                                </label>
                                <p className="va-price-preview">
                                  {extraPrice === null
                                    ? "Price on request · customers cannot select this extra yet"
                                    : `Customer price: + ${naira(extraPrice)} per vehicle`}
                                </p>
                                <button
                                  type="button"
                                  className="va-secondary"
                                  onClick={() =>
                                    updateVariant(i, {
                                      optionals: v.optionals!.filter(
                                        (_, j) => j !== oi,
                                      ),
                                    })
                                  }
                                >
                                  Remove extra
                                </button>
                              </fieldset>
                            );
                          })}
                          <button
                            type="button"
                            className="va-secondary mt-4"
                            disabled={
                              !canEditPricing ||
                              (v.optionals?.length || 0) >= 30
                            }
                            onClick={() =>
                              updateVariant(i, {
                                optionals: [
                                  ...(v.optionals || []),
                                  {
                                    id: "extra-" + crypto.randomUUID(),
                                    name: "",
                                    description: "",
                                    supplierPrice: null,
                                    currency: "RMB",
                                    priceConfirmed: false,
                                  },
                                ],
                              })
                            }
                          >
                            Add optional extra
                          </button>
                        </details>
                        <label className="va-check">
                          <input
                            type="checkbox"
                            checked={v.priceConfirmed}
                            disabled={v.referenceOnly === true}
                            onChange={(e) =>
                              updateVariant(i, {
                                priceConfirmed: e.target.checked,
                              })
                            }
                          />
                          Exact supplier price confirmed
                        </label>
                        <label className="va-check">
                          <input
                            type="checkbox"
                            checked={v.specificationsConfirmed}
                            onChange={(e) =>
                              updateVariant(i, {
                                specificationsConfirmed: e.target.checked,
                              })
                            }
                          />
                          Configuration and exterior dimensions confirmed
                        </label>
                        <p className="va-price-preview">
                          {price
                            ? `${price.cbm.toFixed(3)} CBM · Vehicle ${naira(price.vehicleNgn)} + shipping ${naira(price.shippingNgn)} = ${naira(price.totalNgn)} estimated landed`
                            : reference
                              ? `Indicative vehicle: ${naira(reference.minNgn)} – ${naira(reference.maxNgn)}. Shipping: ${reference.shippingNgn == null ? "pending dimensions/rate" : naira(reference.shippingNgn)}. Confirm an exact configuration before invoicing.`
                              : "Complete the supplier price, exterior dimensions and central rates to calculate a price."}
                        </p>
                      </fieldset>
                    );
                  })}
                  <div className="va-toolbar">
                    <button
                      className="va-secondary"
                      type="button"
                      onClick={() =>
                        setEdit({
                          ...edit,
                          variants: [...edit.variants, freshVariant()],
                        })
                      }
                    >
                      Add configuration
                    </button>
                  </div>
                </details>
              </fieldset>
            </form>
          )}
        </>
      )}
      {tab === "orders" && (
        <>
          <form
            className="va-filters"
            onSubmit={(e) => {
              e.preventDefault();
              setFilter({ search, status });
              setOrderId("");
            }}
          >
            <label className="va-search">
              <span className="sr-only">Search vehicle requests</span>

              <AdminSearchInput
                showAction={false}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer, vehicle or reference…"
              />
            </label>
            <label>
              <span className="sr-only">Filter by order stage</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">All stages</option>
                {Object.entries(STAGE_LABELS)
                  .filter(
                    ([key]) => key !== "UPDATE" && !key.startsWith("PLAN_"),
                  )
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Filter payment plans</span>
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
              >
                <option value="">All payment methods</option>
                <option value="plans">Pay Small Small</option>
                <option value="ACCEPTED">Awaiting deposit</option>
                <option value="ACTIVE">Active plans</option>
                <option value="overdue">Overdue instalments</option>
                <option value="review">Finance review / refunds</option>
                <option value="COMPLETED">Fully funded plans</option>
              </select>
            </label>
            <AdminSearchButton type="submit">
              <Search size={16} />
              Search
            </AdminSearchButton>
          </form>
          <div className="va-toolbar">
            <p>
              {filteredOrders.length} request
              {filteredOrders.length === 1 ? "" : "s"}
            </p>
            <button
              type="button"
              className="va-secondary"
              onClick={() => void load()}
              disabled={loading || busy}
            >
              <RefreshCcw size={16} className={loading ? "animate-spin" : ""} />
              Sync
            </button>
          </div>
          <div className="va-orders-layout" data-selected={!!order}>
            <div className="va-order-list">
              {!loading && !filteredOrders.length && (
                <div className="va-empty">
                  <Package size={48} />
                  <h2>No vehicle requests found</h2>
                  <p>
                    {filter.search || filter.status
                      ? "Try another search or choose all stages."
                      : "Customer vehicle requests will appear here."}
                  </p>
                </div>
              )}
              {filteredOrders.map((o) => (
                <button
                  key={o.id}
                  aria-pressed={o.id === orderId}
                  onClick={() => setOrderId(o.id)}
                >
                  <small>
                    {STAGE_LABELS[o.status] || o.status}
                    {o.plan ? " · Pay Small Small" : ""}
                  </small>
                  <strong>{o.vehicleName}</strong>
                  <span>
                    {o.customerName} · {o.quantity} vehicle(s)
                  </span>
                  <span>{new Date(o.createdAt).toLocaleDateString()}</span>
                </button>
              ))}
            </div>
            {order && (
              <div>
                {order.plan && (
                  <VehiclePlanAdmin
                    plan={order.plan}
                    paid={String(order.invoice?.amountPaid || 0)}
                    busy={busy}
                    canEdit={canEditPricing}
                    action={action}
                  />
                )}
                <section className="va-panel">
                  <p className="va-kicker">{order.id}</p>
                  <h2>{order.vehicleName}</h2>
                  <p>
                    {order.customerName} · {order.email} · {order.phone}
                  </p>
                  <p>{order.quantity} vehicle(s) · Arrival: Lagos</p>
                  {order.notes && <p>Customer note: {order.notes}</p>}
                  {requestedVehicleOptionals(order.selectedOptions).length >
                    0 && (
                    <div className="va-notice">
                      <strong>Requested optional extras</strong>
                      <ul>
                        {requestedVehicleOptionals(order.selectedOptions).map(
                          (o) => (
                            <li key={o.id}>
                              {o.name} · {order.quantity} vehicle(s)
                            </li>
                          ),
                        )}
                      </ul>
                    </div>
                  )}
                  {order.status === "ENQUIRY" && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        void action(`/api/vehicles/orders/${order.id}`, {
                          action: "quote",
                          ...Object.fromEntries(f),
                        });
                      }}
                    >
                      <h3>
                        Issue a Naira quotation
                        {order.plan ? " · Pay Small Small" : ""}
                      </h3>
                      {order.plan && (
                        <>
                          <p>
                            Includes a {planSettings.feePercent}% fee and{" "}
                            {planSettings.depositPercent}% deposit, payable
                            within {planSettings.durationDays} days. Procurement
                            starts after full payment.
                          </p>
                          <label className="va-check">
                            <input
                              type="checkbox"
                              name="priceRiskConfirmed"
                              required
                            />
                            I confirm supplier availability and approve this
                            fixed landed price including currency and
                            supplier-price exposure for the full payment period.
                          </label>
                        </>
                      )}
                      <p>
                        Uses confirmed catalogue prices and current central
                        rates. Values are frozen on this order.
                      </p>
                      <label>
                        Estimated delivery window
                        <input
                          name="eta"
                          required
                          placeholder="e.g. 8–12 weeks after payment confirmation"
                        />
                      </label>
                      <label>
                        Validity (hours)
                        <input
                          type="number"
                          name="validityHours"
                          min="1"
                          max="168"
                          defaultValue="24"
                          required
                        />
                      </label>
                      <label>
                        Confirmed configuration, availability, warranty and
                        delivery terms
                        <textarea
                          name="notes"
                          required
                          placeholder="Confirm the supplied vehicle, colour, charging equipment, support and delivery arrangements."
                        />
                      </label>
                      <button className="va-primary" disabled={busy}>
                        Issue quotation & invoice
                      </button>
                    </form>
                  )}
                  {order.invoice && (
                    <div>
                      <h3>Invoice {order.invoice.invoiceNumber}</h3>
                      <p>
                        Total: {naira(Number(order.invoice.grandTotal))} ·
                        Balance: {naira(Number(order.invoice.balanceDue))}
                      </p>
                      {order.invoice.paymentClaims.map((c) => (
                        <div className="va-payment" key={c.pidClaim}>
                          <strong>
                            {naira(Number(c.claimedAmount))} ·{" "}
                            {c.status.replaceAll("_", " ")}
                          </strong>
                          <p>Bank reference: {c.paymentReference}</p>
                          <p>{c.note}</p>
                          {order.proofs.find(
                            (p) => p.claimId === c.pidClaim,
                          ) && (
                            <a
                              href={`/api/vehicles/proofs/${order.proofs.find((p) => p.claimId === c.pidClaim)!.id}`}
                            >
                              Download private payment proof ↗
                            </a>
                          )}
                          {order.plan && c.status === "APPROVED" && (
                            <div>
                              {order.reversals?.find(
                                (r) => r.claimId === c.pidClaim,
                              )?.status === "CONFIRMED" ? (
                                <p>
                                  Bank credit reversed. The original receipt
                                  remains in the audit history.
                                </p>
                              ) : (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    const f = new FormData(e.currentTarget);
                                    const pending =
                                      order.reversals?.find(
                                        (r) => r.claimId === c.pidClaim,
                                      )?.status === "REQUESTED";
                                    void action(
                                      `/api/vehicles/orders/${order.id}/reversal`,
                                      {
                                        action: pending ? "confirm" : "request",
                                        claimId: c.pidClaim,
                                        reason: f.get("reason"),
                                        reference: f.get("reference"),
                                        bankReversalConfirmed:
                                          f.get("confirmed") === "on",
                                      },
                                    );
                                  }}
                                >
                                  {order.reversals?.find(
                                    (r) => r.claimId === c.pidClaim,
                                  )?.status === "REQUESTED" ? (
                                    <>
                                      <p>
                                        A different finance reviewer must
                                        confirm this reversal.
                                      </p>
                                      <label>
                                        Actual bank reversal reference
                                        <input
                                          name="reference"
                                          required
                                          minLength={6}
                                          maxLength={191}
                                        />
                                      </label>
                                      <label className="va-check">
                                        <input
                                          type="checkbox"
                                          name="confirmed"
                                          required
                                        />
                                        I independently verified the bank
                                        reversal.
                                      </label>
                                      <button
                                        className="va-secondary"
                                        disabled={busy || !canEditPricing}
                                      >
                                        Confirm bank reversal
                                      </button>
                                    </>
                                  ) : (
                                    <details>
                                      <DisclosureSummary>
                                        Correct a reversed bank credit
                                      </DisclosureSummary>
                                      <label>
                                        Reason for reversal
                                        <textarea
                                          name="reason"
                                          required
                                          maxLength={2000}
                                        />
                                      </label>
                                      <button
                                        className="va-secondary"
                                        disabled={busy || !canEditPricing}
                                      >
                                        Request second-reviewer verification
                                      </button>
                                    </details>
                                  )}
                                </form>
                              )}
                            </div>
                          )}
                          {c.status === "PENDING_CONFIRMATION" && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const form = new FormData(e.currentTarget);
                                const decision = (
                                  e.nativeEvent as SubmitEvent
                                ).submitter?.getAttribute("value");
                                void action(
                                  `/api/invoicing/payment-claims/${c.pidClaim}/${decision}`,
                                  {
                                    reviewNote: form.get("reviewNote"),
                                    bankCreditConfirmed:
                                      form.get("bankCreditConfirmed") === "on",
                                    bankReference: form.get("bankReference"),
                                    receivedAmount: form.get("receivedAmount"),
                                    creditedAt: form.get("creditedAt")
                                      ? new Date(
                                          String(form.get("creditedAt")),
                                        ).toISOString()
                                      : null,
                                  },
                                );
                              }}
                            >
                              <label>
                                Review note / rejection reason
                                <input name="reviewNote" maxLength={2000} />
                              </label>
                              <label>
                                Actual bank credit amount (NGN)
                                <input
                                  name="receivedAmount"
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  required
                                />
                              </label>
                              <label>
                                Actual bank transaction identifier
                                <input
                                  name="bankReference"
                                  minLength={6}
                                  maxLength={150}
                                  required
                                />
                              </label>
                              <label>
                                Bank credit date/time (your device timezone)
                                <input
                                  name="creditedAt"
                                  type="datetime-local"
                                  required
                                />
                              </label>
                              <label className="va-check">
                                <input
                                  type="checkbox"
                                  name="bankCreditConfirmed"
                                  required
                                />
                                I have checked this payment against the bank
                                statement.
                              </label>
                              <div className="va-toolbar">
                                <button
                                  className="va-primary"
                                  disabled={busy}
                                  value="approve"
                                >
                                  Confirm bank credit
                                </button>
                                <button
                                  className="va-secondary"
                                  disabled={busy}
                                  value="reject"
                                  formNoValidate
                                >
                                  Reject with reason
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
                <section className="va-panel">
                  {["ENQUIRY", "QUOTED"].includes(order.status) &&
                    (!order.plan ||
                      ["OFFERED", "ACCEPTED"].includes(order.plan.status)) && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          const actionName = (
                            e.nativeEvent as SubmitEvent
                          ).submitter?.getAttribute("value");
                          void action(`/api/vehicles/orders/${order.id}`, {
                            action: actionName,
                            message: f.get("message"),
                          });
                        }}
                      >
                        <h2>Quotation management</h2>
                        <label>
                          Reason / confirmation of unchanged price and
                          availability
                          <textarea name="message" required maxLength={2000} />
                        </label>
                        <div className="va-toolbar">
                          {order.status === "QUOTED" && (
                            <button
                              value="extend"
                              className="va-secondary"
                              disabled={busy}
                            >
                              Extend original quote by 24 hours
                            </button>
                          )}
                          {!order.plan && (
                            <button
                              value="cancel"
                              className="va-secondary"
                              disabled={busy}
                            >
                              Cancel unpaid request
                            </button>
                          )}
                        </div>
                        <p>
                          Received or pending payments must be reconciled before
                          cancellation. Extending a quote keeps its original
                          price.
                        </p>
                      </form>
                    )}
                  <h2>Customer updates</h2>
                  {!["DELIVERED", "CANCELLED"].includes(order.status) && (
                    <form
                      key={order.id + order.status}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void action(`/api/vehicles/orders/${order.id}`, {
                          action: "update",
                          ...Object.fromEntries(new FormData(e.currentTarget)),
                        });
                      }}
                    >
                      <label>
                        Stage
                        <select name="status" defaultValue={order.status}>
                          <option value={order.status}>
                            Keep current stage — {STAGE_LABELS[order.status]}
                          </option>
                          {VEHICLE_STAGES[
                            VEHICLE_STAGES.indexOf(
                              order.status as (typeof VEHICLE_STAGES)[number],
                            ) + 1
                          ] &&
                            VEHICLE_STAGES.includes(
                              order.status as (typeof VEHICLE_STAGES)[number],
                            ) && (
                              <option
                                value={
                                  VEHICLE_STAGES[
                                    VEHICLE_STAGES.indexOf(
                                      order.status as (typeof VEHICLE_STAGES)[number],
                                    ) + 1
                                  ]
                                }
                              >
                                {
                                  STAGE_LABELS[
                                    VEHICLE_STAGES[
                                      VEHICLE_STAGES.indexOf(
                                        order.status as (typeof VEHICLE_STAGES)[number],
                                      ) + 1
                                    ]
                                  ]
                                }
                              </option>
                            )}
                        </select>
                      </label>
                      <label>
                        Delivery estimate
                        <input name="eta" defaultValue={order.eta || ""} />
                      </label>
                      <label>
                        Customer-visible update
                        <textarea name="message" required maxLength={4000} />
                      </label>
                      <button disabled={busy} className="va-primary">
                        Publish update & notify customer
                      </button>
                    </form>
                  )}
                  <div
                    key={order.id}
                    className="va-update-history"
                    role="region"
                    aria-label="Customer update history"
                    tabIndex={0}
                  >
                    {order.events.map((ev) => (
                      <article className="va-event" key={ev.id}>
                        <small>{new Date(ev.createdAt).toLocaleString()}</small>
                        <h3>{STAGE_LABELS[ev.type] || ev.type}</h3>
                        <p>{ev.message}</p>
                        <div>
                          {ev.notifications.map((n) => (
                            <p key={n.id} className="va-delivery">
                              {n.channel}: {n.status} · {n.attempts} attempts
                              {n.lastError ? ` — ${n.lastError}` : ""}
                            </p>
                          ))}
                        </div>
                      </article>
                    ))}
                  </div>
                  <button
                    disabled={busy}
                    className="va-secondary"
                    onClick={() =>
                      action(`/api/vehicles/orders/${order.id}`, {
                        action: "retry",
                      })
                    }
                  >
                    Retry failed notifications
                  </button>
                </section>
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}
