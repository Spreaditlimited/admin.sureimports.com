"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Package,
  ArrowRight,
  X,
  RefreshCw,
  UserRound,
  ClipboardCheck,
} from "lucide-react";
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import PurchasingPanel from "./PurchasingPanel";
type Order = {
  pidOrder: string;
  orderNumber: number;
  state: string;
  productCount: number;
  reviewerName: string;
  approvedAt: string;
  status: string;
};
type Queue = {
  orders: Order[];
  available: number;
  active: number;
  limit: number;
};
export default function BuyerOrders() {
  const params = useSearchParams();
  const [view, setView] = useState("available"),
    [query, setQuery] = useState(params.get("q") || ""),
    [data, setData] = useState<Queue | null>(null),
    [error, setError] = useState(""),
    [selected, setSelected] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const r = await fetch(
          `/api/procurement/buying?${new URLSearchParams({ view, q: query })}`,
          { cache: "no-store", signal },
        );
        const d = await r.json();
        if (!r.ok) throw Error(d.message || "Unable to load approved orders.");
        setData(d);
        setError("");
      } catch (e) {
        if (!signal?.aborted)
          setError(e instanceof Error ? e.message : "Unable to load orders.");
      }
    },
    [view, query],
  );
  useEffect(() => {
    const controller = new AbortController();
    const t = window.setTimeout(() => void load(controller.signal), 250);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(controller.signal);
    }, 15000);
    return () => {
      controller.abort();
      window.clearTimeout(t);
      window.clearInterval(id);
    };
  }, [load]);
  useEffect(() => {
    const id = params.get("pidOrder");
    if (id) setSelected(id);
    const q = params.get("q");
    if (q !== null) setQuery(q);
  }, [params]);
  useEffect(() => {
    if (selected) {
      dialog.current?.showModal();
      const old = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = old;
      };
    }
    dialog.current?.close();
  }, [selected]);
  return (
    <div className="space-y-5">
      <section
        data-si-card
        className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
      >
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Buyer
          </p>
          <h2 className="mt-1 text-xl font-semibold">Your purchasing queue</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            Claim an approved order, purchase its products and keep the reviewer
            updated here.
          </p>
          <p className="mt-2 max-w-xl text-xs leading-5 text-muted-foreground">The Super Admin can change your active-order limit at any time. Your current limit is shown beside your active orders.</p>
        </div>
        <div className="shrink-0 rounded-xl bg-primary/10 px-5 py-4">
          <p className="flex items-center gap-2 text-sm font-medium text-primary">
            <ClipboardCheck size={17} />
            Your active orders
          </p>
          <p className="mt-1 text-2xl font-semibold">
            {data ? `${data.active} / ${data.limit}` : "—"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Warehouse verification frees a slot.
          </p>
        </div>
      </section>
      <div
        className="flex flex-wrap items-center gap-2"
        aria-label="Purchasing views"
      >
        {[
          ["available", "Available to claim", data?.available],
          ["mine", "My active orders", data?.active],
        ].map(([id, title, count]) => (
          <button
            key={id}
            onClick={() => {
              setView(String(id));
              setData(null);
            }}
            aria-pressed={view === id}
            className={`si-button si-button-default inline-flex items-center gap-2 px-4 py-2 ${view === id ? "si-button-primary" : "si-button-outline border border-border"}`}
          >
            {title}
            <span className="rounded-full bg-current/10 px-2 text-xs">
              {count ?? "—"}
            </span>
          </button>
        ))}
        <button
          className="si-button si-button-icon si-button-outline border border-border ml-auto inline-flex items-center justify-center"
          aria-label="Refresh purchasing orders"
          onClick={() => void load()}
        >
          <RefreshCw size={17} />
        </button>
      </div>
      <div className="max-w-xl">
        <AdminSearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={80}
          placeholder="Search by order number or reference"
          showAction={false}
        />
      </div>
      {error ? (
        <div data-si-notice="error" role="alert">
          {error}
        </div>
      ) : !data ? (
        <p className="py-8 text-sm text-muted-foreground" role="status">
          Loading approved orders…
        </p>
      ) : !data.orders.length ? (
        <section data-si-card className="px-5 py-14 text-center">
          <Package className="mx-auto mb-4 text-primary" size={30} />
          <h3 className="font-semibold">
            {query
              ? "No matching orders"
              : view === "mine"
                ? "No active purchasing orders"
                : "You’re up to date"}
          </h3>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            {query
              ? "Try the order number or its full reference."
              : view === "mine"
                ? "Choose an available order to start purchasing."
                : "We’ll email you when another order is approved."}
          </p>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.orders.map((o) => (
            <button
              key={o.pidOrder}
              onClick={() => setSelected(o.pidOrder)}
              data-si-card
              className="group p-5 text-left transition hover:bg-muted/30"
            >
              <div className="flex justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-primary">
                    {o.state === "OPEN"
                      ? "Available to claim"
                      : o.status === "on-hold"
                        ? "On hold · slot retained"
                        : "Assigned to you"}
                  </p>
                  <h3 className="mt-1 text-xl font-semibold">
                    Order #{o.orderNumber}
                  </h3>
                </div>
                <ArrowRight
                  size={20}
                  className="text-muted-foreground transition group-hover:translate-x-1"
                />
              </div>
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <Package size={15} />
                  {o.productCount} product{o.productCount === 1 ? "" : "s"}
                </span>
                <span className="inline-flex items-center gap-2">
                  <UserRound size={15} />
                  {o.reviewerName}
                </span>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Approved{" "}
                {new Date(o.approvedAt).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                })}
              </p>
            </button>
          ))}
        </div>
      )}
      <dialog
        ref={dialog}
        onCancel={() => setSelected(null)}
        onClick={(e) => {
          if (e.target === dialog.current) setSelected(null);
        }}
        className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-6xl overflow-y-auto rounded-2xl bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50"
        aria-labelledby="buyer-order-title"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-background p-4">
          <h2 id="buyer-order-title" className="text-base font-semibold">
            Order purchasing
          </h2>
          <button
            className="si-button si-button-icon si-button-outline border border-border inline-flex items-center justify-center"
            aria-label="Close purchasing details"
            onClick={() => setSelected(null)}
          >
            <X size={19} />
          </button>
        </div>
        <div className="p-4 sm:p-6">
          {selected && (
            <PurchasingPanel
              key={selected}
              pidOrder={selected}
              onChange={() => void load()}
            />
          )}
        </div>
      </dialog>
    </div>
  );
}
