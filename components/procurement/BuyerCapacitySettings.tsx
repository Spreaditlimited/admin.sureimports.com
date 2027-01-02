"use client";
import { useCallback, useEffect, useState } from "react";
import { useWarehouseConfirmation } from "@/components/warehouse/useWarehouseConfirmation";
import { adminButtons } from "@/lib/ui/admin-buttons";

export default function BuyerCapacitySettings() {
  const { confirm, confirmationDialog } = useWarehouseConfirmation();
  const [limit, setLimit] = useState("");
  const [revision, setRevision] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/procurement/buyer-settings", {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok)
        throw Error(data.message || "Unable to load buyer settings.");
      setLimit(String(data.limit));
      setRevision(data.revision);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to load buyer settings.",
      );
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <section
      data-si-card
      className="max-w-2xl space-y-4 p-5 sm:p-6"
      aria-labelledby="buyer-capacity-heading"
    >
      {confirmationDialog}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
          Super Admin
        </p>
        <h2 id="buyer-capacity-heading" className="mt-1 text-lg font-semibold">
          Buyer order limit
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Set how many active orders each buyer can hold. The same limit applies
          to buyer claims and reviewer assignments.
        </p>
      </div>
      <form
        className="space-y-4"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            !(await confirm({
              title: "Change the buyer order limit?",
              description:
                "This applies to new buyer claims and assignments. Existing assignments are kept.",
              confirmLabel: "Save buyer limit",
              details: [
                { label: "Maximum active orders per buyer", value: limit },
              ],
            }))
          )
            return;
          setBusy(true);
          setError("");
          setMessage("");
          try {
            const response = await fetch("/api/procurement/buyer-settings", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ limit: Number(limit), revision }),
            });
            const data = await response.json();
            if (!response.ok) {
              if (response.status === 409) await load();
              throw Error(data.message || "Unable to save buyer settings.");
            }
            setLimit(String(data.limit));
            setRevision(data.revision);
            setMessage(data.message);
          } catch (e) {
            setError(
              e instanceof Error ? e.message : "Unable to save buyer settings.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label
          className="block text-sm font-medium"
          htmlFor="buyer-order-limit"
        >
          Maximum active orders per buyer
        </label>
        <input
          id="buyer-order-limit"
          type="number"
          inputMode="numeric"
          min="1"
          max="100"
          step="1"
          required
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
          disabled={busy || revision === null}
          aria-describedby="buyer-capacity-help"
          className="block min-h-11 w-full max-w-40 rounded-lg border border-input bg-background px-3 py-2 text-foreground"
        />
        <p
          id="buyer-capacity-help"
          className="text-xs leading-5 text-muted-foreground"
        >
          Choose 1–100. Changes apply to new claims and assignments immediately.
          Lowering the limit keeps existing assignments; buyers above it must
          finish orders before taking more. Orders on hold still count.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            className={adminButtons.primary}
            disabled={busy || revision === null || limit === ""}
          >
            {busy ? "Saving…" : "Save buyer limit"}
          </button>
          {revision === null && error && (
            <button
              type="button"
              className={adminButtons.outline}
              onClick={() => void load()}
            >
              Try again
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-sm text-muted-foreground">
            {message}
          </p>
        )}
      </form>
    </section>
  );
}
