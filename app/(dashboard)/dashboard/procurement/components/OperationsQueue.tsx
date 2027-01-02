"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PackageCheck, Wallet, ArrowRight, X } from "lucide-react";
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import OperationsPanel from "./OperationsPanel";
type Order = {
  pidOrder: string;
  orderNumber: number;
  state: string;
  claimedAt: string | null;
  budgetState: string | null;
  fundingState: string | null;
  warehouseState: string | null;
  buyerName: string | null;
};
export default function OperationsQueue({
  role,
}: {
  role: "warehouse" | "funding";
}) {
  const params = useSearchParams(),
    [orders, setOrders] = useState<Order[] | null>(null),
    [q, setQ] = useState(params.get("q") || ""),
    [stage, setStage] = useState("active"),
    [error, setError] = useState(""),
    [selected, setSelected] = useState<string | null>(params.get("pidOrder")),
    [cursor, setCursor] = useState(0),
    [next, setNext] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch(
          `/api/procurement/operations?${new URLSearchParams({ q, stage, before: String(cursor) })}`,
          { cache: "no-store" },
        ),
        d = await r.json();
      if (!r.ok) throw Error(d.message);
      setOrders(d.orders);
      setNext(d.nextBefore);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load operations.");
    }
  }, [q, stage, cursor]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 250),
      i = window.setInterval(() => {
        if (document.visibilityState === "visible") void load();
      }, 15000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(i);
    };
  }, [load]);
  useEffect(() => {
    const query = params.get("q");
    if (query !== null) setQ(query);
    const id = params.get("pidOrder");
    if (id) setSelected(id);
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
      <section data-si-card className="p-5 sm:p-6">
        <div className="flex items-center gap-3 text-primary">
          {role === "warehouse" ? (
            <PackageCheck size={24} />
          ) : (
            <Wallet size={24} />
          )}
          <p className="text-xs font-semibold uppercase tracking-wider">
            {role === "warehouse" ? "Warehouse Manager" : "Buyer Funding"}
          </p>
        </div>
        <h2 className="mt-3 text-xl font-semibold">
          {role === "warehouse"
            ? "Receive, check and measure"
            : "Approved budgets and RMB funding"}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          {role === "warehouse"
            ? "Compare supplier deliveries with the ordered products. Confirm receipts, billable measurements and any extra charges to move completed orders to shipping."
            : "Review the approved costing and record funds already sent or received back. Customer payments remain separate."}
        </p>
      </section>
      <div className="flex flex-wrap gap-2">
        {[
          ["active", "Active orders"],
          ["verified", "Warehouse verified"],
        ].map(([id, label]) => (
          <button
            key={id}
            aria-pressed={stage === id}
            className={`si-button si-button-default px-4 py-2 ${stage === id ? "si-button-primary" : "si-button-outline border border-border"}`}
            onClick={() => {
              setStage(id);
              setCursor(0);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="max-w-xl">
        <AdminSearchInput
          value={q}
          showAction={false}
          onChange={(e) => {
            setQ(e.target.value);
            setCursor(0);
          }}
          placeholder="Search by order number or reference"
          maxLength={80}
        />
      </div>
      {error ? (
        <div data-si-notice="error" role="alert">
          {error}
        </div>
      ) : !orders ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading order operations…
        </p>
      ) : orders.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {orders.map((o) => (
            <button
              data-si-card
              key={o.pidOrder}
              className="p-5 text-left hover:bg-muted/30"
              onClick={() => setSelected(o.pidOrder)}
            >
              <div className="flex justify-between gap-3">
                <h3 className="text-lg font-semibold">
                  Order #{o.orderNumber}
                </h3>
                <ArrowRight size={19} />
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                Buyer: {o.buyerName || "Not recorded"}
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs capitalize">
                {[
                  o.budgetState || "Draft",
                  o.fundingState || "Awaiting budget",
                  o.warehouseState || "Awaiting goods",
                ].map((s, i) => (
                  <span key={i} className="rounded-full bg-muted px-2.5 py-1.5">
                    {s.toLowerCase().replaceAll("_", " ")}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>
      ) : (
        <section data-si-card className="px-5 py-12 text-center">
          <h3 className="font-semibold">No matching orders</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Claimed orders will appear here for operational processing.
          </p>
        </section>
      )}
      <div className="flex gap-2">
        {!!cursor && (
          <button
            className="si-button si-button-default si-button-outline border border-border px-4"
            onClick={() => setCursor(0)}
          >
            Back to latest
          </button>
        )}
        {next && (
          <button
            className="si-button si-button-default si-button-outline border border-border px-4"
            onClick={() => setCursor(next)}
          >
            Older orders
          </button>
        )}
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="operations-order-title"
        onCancel={() => setSelected(null)}
        onClick={(e) => {
          if (e.target === dialog.current) setSelected(null);
        }}
        className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-5xl overflow-y-auto rounded-2xl bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50"
      >
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-background p-4">
          <h2 id="operations-order-title" className="font-semibold">
            Order operations
          </h2>
          <button
            className="si-button si-button-icon si-button-outline border border-border inline-flex items-center justify-center"
            aria-label="Close order operations"
            onClick={() => setSelected(null)}
          >
            <X size={19} />
          </button>
        </header>
        <div className="p-4 sm:p-6">
          {selected && (
            <OperationsPanel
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
