"use client";

import { DisclosureSummary, DisclosureIndicator } from '@/components/ui/disclosure';
import FezTrackingDetails from "./FezTrackingDetails";
import DeliveryProgress from "@/components/deliveries/DeliveryProgress";
export type DeliveryPanelSummary = {
  orderId: string;
  kind: string;
  relatedReference: string | null;
  sourceType: string | null;
  recipientName: string | null;
  destination: string | null;
  description: string | null;
  status: string | null;
  providerStatus: string | null;
  trackingId: string | null;
  quoteExpiresAt: string | null;
  quoteTotalMinor: number | null;
};
import { adminButtons } from "@/lib/ui/admin-buttons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Truck, RefreshCw, PackageCheck } from "lucide-react";
import { nigeriaStates } from "@/lib/fez/states";
import type { FezContact } from "@/lib/fez/protocol";
type Job = {
  id: string;
  status: string;
  reference: string;
  input: {
    pickup: FezContact;
    recipient: FezContact;
    weightKg: number;
    valueMinor: number;
    description: string;
    instructions: string;
  };
  quoteTotalMinor: number | null;
  quoteExpiresAt: string | null;
  trackingId: string | null;
  trackingUrl: string | null;
  notificationEmail: string | null;
  notification: {
    status: string;
    sentAt: string | null;
    lastError: string | null;
  } | null;
  providerStatus: string | null;
  lastError: string | null;
  attemptedAt: string | null;
};
type Data = {
  orderId: string;
  kind?: string;
  relatedReference?: string | null;
  source?: {
    type: string;
    id: string;
    status: string;
    ready: boolean;
    reason: string;
  } | null;
  items: { productName: string; quantity: string; status?: string }[];
  recipient: FezContact;
  valueNaira: string;
  description?: string;
  bookingEnabled: boolean;
  canEdit: boolean;
  canBook: boolean;
  jobs: Job[];
  configuration?: {
    available?: boolean;
    environment?: string;
    credentialsConfigured?: boolean;
    pickup?: FezContact;
    bookingEnabled?: boolean;
  };
};
const empty: FezContact = {
  name: "",
  phone: "",
  email: "",
  address: "",
  city: "",
  state: "",
};
const field =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground";
const button = adminButtons.outline;
const labels: Record<string, string> = {
  QUOTE_QUEUED: "Quote requested",
  QUOTING: "Fetching quote",
  QUOTED: "Quote ready",
  BOOK_QUEUED: "Booking requested",
  BOOKING: "Waiting for Fez confirmation",
  BOOKED: "Booking confirmed",
  UNCERTAIN: "Check booking with Fez",
  FAILED: "Needs review",
  CANCELLED: "Unbooked request cancelled",
};
const money = (n: number) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" }).format(
    n / 100,
  );
function ContactFields({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: FezContact;
  onChange: (v: FezContact) => void;
  disabled: boolean;
}) {
  return (
    <fieldset
      disabled={disabled}
      className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6"
    >
      <legend className="px-1 text-sm font-medium">{label}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            ["name", "Contact name"],
            ["phone", "Phone number"],
            [
              "email",
              label !== "Pickup from"
                ? "Email for tracking updates"
                : "Email address (optional)",
            ],
            ["city", "City"],
          ] as const
        ).map(([key, title]) => (
          <label key={key} className="block space-y-1 text-sm">
            <span>{title}</span>
            <input
              className={field}
              type={
                key === "email" ? "email" : key === "phone" ? "tel" : "text"
              }
              maxLength={key === "email" ? 254 : key === "phone" ? 30 : 200}
              value={value[key]}
              onChange={(e) => onChange({ ...value, [key]: e.target.value })}
            />
          </label>
        ))}
        <label className="block space-y-1 text-sm sm:col-span-2">
          <span>Street address and landmark</span>
          <textarea
            rows={2}
            maxLength={700}
            className={field}
            value={value.address}
            onChange={(e) => onChange({ ...value, address: e.target.value })}
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span>State</span>
          <select
            className={field}
            value={value.state}
            onChange={(e) => onChange({ ...value, state: e.target.value })}
          >
            <option value="">Choose state</option>
            {nigeriaStates.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  );
}
export default function ShopFezPanel({
  orderId,
  status,
  initialOpen = false,
  workspace = false,
  onSummary,
}: {
  orderId: string;
  status: string;
  initialOpen?: boolean;
  workspace?: boolean;
  onSummary?: (summary: DeliveryPanelSummary) => void;
}) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [open, setOpen] = useState(initialOpen || workspace),
    [pickup, setPickup] = useState(empty),
    [recipient, setRecipient] = useState(empty),
    [weight, setWeight] = useState(""),
    [value, setValue] = useState(""),
    [description, setDescription] = useState(""),
    [instructions, setInstructions] = useState(""),
    [confirm, setConfirm] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const quoteExpired = (j: Job) =>
    j.status === "QUOTED" &&
    (!j.quoteExpiresAt || new Date(j.quoteExpiresAt).getTime() <= now);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const key = useRef(""),
    initialised = useRef(false),
    endpoint = "/api/deliveries/request";
  const load = useCallback(
    async (configuration = false) => {
      const r = await fetch(
        endpoint +
          "?" +
          new URLSearchParams({
            orderId,
            ...(configuration ? { configuration: "1" } : {}),
          }),
        { cache: "no-store" },
      );
      const d = await r.json();
      if (!r.ok) throw Error(d.message || "Could not load delivery details.");
      setData((old) => ({
        ...d,
        configuration: d.configuration || old?.configuration,
      }));
      if (!initialised.current) {
        setRecipient({ ...empty, ...d.recipient });
        setValue(d.valueNaira);
        setDescription(
          (
            d.description ||
            d.items
              .map(
                (i: { productName: string; quantity: string }) =>
                  i.quantity + " × " + i.productName,
              )
              .join("; ")
          ).slice(0, 300),
        );
        setPickup({ ...empty, ...d.configuration?.pickup });
        initialised.current = true;
      }
      return d;
    },
    [orderId],
  );
  useEffect(() => {
    let active = true;
    void load(true).catch((e) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [load]);
  const pending = !!data?.jobs.some((j) =>
    ["QUOTE_QUEUED", "QUOTING", "BOOK_QUEUED", "BOOKING"].includes(j.status),
  );
  useEffect(() => {
    if (!pending) return;
    let n = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (++n > 24) {
        clearInterval(timer);
        return;
      }
      void load().catch((e) => setError(e.message));
    }, 5000);
    return () => clearInterval(timer);
  }, [pending, load]);
  const acting = useRef(false);
  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderId, action, ...extra }),
      });
      const d = await r.json();
      if (!r.ok)
        throw Error(d.message || "Could not save the delivery request.");
      setConfirm(false);
      if (action === "cancel") key.current = "";
      await load();
    } catch (e) {
      setError((e as Error).message);
      setNow(Date.now());
    } finally {
      acting.current = false;
      setBusy(false);
    }
  }
  const active = data?.jobs.find((j) => j.status !== "CANCELLED"),
    canPrepare =
      ((data?.kind === "GENERAL" || status === "GENERAL") &&
        (!data?.source || data.source.ready)) ||
      (data?.kind === "STORE"
        ? data.items.every((i) => i.status === "DELIVERED")
        : status === "DELIVERED");
  useEffect(() => {
    if (!data || !onSummary) return;
    const current = data.jobs.find((job) => job.status !== "CANCELLED");
    const contact = current?.input.recipient || data.recipient;
    onSummary({
      orderId: data.orderId,
      kind: data.kind || "GENERAL",
      relatedReference: data.relatedReference || null,
      sourceType: data.source?.type || (data.kind === "STORE" ? "STORE" : null),
      recipientName: contact.name || null,
      destination:
        [contact.city, contact.state].filter(Boolean).join(", ") || null,
      description: current?.input.description || data.description || null,
      status: current?.status || null,
      providerStatus: current?.providerStatus || null,
      trackingId: current?.trackingId || null,
      quoteExpiresAt: current?.quoteExpiresAt || null,
      quoteTotalMinor: current?.quoteTotalMinor ?? null,
    });
  }, [data, onSummary]);
  const tracking = (job: Job) =>
    job.trackingUrl ? (
      <FezTrackingDetails
        trackingUrl={job.trackingUrl}
        notificationEmail={
          job.notificationEmail || job.input.recipient.email || ""
        }
        notification={job.notification}
        canEdit={!!data?.canEdit}
        busy={busy}
        onEmail={(email) =>
          act("email", { jobId: job.id, email, confirmedEmail: true })
        }
      />
    ) : null;
  async function refreshDetails() {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setError("");
    try {
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      acting.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className={
        workspace
          ? "space-y-6"
          : "space-y-4 rounded-xl border border-border bg-card p-4"
      }
    >
      {!workspace && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <Truck className="h-4 w-4 text-primary" />
              Fez delivery
            </h3>
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
              Arrange delivery from your Nigeria pickup address to the customer.
              A quote does not create a shipment.
            </p>
          </div>
          <button
            type="button"
            className={button}
            disabled={busy}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open
              ? "Hide details"
              : active
                ? "View delivery"
                : "Arrange delivery"}
            <DisclosureIndicator expanded={open} />
          </button>
        </div>
      )}
      {workspace && data && (
        <DeliveryProgress
          record={active || {}}
          now={now}
          quoteTotalMinor={active?.quoteTotalMinor}
          busy={busy}
          onRefresh={() => void refreshDetails()}
        />
      )}
      {data?.source && (
        <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
          <p className="font-medium">
            {data.source.type === "PROCUREMENT"
              ? "Procurement order"
              : "Shipping request"}{" "}
            · {data.source.id}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Fez delivery is linked to this order. Its international tracking
            details remain separate.
          </p>
          {!data.source.ready && (
            <p className="mt-2 text-sm">{data.source.reason}</p>
          )}
        </div>
      )}
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" data-si-notice="error">
          {error}
        </p>
      )}
      {!open && active && (
        <p className="text-sm text-muted-foreground">
          {active.providerStatus || labels[active.status] || active.status}
          {active.trackingId ? " · " + active.trackingId : ""}
        </p>
      )}
      {open &&
        (!data ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading delivery details…
          </p>
        ) : (
          <div className="space-y-4">
            {!data.bookingEnabled && active?.status !== "BOOKED" && (
              <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm leading-6 text-muted-foreground">
                Live booking is disabled. You can prepare a parcel and request a
                quote.
              </p>
            )}
            {workspace && active?.trackingUrl && (
              <section aria-label="Customer tracking and updates">
                {tracking(active)}
              </section>
            )}
            {data.jobs
              .filter((j) => j.status !== "CANCELLED")
              .map((j) => (
                <article
                  key={j.id}
                  className={
                    workspace
                      ? "space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-6"
                      : "space-y-3 rounded-lg border border-border p-4"
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      {workspace
                        ? "Addresses & parcel"
                        : quoteExpired(j)
                          ? "Quote expired"
                          : j.providerStatus || labels[j.status] || j.status}
                    </h3>
                    {!workspace && j.quoteTotalMinor !== null && (
                      <p className="text-lg font-semibold tabular-nums">
                        {money(j.quoteTotalMinor)}
                      </p>
                    )}
                  </div>
                  <p className="break-all text-xs text-muted-foreground">
                    Reference: {j.reference}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(
                      [
                        ["Pickup", j.input.pickup],
                        ["Deliver to", j.input.recipient],
                      ] as const
                    ).map(([label, c]) => (
                      <div
                        key={label}
                        className="rounded-lg bg-muted/30 p-3 text-sm"
                      >
                        <p className="font-medium">{label}</p>
                        <p className="mt-1">
                          {c.name} · {c.phone}
                        </p>
                        <p className="mt-1 break-words text-muted-foreground">
                          {c.address}, {c.city}, {c.state}
                        </p>
                      </div>
                    ))}
                  </div>
                  <dl className="grid gap-4 rounded-xl bg-muted/30 p-4 text-sm sm:grid-cols-[1.5fr_0.7fr_1fr]">
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Parcel contents
                      </dt>
                      <dd className="mt-1 font-medium">
                        {j.input.description}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Packed weight
                      </dt>
                      <dd className="mt-1 font-medium">
                        {j.input.weightKg} kg
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Declared value
                      </dt>
                      <dd className="mt-1 font-medium">
                        {money(j.input.valueMinor)}
                      </dd>
                    </div>
                  </dl>
                  {j.trackingId && (
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <PackageCheck className="h-4 w-4 text-primary" />
                      <span className="font-medium">
                        Tracking: {j.trackingId}
                      </span>
                      <span className="text-muted-foreground">
                        {j.providerStatus}
                      </span>
                    </p>
                  )}
                  {!workspace && tracking(j)}
                  {j.status === "UNCERTAIN" && (
                    <p data-si-notice="warning" className="text-sm">
                      Fez may have received this booking. Check the existing
                      reference; do not create another shipment.
                    </p>
                  )}
                  {j.lastError && (
                    <p className="text-sm text-muted-foreground">
                      {j.lastError === "FEZ_PRICE_INCREASED_REVIEW_REQUIRED"
                        ? "Fez’s price increased. Cancel this unbooked quote and request a new one."
                        : j.lastError === "FEZ_DELIVERED_ORDER_REVIEW_REQUIRED"
                          ? "Fez confirmed delivery, but the order or phone records changed after booking. Review the linked order before marking it Delivered."
                          : j.lastError === "FEZ_ORDER_REVIEW_REQUIRED"
                            ? "The order or phone identifiers changed. Review them before requesting a new quote."
                            : "The last carrier request needs review. Refresh its status or contact the team before retrying."}
                    </p>
                  )}
                  {j.status === "QUOTED" && (
                    <p className="text-xs text-muted-foreground">
                      Quote expires{" "}
                      {j.quoteExpiresAt
                        ? new Date(j.quoteExpiresAt).toLocaleString("en-GB", {
                            timeZone: "Africa/Lagos",
                          }) + " WAT"
                        : "soon"}
                      .
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {[
                      "BOOKED",
                      "UNCERTAIN",
                      "QUOTE_QUEUED",
                      "BOOK_QUEUED",
                    ].includes(j.status) &&
                      data.canEdit && (
                        <button
                          type="button"
                          className={button}
                          disabled={busy}
                          onClick={() => void act("refresh", { jobId: j.id })}
                        >
                          <RefreshCw className="h-4 w-4" />
                          Check Fez status
                        </button>
                      )}
                    {["QUOTED", "FAILED", "QUOTE_QUEUED"].includes(j.status) &&
                      !j.attemptedAt &&
                      data.canEdit && (
                        <button
                          type="button"
                          className={button}
                          disabled={busy}
                          onClick={() => void act("cancel", { jobId: j.id })}
                        >
                          Cancel unbooked request
                        </button>
                      )}
                  </div>
                  {quoteExpired(j) && (
                    <div data-si-notice="warning" className="space-y-3 text-sm">
                      <p>
                        This quote has expired. Request a fresh price, then
                        approve the new charge. No shipment has been booked.
                      </p>
                      {data.canEdit && !j.attemptedAt && !j.trackingId && (
                        <button
                          type="button"
                          className={adminButtons.primary}
                          disabled={busy || !canPrepare}
                          onClick={() => void act("requote", { jobId: j.id })}
                        >
                          {busy
                            ? "Requesting fresh quote…"
                            : "Get a fresh Fez quote"}
                        </button>
                      )}
                    </div>
                  )}
                  {j.status === "QUOTED" && !data.canBook && (
                    <p className="text-sm text-muted-foreground">
                      Deliveries or Dashboard &amp; Payments management access
                      is required to approve the courier charge.
                    </p>
                  )}
                  {j.status === "QUOTED" &&
                    !quoteExpired(j) &&
                    data.canBook && (
                      <div className="space-y-3 border-t border-border pt-3">
                        <label className="flex items-start gap-2 text-sm leading-6">
                          <input
                            type="checkbox"
                            className="mt-1.5 h-4 w-4 shrink-0 accent-primary"
                            checked={confirm}
                            onChange={(e) => setConfirm(e.target.checked)}
                          />
                          <span>
                            I have checked both addresses and the complete
                            parcel. I approve the Fez charge of{" "}
                            {money(j.quoteTotalMinor || 0)} to the Sure Imports
                            account.
                          </span>
                        </label>
                        <button
                          type="button"
                          className={adminButtons.primary}
                          disabled={
                            busy ||
                            !confirm ||
                            !data.bookingEnabled ||
                            !canPrepare
                          }
                          onClick={() =>
                            void act("book", {
                              jobId: j.id,
                              authoriseCharge: true,
                              confirmedParcel: true,
                              authorizedTotalMinor: j.quoteTotalMinor,
                            })
                          }
                        >
                          {busy
                            ? "Requesting booking…"
                            : "Approve charge & book delivery"}
                        </button>
                      </div>
                    )}
                </article>
              ))}
            {!active && (
              <>
                <p className="text-sm text-muted-foreground">
                  {data.kind === "GENERAL"
                    ? "Review the sender, recipient and complete packed parcel before requesting a quote."
                    : "This booking covers every product in this order. Enter the weight of the complete packed parcel. Phone IMEIs must be saved before booking."}
                </p>
                {!canPrepare && (
                  <p className="text-sm text-muted-foreground">
                    {data.source?.reason ||
                      "Mark the products Arrived before requesting delivery."}
                  </p>
                )}
                <div className="grid gap-5 xl:grid-cols-2">
                  <ContactFields
                    label="Pickup from"
                    value={pickup}
                    onChange={setPickup}
                    disabled={busy || !data.canEdit || !canPrepare}
                  />
                  <ContactFields
                    label="Customer delivery details"
                    value={recipient}
                    onChange={setRecipient}
                    disabled={busy || !data.canEdit || !canPrepare}
                  />
                </div>
                <fieldset
                  disabled={busy || !data.canEdit || !canPrepare}
                  className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2 sm:p-6"
                >
                  <legend className="px-1 text-sm font-semibold">
                    Parcel details
                  </legend>
                  <label className="block space-y-1 text-sm">
                    <span>Packed billable weight (kg)</span>
                    <input
                      className={field}
                      inputMode="numeric"
                      maxLength={4}
                      placeholder="Whole kg, rounded up"
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1 text-sm">
                    <span>Declared parcel value (₦)</span>
                    <input
                      className={field}
                      inputMode="decimal"
                      maxLength={16}
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1 text-sm sm:col-span-2">
                    <span>Parcel contents</span>
                    <textarea
                      className={field}
                      rows={2}
                      maxLength={300}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1 text-sm sm:col-span-2">
                    <span>Delivery instructions (optional)</span>
                    <textarea
                      className={field}
                      rows={2}
                      maxLength={500}
                      value={instructions}
                      onChange={(e) => setInstructions(e.target.value)}
                    />
                  </label>
                </fieldset>
                <button
                  type="button"
                  className={adminButtons.primary}
                  disabled={busy || !canPrepare || !data.canEdit}
                  onClick={() => {
                    if (!key.current) key.current = crypto.randomUUID();
                    void act("quote", {
                      requestKey: key.current,
                      parcel: {
                        pickup,
                        recipient,
                        weightKg: Number(weight),
                        valueNaira: value,
                        description,
                        instructions,
                      },
                    });
                  }}
                >
                  {busy ? "Requesting quote…" : "Get Fez delivery quote"}
                </button>
              </>
            )}
            {data.jobs.some((j) => j.status === "CANCELLED") && (
              <details className="rounded-lg border border-border p-3">
                <DisclosureSummary className="cursor-pointer text-sm font-medium">
                  Previous unbooked requests
                </DisclosureSummary>
                <div className="mt-3 space-y-3">
                  {data.jobs
                    .filter((j) => j.status === "CANCELLED")
                    .map((j) => (
                      <div key={j.id} className="text-xs text-muted-foreground">
                        <p>
                          Cancelled
                          {j.quoteTotalMinor !== null
                            ? " · " + money(j.quoteTotalMinor)
                            : ""}
                        </p>
                        <p className="mt-1 break-all">{j.reference}</p>
                      </div>
                    ))}
                </div>
              </details>
            )}
            <p className="text-xs leading-5 text-muted-foreground">
              Standalone deliveries show Fez’s reported status. When Fez
              confirms delivery, the linked order is updated automatically.
              Booking alone does not mark an order delivered or change customer
              payments. Carrier cancellations must be arranged with Fez.
            </p>
          </div>
        ))}
    </section>
  );
}
