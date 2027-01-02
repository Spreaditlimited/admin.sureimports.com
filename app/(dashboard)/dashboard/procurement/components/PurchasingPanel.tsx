"use client";
import { useWarehouseConfirmation } from "@/components/warehouse/useWarehouseConfirmation";
import { procurementConfirmation } from "@/lib/procurement/confirmation";
import OperationsPanel from "./OperationsPanel";
import ClaimBadge from "./ClaimBadge";
import { useCallback, useEffect, useState, useRef } from "react";
import {
  PackageCheck,
  Send,
  Clock3,
  ShieldCheck,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
const button =
  "si-button si-button-default si-button-outline border border-border inline-flex items-center justify-center px-4 py-2";
const primary =
  "si-button si-button-default si-button-primary inline-flex items-center justify-center px-4 py-2";
type Detail = {
  purchasing: {
    pidOrder: string;
    orderNumber: number;
    state: string;
    buyerId: string | null;
    buyerName: string | null;
    revision: number;
    orderStatus: string;
    productCurrency: string | null;
    reviewerName: string;
    claimedAt: string | null;
  };
  products: {
    pidProduct: string;
    productName: string;
    productLink: string | null;
    productQuantity: string;
    productInfo: string;
    productPrice: string;
  }[];
  events: {
    id: string;
    kind: string;
    note: string | null;
    actorName: string | null;
    createdAt: string;
  }[];
  buyers: { pidUser: string; name: string; active: number }[];
  limit: number;
  canChangeBuyer: boolean;
  reviewer: boolean;
  notifications: { status: string; total: number }[];
};
const labels: Record<string, string> = {
  OPEN: "Available to claim",
  ACTIVE: "Purchasing in progress",
  HANDOVER: "Purchasing complete",
  CLOSED: "Purchasing closed",
  LEGACY_REVIEW: "Review existing purchasing",
  APPROVED: "Approved for purchasing",
  CLAIMED: "Order claimed",
  ASSIGNED: "Buyer assigned",
  RELEASED: "Claim released",
  REOPENED: "Purchasing reopened",
  UPDATE: "Team update",
};
export default function PurchasingPanel({
  pidOrder,
  onChange,
}: {
  pidOrder: string;
  onChange?: () => void;
}) {
  const { confirm, confirmationDialog } = useWarehouseConfirmation();
  const acting = useRef(false);
  const [data, setData] = useState<Detail | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState(""),
    [buyer, setBuyer] = useState("");
  const endpoint = `/api/procurement/orders/${encodeURIComponent(pidOrder)}/purchasing`;
  const load = useCallback(async () => {
    try {
      const r = await fetch(endpoint, { cache: "no-store" });
      if (r.status === 404) {
        setError("Purchasing is not available for this order.");
        return;
      }
      const d = await r.json();
      if (!r.ok) throw Error(d.message || "Unable to load purchasing.");
      setData(d);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load purchasing.");
    }
  }, [endpoint]);
  useEffect(() => {
    setData(null);
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 15000);
    return () => window.clearInterval(id);
  }, [load]);
  async function act(action: string) {
    if (!data || acting.current) return;
    acting.current = true;
    try {
      const details = [
        { label: "Order", value: `#${data.purchasing.orderNumber}` },
      ];
      if (action === "assign")
        details.push({
          label: "Buyer",
          value:
            data.buyers.find((item) => item.pidUser === buyer)?.name ||
            "No buyer selected",
        });
      if (note.trim()) details.push({ label: "Your update", value: note });
      if (!(await confirm(procurementConfirmation(action, details)))) return;
      setBusy(true);
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          revision: data.purchasing.revision,
          note,
          buyerId: buyer || undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.message);
      toast.success(d.message);
      setNote("");
      await load();
      onChange?.();
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Unable to update purchasing.",
      );
      await load();
    } finally {
      acting.current = false;
      setBusy(false);
    }
  }
  if (error)
    return (
      <section data-si-card className="p-5">
        <p className="text-sm text-muted-foreground" role="status">
          {error}
        </p>
        <button className={`${button} mt-3`} onClick={() => void load()}>
          Try again
        </button>
      </section>
    );
  if (!data)
    return (
      <section
        data-si-card
        className="p-5 text-sm text-muted-foreground"
        role="status"
      >
        Loading purchasing…
      </section>
    );
  const p = data.purchasing;
  if (p.state === "LEGACY_REVIEW") return null;
  return (
    <section data-si-card className="overflow-hidden">
      {confirmationDialog}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-5 sm:p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Purchasing · #{p.orderNumber}
          </p>
          <h3 className="mt-1 text-lg font-semibold">
            {labels[p.state] || p.state}
          </h3>
          <div
            className="mt-2 flex flex-wrap items-center gap-1.5"
            aria-label="Order ownership"
          >
            <ClaimBadge role="Reviewer" name={p.reviewerName} />
            <ClaimBadge
              role="Buyer"
              name={p.buyerName}
              claimedAt={p.claimedAt}
            />
          </div>
        </div>
        <PackageCheck className="text-primary" size={24} />
      </header>
      <div className="space-y-6 p-5 sm:p-6">
        {!["OPEN", "LEGACY_REVIEW"].includes(p.state) && (
          <OperationsPanel
            pidOrder={pidOrder}
            onChange={() => {
              void load();
              onChange?.();
            }}
          />
        )}
        {!data.reviewer &&
          p.state === "OPEN" &&
          p.orderStatus === "approved" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 p-4">
              <p className="max-w-md text-sm text-muted-foreground">
                Check the products, then claim this order to start purchasing.
                Current limit: {data.limit} active orders per buyer. The Super
                Admin can change it at any time.
              </p>
              <button
                disabled={busy}
                className={primary}
                onClick={() => void act("claim")}
              >
                {busy ? "Claiming…" : "Claim for purchasing"}
              </button>
            </div>
          )}
        {!data.reviewer && p.state === "OPEN" && (
          <div className="space-y-3">
            <h4 className="text-sm font-semibold">Products to purchase</h4>
            {data.products.map((product) => (
              <article
                key={product.pidProduct}
                className="rounded-xl bg-muted/40 p-4"
              >
                <div className="flex flex-wrap justify-between gap-3">
                  <h5 className="text-sm font-semibold">
                    {product.productName}
                  </h5>
                  <span className="text-sm text-muted-foreground">
                    Quantity: {product.productQuantity}
                  </span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  Order unit price:{" "}
                  {p.productCurrency || "Currency not recorded"}{" "}
                  {product.productPrice}
                </p>
                {product.productInfo && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">
                    {product.productInfo}
                  </p>
                )}
                {product.productLink && (
                  <a
                    className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-primary"
                    href={product.productLink}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open supplier product <ExternalLink size={14} />
                  </a>
                )}
              </article>
            ))}
          </div>
        )}
        {data.reviewer && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck size={17} className="text-primary" />
              Buyer assignment
            </div>
            {["OPEN", "ACTIVE"].includes(p.state) &&
              p.orderStatus === "approved" &&
              data.canChangeBuyer && (
                <details
                  open={!p.buyerId}
                  className="rounded-lg border border-border p-3"
                >
                  <summary className="cursor-pointer text-sm font-medium text-primary">
                    {p.buyerId ? "Change buyer" : "Assign a buyer"}
                  </summary>
                  <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                    <label className="min-w-0 flex-1">
                      <span className="mb-2 block text-xs text-muted-foreground">
                        Assign or change buyer
                      </span>
                      <select
                        value={buyer}
                        disabled={!data.canChangeBuyer}
                        onChange={(e) => setBuyer(e.target.value)}
                        className="w-full rounded-lg border border-input bg-background px-3 py-3 text-sm"
                      >
                        <option value="">Choose a buyer</option>
                        {data.buyers.map((b) => (
                          <option
                            key={b.pidUser}
                            value={b.pidUser}
                            disabled={
                              b.active >= data.limit && b.pidUser !== p.buyerId
                            }
                          >
                            {b.name} · {b.active}/{data.limit} active
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      disabled={busy || !buyer || !data.canChangeBuyer}
                      className={`${button} self-end`}
                      onClick={() => void act("assign")}
                    >
                      {p.buyerId ? "Change buyer" : "Assign buyer"}
                    </button>
                  </div>
                </details>
              )}
            {p.buyerId && !data.canChangeBuyer && (
              <p className="text-sm text-muted-foreground">
                {p.buyerName || "The assigned buyer"} is handling this order.
                Buyer assignment is locked while costs, funding or supplier
                shipments are in progress.
              </p>
            )}
            <p className="text-xs leading-5 text-muted-foreground">
              Holds retain a buyer’s slot. Only warehouse verification of all
              ordered goods releases it. Payment and shipping approvals remain
              separate.
            </p>
          </div>
        )}
        {(data.reviewer || p.state === "ACTIVE") && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void act("note");
            }}
          >
            <label
              className="block text-sm font-semibold"
              htmlFor={`purchasing-note-${pidOrder}`}
            >
              Internal team update
            </label>
            <textarea
              id={`purchasing-note-${pidOrder}`}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="Supplier progress, product checks or a question for the team. Keep customer contact details out of updates."
              className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy || !note.trim()}
                className={primary}
              >
                <Send size={15} />
                Send update
              </button>
              <span className="ml-auto text-xs text-muted-foreground">
                {note.length}/2,000
              </span>
            </div>
            {data.reviewer && (
              <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                {p.state === "ACTIVE" && (
                  <>
                    <button
                      type="button"
                      disabled={busy || !note.trim() || !data.canChangeBuyer}
                      className={button}
                      onClick={() => void act("release")}
                    >
                      Release claim
                    </button>
                  </>
                )}
                {["HANDOVER", "CLOSED"].includes(p.state) &&
                  p.orderStatus === "approved" && (
                    <button
                      type="button"
                      disabled={busy || !note.trim() || !data.canChangeBuyer}
                      className={button}
                      onClick={() => void act("reopen")}
                    >
                      Reopen purchasing
                    </button>
                  )}
                <p className="w-full text-xs text-muted-foreground">
                  Only uncommitted orders can be released or reassigned. Funded
                  or dispatched orders stay with the buyer until warehouse
                  verification. Add a reason for any release.
                </p>
              </div>
            )}
          </form>
        )}
        {data.reviewer && !!data.notifications.length && (
          <div className="rounded-lg bg-muted/40 p-4">
            <h4 className="text-sm font-semibold">Approval emails to buyers</h4>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {data.notifications
                .map(
                  (n) =>
                    `${n.total} ${n.status.toLowerCase().replaceAll("_", " ")}`,
                )
                .join(" · ")}
            </p>
            {data.notifications.some((n) =>
              ["FAILED", "REVIEW_REQUIRED"].includes(n.status),
            ) && (
              <p className="mt-2 text-xs text-destructive">
                An email needs attention. Check delivery before resending to
                avoid duplicates.
              </p>
            )}
          </div>
        )}
        {!!data.events.length && (
          <div>
            <h4 className="mb-4 text-sm font-semibold">
              Team updates &amp; purchasing history
            </h4>
            <ol className="space-y-4">
              {data.events.map((e) => (
                <li key={e.id} className="flex gap-3">
                  <Clock3
                    size={16}
                    className="mt-1 shrink-0 text-muted-foreground"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {e.actorName || "Sure Imports team"}{" "}
                      <span className="font-normal text-muted-foreground">
                        · {labels[e.kind] || e.kind}
                      </span>
                    </p>
                    {e.note && (
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">
                        {e.note}
                      </p>
                    )}
                    <time
                      className="mt-1 block text-xs text-muted-foreground"
                      dateTime={e.createdAt}
                    >
                      {new Date(e.createdAt).toLocaleString("en-GB", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </time>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}
