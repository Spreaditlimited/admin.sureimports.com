"use client";
import { adminButtons } from "@/lib/ui/admin-buttons";
import { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Truck } from "lucide-react";
import ShopFezPanel from "../../store-sales/components/ShopFezPanel";
type Delivery = {
  orderId: string;
  relatedReference: string | null;
  kind: string;
  createdAt: string;
  status?: string;
  trackingId?: string | null;
  providerStatus?: string | null;
};
const labels: Record<string, string> = {
  QUOTE_QUEUED: "Quote requested",
  QUOTING: "Fetching quote",
  QUOTED: "Quote ready",
  BOOK_QUEUED: "Booking requested",
  BOOKING: "Confirming booking",
  BOOKED: "Booked",
  UNCERTAIN: "Check with Fez",
  FAILED: "Needs review",
  CANCELLED: "Quote cancelled",
};
export default function DeliveryWorkspace() {
  const [rows, setRows] = useState<Delivery[]>([]),
    [selected, setSelected] = useState<Delivery | null>(null),
    [canCreate, setCanCreate] = useState(false),
    [related, setRelated] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const r = await fetch("/api/deliveries", { cache: "no-store" }),
      d = await r.json();
    if (!r.ok) throw Error(d.message || "Could not load deliveries.");
    setRows(d.deliveries);
    setCanCreate(d.canCreate);
  }, []);
  useEffect(() => {
    void load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [load]);
  async function create() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/deliveries", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ relatedReference: related }),
        }),
        d = await r.json();
      if (!r.ok) throw Error(d.message || "Could not create a delivery draft.");
      await load();
      setSelected({
        orderId: d.reference,
        kind: "GENERAL",
        relatedReference: related,
        createdAt: new Date().toISOString(),
      });
      setRelated("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Delivery operations
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Deliveries
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Book Fez for shop orders, other orders and standalone parcels. Check
            both addresses, review the quote and approve the courier charge
            before booking.
          </p>
        </div>
        <button
          className={adminButtons.outline}
          onClick={() => void load().catch((e) => setError(e.message))}
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </header>
      {error && (
        <p role="alert" data-si-notice="error">
          {error}
        </p>
      )}
      {canCreate && (
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <h2 className="text-base font-semibold">Arrange a delivery</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            For an existing shop order, book from that order so its phone IMEIs
            and arrival status can be checked. For other orders or a standalone
            parcel, start here.
          </p>
          <div className="mt-4 flex max-w-2xl flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex-1 space-y-1.5 text-sm">
              <span>Related order or reference (optional)</span>
              <input
                value={related}
                maxLength={191}
                onChange={(e) => setRelated(e.target.value)}
                placeholder="e.g. procurement order or Victoria Island test"
                className="w-full rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={create}
              className={adminButtons.primary}
            >
              <Plus className="h-4 w-4" />
              {busy ? "Creating draft…" : "New delivery"}
            </button>
          </div>
        </section>
      )}
      {selected && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">
                {selected.relatedReference ||
                  (selected.kind === "STORE"
                    ? "Shop order delivery"
                    : "Delivery details")}
              </h2>
              <p className="mt-1 break-all text-xs font-normal text-muted-foreground">
                {selected.orderId}
              </p>
            </div>
            <button
              type="button"
              className={adminButtons.link}
              onClick={() => setSelected(null)}
            >
              Close details
            </button>
          </div>
          <ShopFezPanel
            key={selected.orderId}
            orderId={selected.orderId}
            status={selected.kind === "GENERAL" ? "GENERAL" : ""}
          />
        </section>
      )}
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Recent deliveries</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Most recent 50 delivery records you can access
        </p>
        {loading ? (
          <p role="status" className="py-8 text-sm text-muted-foreground">
            Loading deliveries…
          </p>
        ) : !rows.length ? (
          <div className="py-10 text-center">
            <Truck className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">
              Your delivery drafts and bookings will appear here.
            </p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-border">
            {rows.map((r) => (
              <button
                key={r.orderId}
                onClick={() => {
                  setSelected(r);
                  setError("");
                }}
                className={
                  adminButtons.row +
                  " flex w-full flex-col gap-2 py-4 text-left sm:flex-row sm:items-center sm:justify-between"
                }
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium">
                    {r.relatedReference ||
                      (r.kind === "STORE"
                        ? "Shop order"
                        : "Standalone delivery")}
                  </span>
                  <span className="mt-1 block break-all text-xs text-muted-foreground">
                    {r.orderId}
                  </span>
                  {r.trackingId && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Tracking: {r.trackingId}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-sm font-normal text-muted-foreground">
                  {r.providerStatus ||
                    labels[r.status || ""] ||
                    "Draft · no shipment booked"}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
