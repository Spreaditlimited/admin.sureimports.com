"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { shopStatusLabel } from "@/lib/shop/order-status";
import { getShippingOnlyStatusLabel } from "@/lib/shippingOnlyStatus";
import { FileText, Truck, Check } from "lucide-react";
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import { adminButtons } from "@/lib/ui/admin-buttons";
type Order = {
  id: string;
  label: string | null;
  customer: string | null;
  status: string | null;
};
const types = {
  SHIPPING_ONLY: "Shipping only",
  PROCUREMENT: "Procurement",
  STORE: "Shop order",
};
export default function DeliveryBookingStart({
  busy,
  onDirect,
  onOrder,
}: {
  busy: boolean;
  onDirect: (label: string) => Promise<void>;
  onOrder: (type: string, id: string, label: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<"DIRECT" | "ORDER">("DIRECT"),
    [reference, setReference] = useState(""),
    [type, setType] = useState("SHIPPING_ONLY"),
    [query, setQuery] = useState(""),
    [rows, setRows] = useState<Order[]>([]),
    [selected, setSelected] = useState<Order | null>(null),
    [searching, setSearching] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (mode !== "ORDER" || query.trim().length < 2) {
      setRows([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    setError("");
    const timer = setTimeout(() => {
      void fetch(
        "/api/deliveries/orders?" +
          new URLSearchParams({ type, q: query.trim() }),
        { cache: "no-store", signal: controller.signal },
      )
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok) throw Error(data.message || "Could not search orders.");
          setRows(data.orders);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [mode, type, query]);
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div>
        <h2 className="text-base font-semibold">What are we delivering?</h2>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
          Choose how to start. You will review the addresses and parcel details
          before requesting a quote.
        </p>
      </div>
      <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
        {(["DIRECT", "ORDER"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            disabled={busy}
            onClick={() => {
              setMode(value);
              setError("");
            }}
            className={cn(
              adminButtons.outline,
              "justify-start gap-3 px-4 py-4 text-left",
              mode === value ? "bg-muted" : "",
            )}
          >
            {value === "DIRECT" ? (
              <Truck className="h-5 w-5 shrink-0 text-primary" />
            ) : (
              <FileText className="h-5 w-5 shrink-0 text-primary" />
            )}
            <span>
              <span className="block font-semibold">
                {value === "DIRECT" ? "Direct delivery" : "Existing order"}
              </span>
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                {value === "DIRECT"
                  ? "Enter the recipient and parcel details."
                  : "Shipping only, procurement or shop."}
              </span>
            </span>
            {mode === value && (
              <Check
                className="ml-auto h-4 w-4 shrink-0 text-primary"
                aria-hidden="true"
              />
            )}
          </button>
        ))}
      </div>
      {mode === "DIRECT" ? (
        <form
          className="flex max-w-3xl flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void onDirect(reference);
          }}
        >
          <label className="flex-1 space-y-1.5 text-sm">
            <span>Internal reference (optional)</span>
            <input
              maxLength={191}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="A name or note to help your team identify this parcel"
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <button className={adminButtons.primary} disabled={busy}>
            {busy ? "Preparing…" : "Enter delivery details"}
          </button>
        </form>
      ) : (
        <div className="max-w-3xl space-y-3">
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <label className="space-y-1.5 text-sm">
              <span>Order type</span>
              <select
                className="w-full rounded-lg border border-border bg-background px-3 py-2"
                value={type}
                onChange={(e) => {
                  setType(e.target.value);
                  setError("");
                  setQuery("");
                  setRows([]);
                  setSelected(null);
                }}
              >
                {Object.entries(types).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              <span>Find an order</span>
              <AdminSearchInput
                compact
                showAction={false}
                maxLength={80}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected(null);
                }}
                placeholder="Order reference, customer name or item"
                aria-label="Find an order for delivery"
              />
            </label>
          </div>
          {error && (
            <p role="alert" data-si-notice="error">
              {error}
            </p>
          )}
          <div aria-live="polite" className="text-xs text-muted-foreground">
            {searching
              ? "Searching orders…"
              : query.trim().length < 2
                ? "Enter at least two characters to find an order."
                : !rows.length && !error
                  ? "No matching orders found."
                  : ""}
          </div>
          {!!rows.length && (
            <div className="max-h-64 overflow-auto rounded-lg border border-border divide-y divide-border">
              {rows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  aria-pressed={selected?.id === row.id}
                  className={
                    adminButtons.row +
                    " block w-full px-3 py-3 text-left " +
                    (selected?.id === row.id ? "bg-muted" : "")
                  }
                  onClick={() => setSelected(row)}
                >
                  <span className="block text-sm font-semibold">
                    {row.label || row.id}
                  </span>
                  <span className="mt-1 block text-xs font-normal text-muted-foreground">
                    {row.id}
                    {row.customer ? " · " + row.customer : ""}
                    {row.status
                      ? " · " +
                        (type === "STORE"
                          ? shopStatusLabel(row.status)
                          : type === "SHIPPING_ONLY"
                            ? getShippingOnlyStatusLabel(row.status)
                            : row.status.replace(/-/g, " "))
                      : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
          {selected && (
            <button
              type="button"
              className={adminButtons.primary}
              disabled={busy}
              onClick={() =>
                void onOrder(type, selected.id, selected.label || selected.id)
              }
            >
              {busy ? "Preparing…" : "Use this order"}
            </button>
          )}
          <p className="text-xs leading-5 text-muted-foreground">
            Review the saved recipient details before requesting a quote.
            Confirm the packed weight, contents and declared value for this
            parcel.
          </p>
        </div>
      )}
    </section>
  );
}
