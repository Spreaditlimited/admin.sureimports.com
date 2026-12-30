"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Package,
  Plus,
  RefreshCw,
  Search,
  Truck,
} from "lucide-react";
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import { adminButtons } from "@/lib/ui/admin-buttons";
import {
  deliveryDateLabels,
  deliveryFilters,
  deliveryMoney,
  deliverySourceLabel,
  deliveryState,
  matchesDeliverySearch,
  type DeliveryListItem,
} from "@/lib/fez/delivery-presentation";
import DeliveryBookingStart from "./DeliveryBookingStart";
import ShopFezPanel, {
  type DeliveryPanelSummary,
} from "../../store-sales/components/ShopFezPanel";
import styles from "./DeliveryWorkspace.module.css";
const path = "/dashboard/shipping-only/deliveries";
const recordHref = (id: string) =>
  path + "?" + new URLSearchParams({ delivery: id });
export default function DeliveryWorkspace() {
  const router = useRouter(),
    params = useSearchParams();
  const recordId = params.get("delivery") || "",
    isNew = !recordId && params.get("new") === "1";
  const [rows, setRows] = useState<DeliveryListItem[]>([]),
    [canCreate, setCanCreate] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [now, setNow] = useState(() => Date.now()),
    [summary, setSummary] = useState<DeliveryPanelSummary | null>(null),
    [copyState, setCopyState] = useState("");
  const creating = useRef(false),
    heading = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async () => {
    const response = await fetch("/api/deliveries", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw Error(data.message || "Could not load deliveries.");
    setRows(data.deliveries);
    setCanCreate(data.canCreate);
  }, []);
  useEffect(() => {
    void load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [load]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setSummary(null);
    setError("");
    setCopyState("");
    if (recordId || isNew) heading.current?.focus();
  }, [recordId, isNew]);
  const onSummary = useCallback((next: DeliveryPanelSummary) => {
    setSummary(next);
    setRows((old) =>
      old.map((row) =>
        row.orderId === next.orderId ? { ...row, ...next } : row,
      ),
    );
  }, []);
  const selected = rows.find((r) => r.orderId === recordId);
  const visible = useMemo(
    () =>
      rows.filter(
        (row) =>
          (filter === "all" || deliveryState(row, now).group === filter) &&
          matchesDeliverySearch(row, query),
      ),
    [rows, filter, query, now],
  );
  const counts = useMemo(() => {
    const result: Record<string, number> = { all: rows.length };
    for (const row of rows) {
      const group = deliveryState(row, now).group;
      result[group] = (result[group] || 0) + 1;
    }
    return result;
  }, [rows, now]);
  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setError("");
    try {
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }
  async function create(sourceType = "DIRECT", sourceId = "", related = "") {
    if (creating.current) return;
    creating.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/deliveries", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            relatedReference: related,
            sourceType,
            sourceId,
          }),
        }),
        data = await response.json();
      if (!response.ok)
        throw Error(data.message || "Could not prepare the delivery.");
      await load();
      router.push(recordHref(data.reference));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      creating.current = false;
      setBusy(false);
    }
  }
  async function copyReference() {
    try {
      await navigator.clipboard.writeText(recordId);
      setCopyState("Reference copied");
    } catch {
      setCopyState("Select and copy the reference");
    }
  }
  const detailTitle =
    summary?.recipientName ||
    selected?.recipientName ||
    selected?.relatedReference ||
    "Delivery details";
  return (
    <div className={styles.page}>
      {(recordId || isNew) && (
        <nav aria-label="Delivery navigation" className={styles.breadcrumb}>
          <Link href={path}>
            <ArrowLeft size={14} className="inline mr-1" />
            Deliveries
          </Link>
          <ChevronRight size={14} />
          <span>{isNew ? "New delivery" : "Delivery record"}</span>
        </nav>
      )}
      <header
        className={`${styles.header} ${recordId ? styles.recordHeader : ""}`}
      >
        <div className="min-w-0">
          <p className={styles.eyebrow}>
            {recordId
              ? "Delivery record"
              : isNew
                ? "New delivery"
                : "Local delivery operations"}
          </p>
          <h1 ref={heading} tabIndex={-1} className={styles.title}>
            {recordId
              ? detailTitle
              : isNew
                ? "Arrange a delivery"
                : "Deliveries"}
          </h1>
          <p className={styles.subtitle}>
            {recordId ? (
              <>
                {deliverySourceLabel(
                  summary ||
                    selected || {
                      kind: recordId.startsWith("DELIVERY-")
                        ? "GENERAL"
                        : "STORE",
                    },
                )}
                {(summary?.relatedReference || selected?.relatedReference) &&
                (summary?.relatedReference || selected?.relatedReference) !==
                  detailTitle
                  ? ` · ${summary?.relatedReference || selected?.relatedReference}`
                  : ""}
              </>
            ) : isNew ? (
              "Start with a standalone parcel or bring in the details of an existing order."
            ) : (
              "Arrange local deliveries, review courier quotes and keep every parcel in view."
            )}
          </p>
          {recordId && (
            <div className={styles.reference}>
              <code>{recordId}</code>
              <button
                type="button"
                className={adminButtons.icon}
                aria-label="Copy delivery reference"
                onClick={() => void copyReference()}
              >
                <Copy size={14} />
              </button>
              {copyState && <span role="status">{copyState}</span>}
            </div>
          )}
        </div>
        <div className={styles.actions}>
          {recordId || isNew ? (
            <Link href={path} className={adminButtons.outline}>
              <ArrowLeft size={16} />
              All deliveries
            </Link>
          ) : (
            <>
              <button
                type="button"
                className={adminButtons.outline}
                disabled={refreshing}
                onClick={() => void refresh()}
              >
                <RefreshCw
                  size={16}
                  className={refreshing ? "animate-spin" : ""}
                />
                {refreshing ? "Refreshing…" : "Refresh"}
              </button>
              {canCreate && (
                <Link href={path + "?new=1"} className={adminButtons.primary}>
                  <Plus size={16} />
                  New delivery
                </Link>
              )}
            </>
          )}
        </div>
      </header>
      {error && (
        <p role="alert" data-si-notice="error" className="mb-5">
          {error}
        </p>
      )}
      {recordId ? (
        <ShopFezPanel
          key={recordId}
          orderId={recordId}
          initialOpen
          workspace
          onSummary={onSummary}
          status={
            selected?.kind === "GENERAL" || recordId.startsWith("DELIVERY-")
              ? "GENERAL"
              : ""
          }
        />
      ) : isNew ? (
        canCreate ? (
          <div className={styles.newLayout}>
            <DeliveryBookingStart
              busy={busy}
              onDirect={(label) => create("DIRECT", "", label)}
              onOrder={(type, id, label) => create(type, id, label)}
            />
            <aside className={styles.aside}>
              <h2>From parcel to pickup</h2>
              <ol>
                <li>
                  Enter or review both addresses and the complete packed parcel.
                </li>
                <li>Request a courier quote and check the price.</li>
                <li>
                  Approve the charge to book. A quote alone does not create a
                  shipment.
                </li>
                <li>Share tracking with the customer after booking.</li>
              </ol>
            </aside>
          </div>
        ) : (
          <div className={styles.card}>
            <div className={styles.empty}>
              <p>
                {loading
                  ? "Checking delivery access…"
                  : "You can view deliveries, but creating a delivery requires management access."}
              </p>
            </div>
          </div>
        )
      ) : (
        <section className={styles.card} aria-labelledby="delivery-list-title">
          <div className={styles.cardHeading}>
            <div>
              <h2 id="delivery-list-title">Your delivery records</h2>
              <p className={styles.caption}>
                Latest 50 accessible records · dates in WAT
              </p>
            </div>
            <span className={styles.caption}>
              {loading
                ? "Loading records…"
                : `${rows.length} ${rows.length === 1 ? "record" : "records"}`}
            </span>
          </div>
          <div className={styles.tools}>
            <div className={styles.search}>
              <AdminSearchInput
                compact
                showAction={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={100}
                placeholder="Search recipient, reference or tracking number"
                aria-label="Search delivery records"
              />
            </div>
            {query && (
              <button
                type="button"
                className={adminButtons.compact}
                onClick={() => setQuery("")}
              >
                Clear search
              </button>
            )}
            <span role="status" className={styles.caption}>
              {!loading &&
                `${visible.length} ${visible.length === 1 ? "delivery" : "deliveries"} shown`}
            </span>
          </div>
          <div className={styles.filters} aria-label="Filter delivery status">
            {deliveryFilters.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`${adminButtons.compact} ${styles.filter}`}
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
                <span className={styles.count}>
                  {loading ? "—" : counts[item.id] || 0}
                </span>
              </button>
            ))}
          </div>
          {loading ? (
            <div className={styles.empty} role="status">
              <RefreshCw
                size={22}
                className="animate-spin text-muted-foreground"
              />
              <p className="mt-4">Loading your deliveries…</p>
            </div>
          ) : error && !rows.length ? (
            <div className={styles.empty}>
              <h3>Deliveries could not be loaded</h3>
              <p>Retry to get the latest records.</p>
              <button
                type="button"
                className={adminButtons.outline}
                disabled={refreshing}
                onClick={() => void refresh()}
              >
                Retry loading
              </button>
            </div>
          ) : !visible.length ? (
            <div className={styles.empty}>
              <div className={styles.emptyIcon}>
                {rows.length ? <Search size={22} /> : <Package size={22} />}
              </div>
              <h3>
                {rows.length
                  ? "No matching deliveries"
                  : "Your deliveries start here"}
              </h3>
              <p>
                {rows.length
                  ? "Try another name or reference, or clear the filters to see your recent records."
                  : "New parcels and deliveries linked to your orders will appear here."}
              </p>
              {rows.length ? (
                <button
                  type="button"
                  className={adminButtons.outline}
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                >
                  Clear filters
                </button>
              ) : canCreate ? (
                <Link
                  href={path + "?new=1"}
                  className={adminButtons.primary + " mt-5"}
                >
                  <Plus size={16} />
                  Arrange your first delivery
                </Link>
              ) : null}
            </div>
          ) : (
            <>
              <div className={styles.rowHead} aria-hidden="true">
                <span>Delivery / recipient</span>
                <span>Destination</span>
                <span>Status</span>
                <span />
              </div>
              <div>
                {visible.map((row) => {
                  const state = deliveryState(row, now);
                  const dates = deliveryDateLabels(row);
                  return (
                    <Link
                      key={row.orderId}
                      href={recordHref(row.orderId)}
                      className={styles.record}
                      aria-label={`Open delivery: ${row.recipientName || row.relatedReference || row.orderId}`}
                    >
                      <span className={styles.recordMain}>
                        <span className={styles.recordTitle}>
                          {row.recipientName ||
                            row.relatedReference ||
                            "Delivery draft"}
                        </span>
                        <span className={styles.recordSub}>
                          {deliverySourceLabel(row)} ·{" "}
                          {dates.booked || dates.created}
                        </span>
                        {dates.booked && (
                          <span className={styles.recordSub}>
                            {dates.created}
                          </span>
                        )}
                        <span className="sr-only">
                          Delivery dates are shown in Lagos time.
                        </span>
                        <span className={styles.recordCode}>
                          {row.trackingId
                            ? `Tracking ${row.trackingId}`
                            : row.orderId}
                        </span>
                      </span>
                      <span className={styles.destination}>
                        <span className={styles.recordTitle}>
                          {row.destination || "Destination not added"}
                        </span>
                        <span className={styles.recordSub}>
                          {row.description || "Open to review parcel details"}
                        </span>
                      </span>
                      <span className={styles.statusColumn}>
                        <span className={styles.badge} data-tone={state.tone}>
                          {state.group === "delivered" ? (
                            <Check size={13} />
                          ) : state.group === "active" ? (
                            <Truck size={13} />
                          ) : null}
                          {state.label}
                        </span>
                        {row.quoteTotalMinor != null && (
                          <span className={styles.recordSub}>
                            Courier {deliveryMoney(row.quoteTotalMinor)}
                          </span>
                        )}
                      </span>
                      <ArrowRight size={17} className={styles.recordArrow} />
                    </Link>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
