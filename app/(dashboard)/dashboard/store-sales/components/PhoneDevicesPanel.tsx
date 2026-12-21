"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
type Unit = { unit: number; imeiCount: number; imei1: string; imei2: string };
type Item = { pidStore: string; product_name: string; quantity: string };
type Device = {
  saleId: string;
  unitIndex: number;
  imeiCount: number;
  imei1: string | null;
  imei2: string | null;
  revision: number;
};
export default function PhoneDevicesPanel({ orderId }: { orderId: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [units, setUnits] = useState<Record<string, Unit[]>>({});
  const [revisions, setRevisions] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/store-sales/devices?orderId=${encodeURIComponent(orderId)}`, {
      signal: abort.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw Error(data.message || "Could not load phone details.");
        const next: Record<string, Unit[]> = {};
        const rev: Record<string, number> = {};
        for (const item of data.items as Item[]) {
          const saved = (data.devices as Device[]).filter(
            (x) => x.saleId === item.pidStore,
          );
          rev[item.pidStore] = Math.max(0, ...saved.map((x) => x.revision));
          next[item.pidStore] = Array.from(
            { length: Number(item.quantity) },
            (_, i) => {
              const device = saved.find((x) => x.unitIndex === i + 1);
              return {
                unit: i + 1,
                imeiCount: device?.imeiCount || 0,
                imei1: device?.imei1 || "",
                imei2: device?.imei2 || "",
              };
            },
          );
        }
        setItems(data.items);
        setUnits(next);
        setRevisions(rev);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [orderId]);
  function update(saleId: string, index: number, patch: Partial<Unit>) {
    setUnits((prev) => ({
      ...prev,
      [saleId]: prev[saleId].map((u, i) =>
        i === index ? { ...u, ...patch } : u,
      ),
    }));
  }
  async function save(saleId: string) {
    setSaving(saleId);
    setError("");
    try {
      const response = await fetch("/api/store-sales/devices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          saleId,
          devices: units[saleId],
          revision: revisions[saleId],
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw Error(data.message || "Device details were not saved.");
      setRevisions((p) => ({ ...p, [saleId]: data.revision }));
      toast.success("Phone IMEIs saved.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving("");
    }
  }
  if (loading)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading phone identifiers…
      </p>
    );
  if (!items.length && !error) return null;
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4">
      <div>
        <h3 className="text-base font-semibold text-foreground">
          Phone identifiers
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Record each physical phone before marking the order Arrived. Check the
          device for both IMEIs, including SIM + eSIM models.
        </p>
      </div>
      {error && (
        <p role="alert" data-si-notice="error">
          {error}
        </p>
      )}
      {items.map((item) => (
        <div
          key={item.pidStore}
          className="space-y-4 border-t border-border pt-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">{item.product_name}</h4>
            <a
              className="text-sm font-medium text-primary underline underline-offset-4"
              href={`/api/store-sales/receipt/${encodeURIComponent(item.pidStore)}`}
            >
              Download receipt
            </a>
          </div>
          {(units[item.pidStore] || []).map((unit, index) => (
            <fieldset
              key={unit.unit}
              className="space-y-3 rounded-lg border border-border p-3"
            >
              <legend className="px-1 text-sm font-medium">
                Phone {unit.unit} of {item.quantity}
              </legend>
              <label className="block space-y-1 text-sm">
                <span>Number of IMEIs</span>
                <select
                  value={unit.imeiCount}
                  disabled={!!saving}
                  onChange={(e) =>
                    update(item.pidStore, index, {
                      imeiCount: Number(e.target.value),
                      imei2: Number(e.target.value) === 1 ? "" : unit.imei2,
                    })
                  }
                  className="w-full rounded-lg border border-border bg-background px-3 py-2"
                >
                  <option value={0}>Choose after checking the phone</option>
                  <option value={1}>One IMEI</option>
                  <option value={2}>Two IMEIs</option>
                </select>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-sm">
                  <span>IMEI 1</span>
                  <input
                    className="w-full rounded-lg border border-border bg-background px-3 py-2"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={15}
                    value={unit.imei1}
                    disabled={!!saving}
                    onChange={(e) =>
                      update(item.pidStore, index, {
                        imei1: e.target.value.replace(/\D/g, ""),
                      })
                    }
                    placeholder="15 digits"
                  />
                </label>
                {unit.imeiCount === 2 && (
                  <label className="block space-y-1 text-sm">
                    <span>IMEI 2</span>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={15}
                      value={unit.imei2}
                      disabled={!!saving}
                      onChange={(e) =>
                        update(item.pidStore, index, {
                          imei2: e.target.value.replace(/\D/g, ""),
                        })
                      }
                      placeholder="15 digits"
                    />
                  </label>
                )}
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            className="rounded-lg border border-border bg-muted px-4 py-2 text-sm font-medium disabled:opacity-50"
            disabled={!!saving}
            onClick={() => save(item.pidStore)}
          >
            {saving === item.pidStore ? "Saving…" : "Save phone identifiers"}
          </button>
          {revisions[item.pidStore] > 0 && (
            <p className="text-xs text-muted-foreground">
              Saved device record · revision {revisions[item.pidStore]}
            </p>
          )}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Recording an IMEI here does not register it with NCC. Registration is
        handled separately until an approved integration is available. Changes
        are recorded in the audit trail.
      </p>
    </section>
  );
}
