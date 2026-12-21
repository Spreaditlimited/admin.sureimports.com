"use client";
import { adminButtons } from "@/lib/ui/admin-buttons";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, Search, Smartphone, X, ArrowLeft } from "lucide-react";
import type { NccDevice, NccReview } from "@/lib/shop/ncc-export";
type Selected = NccReview & { device: NccDevice };
const field =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground";
export default function NccExportWorkspace({
  canExport,
}: {
  canExport: boolean;
}) {
  const [devices, setDevices] = useState<NccDevice[]>([]),
    [selected, setSelected] = useState<Record<string, Selected>>({});
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [after, setAfter] = useState(""),
    [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [exporting, setExporting] = useState(false),
    [downloaded, setDownloaded] = useState("");
  const currency = "NGN";
  const [condition, setCondition] = useState(""),
    [confirmed, setConfirmed] = useState(false);
  const review = useRef<HTMLElement>(null);
  const rows = Object.values(selected);
  const load = useCallback(
    async (signal: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(
          "/api/store-sales/ncc-export?" +
            new URLSearchParams({ q: search, after }),
          { signal },
        );
        const data = await response.json();
        if (!response.ok)
          throw Error(data.message || "Could not load saved phones.");
        setDevices(data.devices);
        setNext(data.next);
      } catch (e) {
        if (!signal.aborted) setError((e as Error).message);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [search, after],
  );
  useEffect(() => {
    const abort = new AbortController();
    void load(abort.signal);
    return () => abort.abort();
  }, [load]);
  function toggle(d: NccDevice) {
    setConfirmed(false);
    setDownloaded("");
    setSelected((old) => {
      const value = { ...old };
      if (value[d.id]) delete value[d.id];
      else if (Object.keys(value).length < 500)
        value[d.id] = {
          id: d.id,
          revision: d.revision,
          model: d.model,
          storage: d.storage,
          cost: d.cost,
          condition: condition || d.condition,
          device: d,
        };
      return value;
    });
  }
  function change(id: string, patch: Partial<NccReview>) {
    setConfirmed(false);
    setDownloaded("");
    setSelected((old) => ({ ...old, [id]: { ...old[id], ...patch } }));
  }
  async function download() {
    setExporting(true);
    setError("");
    setDownloaded("");
    try {
      const response = await fetch("/api/store-sales/ncc-export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: rows.map(({ device, ...row }) => row),
          costCurrency: currency,
          confirmed,
        }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw Error(data.message || "Could not generate the workbook.");
      }
      const blob = await response.blob(),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download =
        response.headers
          .get("content-disposition")
          ?.match(/filename="([^"]+)"/)?.[1] || "NCC-devices.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setDownloaded(
        "Workbook downloaded for " +
          rows.length +
          " phone" +
          (rows.length === 1 ? "" : "s") +
          ". Upload it to NCC and retain the portal confirmation. These phones have not been marked registered.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  }
  const complete =
    rows.length > 0 &&
    rows.every(
      (r) => r.model.trim() && r.storage && r.cost && r.condition.trim(),
    );
  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      <header className="space-y-3">
        <Link
          href="/dashboard/store-sales"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Store orders
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Store Management
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
              NCC IMEI export
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Prepare one upload file for phones across your orders. Review the
              details, download the Excel file, then upload it in the NCC
              portal.
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card px-5 py-3">
            <p className="text-xs text-muted-foreground">Selected phones</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {rows.length}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                of 500 per file
              </span>
            </p>
          </div>
        </div>
      </header>
      {error && (
        <p role="alert" data-si-notice="error">
          {error}
        </p>
      )}
      {downloaded && (
        <p role="status" data-si-notice="success">
          {downloaded}
        </p>
      )}
      <section className="rounded-xl border border-border bg-card p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">1. Choose saved phones</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              One row per physical phone. Record missing IMEIs in the order
              first.
            </p>
          </div>
          {rows.length > 0 && (
            <button
              type="button"
              onClick={() =>
                review.current?.scrollIntoView({ behavior: "smooth" })
              }
              className={adminButtons.outline}
            >
              Review {rows.length} selected
            </button>
          )}
        </div>
        <form
          className="mt-5 flex max-w-xl gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setAfter("");
            setSearch(query.trim());
          }}
        >
          <label className="relative flex-1">
            <span className="sr-only">
              Search by order reference or phone model
            </span>
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <input
              className={field + " pl-9"}
              value={query}
              maxLength={120}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Order reference or phone model"
            />
          </label>
          <button className={adminButtons.primary}>Search</button>
        </form>
        <div className="mt-4 divide-y divide-border" aria-busy={loading}>
          {loading ? (
            <p role="status" className="py-8 text-sm text-muted-foreground">
              Loading saved phones…
            </p>
          ) : !devices.length ? (
            <div className="py-10 text-center">
              <Smartphone className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="mt-3 font-medium">
                {search
                  ? "No saved phones match this search"
                  : "No saved phone identifiers yet"}
              </p>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                Open a store order and save each phone’s IMEIs. Saved phones
                will appear here for your next NCC upload.
              </p>
              <Link
                className="mt-4 inline-block text-sm font-medium text-primary underline underline-offset-4"
                href="/dashboard/store-sales"
              >
                Go to store orders
              </Link>
            </div>
          ) : (
            devices.map((d) => (
              <label
                key={d.id}
                className="flex cursor-pointer items-start gap-3 py-4"
              >
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-primary"
                  checked={!!selected[d.id]}
                  disabled={
                    !canExport ||
                    exporting ||
                    (!selected[d.id] && rows.length >= 500)
                  }
                  onChange={() => toggle(d)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{d.model}</span>
                  <span className="mt-1 block break-all text-xs text-muted-foreground">
                    {d.orderId} · Phone {d.unitIndex}
                  </span>
                  <span className="mt-2 block break-all font-mono text-xs text-muted-foreground">
                    {d.imei1 || "Missing IMEI 1"}
                    {d.imeiCount === 2
                      ? " / " + (d.imei2 || "Missing IMEI 2")
                      : ""}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">
                  {d.imeiCount} IMEI{d.imeiCount === 1 ? "" : "s"}
                </span>
              </label>
            ))
          )}
        </div>
        {!loading && (after || next) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <button
              type="button"
              disabled={!after}
              onClick={() => setAfter("")}
              className={adminButtons.outline}
            >
              Back to first page
            </button>
            <span className="text-xs text-muted-foreground">
              Selections stay as you browse
            </span>
            <button
              type="button"
              disabled={!next}
              onClick={() => setAfter(next || "")}
              className={adminButtons.outline}
            >
              Next phones →
            </button>
          </div>
        )}
      </section>
      <section
        ref={review}
        className="scroll-mt-24 rounded-xl border border-border bg-card p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">2. Review upload details</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              Naira prices come from each order’s recorded price per phone.
              Model, storage and condition are prefilled where available. Check
              every detail before downloading; this does not change shop prices
              or payments.
            </p>
          </div>
          {rows.length > 0 && (
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                setSelected({});
                setConfirmed(false);
                setDownloaded("");
              }}
              className={adminButtons.link}
            >
              Clear selection
            </button>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">
            Select phones above to prepare the file.
          </p>
        ) : (
          <fieldset disabled={exporting} className="mt-5 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-muted/40 px-4 py-3">
                <p className="text-sm font-medium">Nigerian naira (NGN)</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  The template’s “Cost Price” column uses your naira price per
                  phone.
                </p>
              </div>
              <div className="space-y-1.5 text-sm">
                <label htmlFor="ncc-condition" className="font-medium">
                  Apply a condition to selected phones
                </label>
                <div className="flex gap-2">
                  <input
                    id="ncc-condition"
                    className={field}
                    maxLength={60}
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    placeholder="e.g. Pre-owned or Brand new"
                  />
                  <button
                    type="button"
                    disabled={!condition.trim()}
                    className={adminButtons.outline}
                    onClick={() => {
                      setConfirmed(false);
                      setSelected((old) =>
                        Object.fromEntries(
                          Object.entries(old).map(([id, r]) => [
                            id,
                            { ...r, condition: condition.trim() },
                          ]),
                        ),
                      );
                    }}
                  >
                    Apply
                  </button>
                </div>
              </div>
            </div>
            {rows.map((r, index) => (
              <fieldset
                key={r.id}
                className="relative rounded-xl border border-border p-4"
              >
                <legend className="px-1 text-sm font-medium">
                  Phone {index + 1} · {r.device.unitIndex} in its order
                </legend>
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-all text-xs text-muted-foreground">
                      {r.device.orderId}
                    </p>
                    <p className="mt-2 break-all font-mono text-xs">
                      {r.device.imei1}
                      {r.device.imei2 ? " / " + r.device.imei2 : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={adminButtons.icon}
                    aria-label={"Remove phone " + (index + 1)}
                    onClick={() => toggle(r.device)}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="space-y-1.5 text-sm">
                    <span>Device name/model</span>
                    <input
                      required
                      className={field}
                      value={r.model}
                      maxLength={200}
                      onChange={(e) => change(r.id, { model: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span>Storage capacity (GB)</span>
                    <input
                      required
                      className={field}
                      inputMode="numeric"
                      value={r.storage}
                      maxLength={5}
                      placeholder="e.g. 256"
                      onChange={(e) =>
                        change(r.id, { storage: e.target.value })
                      }
                    />
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span>
                      Price per phone {currency ? "(" + currency + ")" : ""}
                    </span>
                    <input
                      required
                      className={field}
                      inputMode="decimal"
                      maxLength={18}
                      value={r.cost}
                      placeholder="Naira unit price"
                      onChange={(e) => change(r.id, { cost: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span>Condition</span>
                    <input
                      required
                      className={field}
                      value={r.condition}
                      maxLength={60}
                      placeholder="e.g. Pre-owned"
                      onChange={(e) =>
                        change(r.id, { condition: e.target.value })
                      }
                    />
                  </label>
                </div>
              </fieldset>
            ))}
            <div className="space-y-4 border-t border-border pt-5">
              <label className="flex items-start gap-3 text-sm leading-6">
                <input
                  type="checkbox"
                  className="mt-1.5 h-4 w-4 shrink-0 accent-primary"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>
                  I have checked every phone’s model, storage, naira price and
                  condition. I understand this file must still be uploaded to
                  NCC.
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  disabled={
                    !canExport ||
                    exporting ||
                    !confirmed ||
                    !currency ||
                    !complete
                  }
                  onClick={download}
                  className={adminButtons.primary}
                >
                  <Download className="h-4 w-4" />
                  {exporting ? "Preparing workbook…" : "Download NCC Excel"}
                </button>
                <p className="text-xs text-muted-foreground">
                  {rows.length} phone{rows.length === 1 ? "" : "s"} ·{" "}
                  {rows.reduce((n, r) => n + r.device.imeiCount, 0)} IMEIs
                </p>
              </div>
            </div>
          </fieldset>
        )}
        {!canExport && (
          <p className="mt-4 text-sm text-muted-foreground">
            Your account can view phones. Store edit permission is required to
            prepare exports.
          </p>
        )}
      </section>
      <p className="max-w-3xl text-xs leading-5 text-muted-foreground">
        Uses the NCC Device Schedule template, including its third IMEI column.
        The template does not specify accepted condition labels; adjust the
        wording if the portal requires it. Our current phone records support one
        or two IMEIs; the third column stays blank. The file contains device
        details only. Exporting is recorded in the activity log and does not
        submit to NCC or confirm registration.
      </p>
    </div>
  );
}
