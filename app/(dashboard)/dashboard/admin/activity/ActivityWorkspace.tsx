"use client";

import { DisclosureSummary, DisclosureIndicator } from '@/components/ui/disclosure';
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import { adminButtons } from "@/lib/ui/admin-buttons";
import { useEffect, useRef, useState } from "react";
import { Activity, ArrowLeft, ArrowRight, Check, Clock, Filter, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import { shopStatusLabel } from "@/lib/shop/order-status";
import { ACTIVITY_MODULES } from "@/lib/activity/policy";
type Event = {
  key: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  module: string;
  action: string;
  targetId: string | null;
  outcome: string;
  createdAt: string;
  finishedAt: string | null;
  source: string;
  details: unknown;
  route: string | null;
  method: string | null;
  httpStatus: number | null;
};
type Actor = {
  pidUser: string;
  userFirstname: string | null;
  userLastname: string | null;
  userEmail: string;
};
const watDate = (date: Date) =>
  new Date(date.getTime() + 3600000).toISOString().slice(0, 10);
const initial = {
  from: watDate(new Date(Date.now() - 29 * 86400000)),
  to: watDate(new Date()),
  actor: "",
  background: "0",
  module: "",
  outcome: "",
  source: "",
  q: "",
};
const outcomeLabels: Record<string, string> = {
  SUCCEEDED: "Succeeded",
  FAILED: "Failed",
  DENIED: "Denied",
  PENDING: "Unconfirmed",
  RECORDED: "Historical record",
  REDIRECTED: "Redirected",
};
const time = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    timeZone: "Africa/Lagos",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
function badge(outcome: string) {
  return outcome === "SUCCEEDED"
    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : outcome === "DENIED" || outcome === "FAILED"
      ? "bg-rose-500/10 text-rose-700 dark:text-rose-300"
      : outcome === "PENDING"
        ? "bg-amber-500/10 text-amber-800 dark:text-amber-300"
        : "bg-muted text-muted-foreground";
}
const labels: Record<string, string> = {
  beforeStatus: "Previous status",
  afterStatus: "New status",
  newStatus: "New status",
  orderId: "Order reference",
  saleId: "Order item",
  pidStore: "Order item",
  pidProduct: "Product reference",
  unitIndex: "Phone number",
  imeiCount: "Number of IMEIs",
  imei1: "IMEI 1",
  imei2: "IMEI 2",
  fields: "Fields included",
  before: "Before",
  after: "After",
  request: "Submitted details",
  result: "Outcome details",
  changes: "Changes",
  response: "Response reference",
};
function detailLabel(key: string) {
  return (
    labels[key] || key.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ")
  );
}
function Details({
  value,
  area,
  field = "",
}: {
  value: unknown;
  area: string;
  field?: string;
}) {
  if (value === null || value === undefined)
    return <span className="text-muted-foreground">Not recorded</span>;
  if (typeof value !== "object") {
    const text =
      area === "shop" && /status/i.test(field) && typeof value === "string"
        ? shopStatusLabel(value)
        : String(value);
    return <span className="break-words">{text}</span>;
  }
  if (Array.isArray(value)) {
    if (!value.length)
      return <span className="text-muted-foreground">None</span>;
    if (value.every((v) => v === null || typeof v !== "object"))
      return (
        <span className="break-words">
          {value.map((v) => detailLabel(String(v))).join(", ")}
        </span>
      );
    return (
      <div className="space-y-3">
        {value.map((v, i) => (
          <div className="rounded-lg border border-border p-3" key={i}>
            <Details value={v} area={area} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <dl className="space-y-4">
      {Object.entries(value).map(([key, v]) => {
        const nested =
          v !== null &&
          typeof v === "object" &&
          (!Array.isArray(v) ||
            v.some((x) => x !== null && typeof x === "object"));
        return nested ? (
          <div
            key={key}
            className="space-y-3 rounded-lg border border-border bg-muted/10 p-3"
          >
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {detailLabel(key)}
            </dt>
            <dd>
              <Details value={v} area={area} field={key} />
            </dd>
          </div>
        ) : (
          <div
            key={key}
            className="grid min-w-0 gap-1 sm:grid-cols-[140px_minmax(0,1fr)]"
          >
            <dt className="text-muted-foreground">{detailLabel(key)}</dt>
            <dd className="min-w-0">
              <Details value={v} area={area} field={key} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
function readableDetails(event: Event) {
  const data = event.details as {
    request?: unknown;
    result?: { changes?: unknown; response?: unknown };
  } | null;
  if (event.source !== "Admin action") return event.details;
  const { fields, ...submitted } = (
    data?.request && typeof data.request === "object" ? data.request : {}
  ) as Record<string, unknown>;
  if (data?.result?.changes)
    return {
      changes: data.result.changes,
      ...(Object.keys(submitted).length ? { submitted } : {}),
      ...(Array.isArray(fields) && fields.length ? { fields } : {}),
    };
  return {
    ...submitted,
    ...(Array.isArray(fields) && fields.length ? { fields } : {}),
  };
}

export default function ActivityWorkspace({
  initialReference = "",
}: {
  initialReference?: string;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState({ ...initial, q: initialReference }),
    [filters, setFilters] = useState({ ...initial, q: initialReference }),
    [events, setEvents] = useState<Event[]>([]),
    [actors, setActors] = useState<Actor[]>([]),
    [sources, setSources] = useState<string[]>([]),
    [missing, setMissing] = useState<string[]>([]);
  const [cursor, setCursor] = useState(""),
    [history, setHistory] = useState<string[]>([]),
    [next, setNext] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [selected, setSelected] = useState<Event | null>(null),
    [refresh, setRefresh] = useState(0),
    [updated, setUpdated] = useState("");
  const optionsLoaded = useRef(false);
  const close = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError("");
    const query = new URLSearchParams({
      ...filters,
      ...(cursor ? { cursor } : {}),
    });
    if (!optionsLoaded.current) query.set("options", "1");
    fetch(`/api/admin/activity?${query}`, {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw Error(data.message || "Activity could not be loaded.");
        setEvents(data.events);
        setNext(data.nextCursor);
        setSources(data.sources);
        setMissing(data.missingSources || []);
        setUpdated(data.asOf);
        if (data.actors) {
          setActors(data.actors);
          optionsLoaded.current = true;
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [filters, cursor, refresh]);
  useEffect(() => {
    if (!selected) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previouslyFocused = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const listener = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
      if (e.key === "Tab") {
        const nodes = dialog.current?.querySelectorAll<HTMLElement>(
          "button:not([disabled]),a[href],summary,input,select,textarea",
        );
        if (!nodes?.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", listener);
    return () => {
      document.body.style.overflow = original;
      document.removeEventListener("keydown", listener);
      previouslyFocused?.focus();
    };
  }, [selected]);
  function apply() {
    setFilters({ ...draft });
    setCursor("");
    setHistory([]);
  }
  function period(days: number) {
    const value = {
      ...draft,
      from: watDate(new Date(Date.now() - (days - 1) * 86400000)),
      to: watDate(new Date()),
    };
    setDraft(value);
    setFilters(value);
    setCursor("");
    setHistory([]);
  }
  const active = !!(
    filters.background === "1" ||
    filters.actor ||
    filters.module ||
    filters.outcome ||
    filters.source ||
    filters.q
  );
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" />
            Super admin access
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            Activity log
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            A clear record of who did what across Sure Imports. Review admin
            actions, their outcomes and the history behind each record.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRefresh((v) => v + 1)}
          disabled={loading}
          className={adminButtons.outline}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>
      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="hidden items-center gap-2 text-sm font-semibold md:flex">
            <Filter className="h-4 w-4 text-muted-foreground" />
            Find an activity
          </div>
          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="activity-filter-form"
            onClick={() => setFiltersOpen((v) => !v)}
            className={adminButtons.outline + " md:hidden"}
          >
            <Filter className="h-4 w-4" />
            {filtersOpen ? "Hide filters" : "Show filters"} <DisclosureIndicator expanded={filtersOpen} />
          </button>
          <div className="flex gap-1" aria-label="Quick date ranges">
            {[1, 7, 30, 90].map((days) => (
              <button
                type="button"
                key={days}
                onClick={() => period(days)}
                className={adminButtons.compact}
              >
                {days === 1 ? "Today" : `${days} days`}
              </button>
            ))}
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
          id="activity-filter-form"
          className={`space-y-4 p-5 ${filtersOpen ? "" : "hidden md:block"}`}
        >
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <label className="space-y-1.5 text-sm">
              <span className="block text-muted-foreground">From</span>
              <input
                type="date"
                value={draft.from}
                max={draft.to}
                onChange={(e) =>
                  setDraft((v) => ({ ...v, from: e.target.value }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2"
                required
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="block text-muted-foreground">To</span>
              <input
                type="date"
                value={draft.to}
                min={draft.from}
                onChange={(e) =>
                  setDraft((v) => ({ ...v, to: e.target.value }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2"
                required
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="block text-muted-foreground">Admin</span>
              <select
                value={draft.actor}
                onChange={(e) =>
                  setDraft((v) => ({ ...v, actor: e.target.value }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2"
              >
                <option value="">All admins</option>
                {actors.map((actor) => (
                  <option key={actor.pidUser} value={actor.pidUser}>
                    {[actor.userFirstname, actor.userLastname]
                      .filter(Boolean)
                      .join(" ") || actor.userEmail}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="block text-muted-foreground">Area</span>
              <select
                value={draft.module}
                onChange={(e) =>
                  setDraft((v) => ({ ...v, module: e.target.value }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2"
              >
                <option value="">All areas</option>
                {Object.entries(ACTIVITY_MODULES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid items-end gap-4 md:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr_auto]">
            <label className="space-y-1.5 text-sm">
              <span className="block text-muted-foreground">Outcome</span>
              <select
                value={draft.outcome}
                onChange={(e) =>
                  setDraft((v) => ({ ...v, outcome: e.target.value }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2"
              >
                <option value="">All outcomes</option>
                {Object.entries(outcomeLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="block text-muted-foreground">Record type</span>
              <select
                value={draft.source}
                onChange={(e) =>
                  setDraft((v) => ({ ...v, source: e.target.value }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2"
              >
                <option value="">All record types</option>
                {sources.map((source) => (
                  <option key={source}>{source}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="block text-muted-foreground">
                Action or reference
              </span>
              <AdminSearchInput
                showAction={false}
                value={draft.q}
                maxLength={120}
                onChange={(e) => setDraft((v) => ({ ...v, q: e.target.value }))}
                placeholder="Search an action, order or invoice reference"
              />
            </label>
            <button type="submit" className={adminButtons.primary}>
              <Search className="h-4 w-4" />
              Apply filters
            </button>
          </div>
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={draft.background === "1"}
              onChange={(e) =>
                setDraft((v) => ({
                  ...v,
                  background: e.target.checked ? "1" : "0",
                }))
              }
              className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
            />
            <span>
              Include background checks
              <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                Show historical procurement checks as well as operational
                actions. No records are deleted.
              </span>
            </span>
          </label>
        </form>
      </section>
      <p className="px-1 text-xs leading-5 text-muted-foreground">
        {filters.background === "1"
          ? "Showing operational actions and historical background checks."
          : "Routine background checks are hidden. Use filters to include them when reviewing the complete history."}
      </p>
      {error && (
        <div data-si-notice="error" role="alert">
          {error}
        </div>
      )}
      <section
        className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft"
        aria-busy={loading}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h2 className="font-semibold">Recorded activity</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {filters.from} — {filters.to} · All times WAT
              {active ? " · Filtered" : ""}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            {loading ? "Loading…" : `${events.length} records on this page`}
          </p>
        </div>
        {!loading && !error && events.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Activity className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-4 font-semibold">No activity in this view</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              Try a wider date range or fewer filters.
            </p>
          </div>
        ) : (
          <div
            className={`divide-y divide-border ${loading ? "opacity-50" : ""}`}
          >
            {events.map((event) => (
              <button
                key={event.key}
                type="button"
                onClick={() => setSelected(event)}
                className={
                  adminButtons.row +
                  " grid w-full gap-3 px-5 py-5 text-left md:grid-cols-[minmax(180px,1fr)_minmax(220px,2fr)_160px]"
                }
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {event.actorName ||
                      event.actorId ||
                      "System / unspecified actor"}
                  </p>
                  <p className="mt-1 truncate text-xs font-normal text-muted-foreground">
                    {event.actorEmail ||
                      event.actorId ||
                      "Identity not recorded in source"}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {event.action.replaceAll("_", " ")}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {ACTIVITY_MODULES[
                        event.module as keyof typeof ACTIVITY_MODULES
                      ] || event.module}
                    </span>
                    <span aria-hidden>·</span>
                    <span>{event.source}</span>
                  </div>
                  {event.targetId && (
                    <p className="mt-2 break-all font-mono text-xs text-muted-foreground">
                      {event.targetId}
                    </p>
                  )}
                </div>
                <div className="flex items-start justify-between gap-2 md:block md:text-right">
                  <span
                    className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${badge(event.outcome)}`}
                  >
                    {outcomeLabels[event.outcome] || event.outcome}
                  </span>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground md:mt-3">
                    {time(event.createdAt)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
          <p className="text-xs text-muted-foreground">
            {updated ? `Updated ${time(updated)} WAT` : "History is read-only"}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={!history.length || loading}
              onClick={() => {
                setCursor(history.at(-1) || "");
                setHistory((h) => h.slice(0, -1));
              }}
              className={adminButtons.outline}
            >
              <ArrowLeft className="h-4 w-4" />
              Newer
            </button>
            <button
              type="button"
              disabled={!next || loading}
              onClick={() => {
                setHistory((h) => [...h, cursor]);
                setCursor(next || "");
              }}
              className={adminButtons.outline}
            >
              Older
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </footer>
      </section>
      <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/20 p-4 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p>
            History cannot be edited or deleted here. Older records appear only
            where an audit trail already exists. An unconfirmed outcome means
            the action started but its final result was not recorded; check the
            underlying record before retrying.
          </p>
          {missing.length > 0 && (
            <p className="mt-2">
              Some older histories are unavailable in this environment:{" "}
              {missing.join(", ")}.
            </p>
          )}
        </div>
      </div>
      {selected && (
        <div
          className="fixed inset-0 z-[100] flex justify-end bg-black/50"
          onClick={() => setSelected(null)}
        >
          <section
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="activity-detail-title"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-card shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-border p-6">
              <div>
                <p className="text-xs text-muted-foreground">
                  {selected.source}
                </p>
                <h2
                  id="activity-detail-title"
                  className="mt-2 text-xl font-semibold"
                >
                  {selected.action.replaceAll("_", " ")}
                </h2>
              </div>
              <button
                ref={close}
                type="button"
                aria-label="Close activity details"
                onClick={() => setSelected(null)}
                className={adminButtons.icon}
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="space-y-6 overflow-y-auto p-6">
              <span
                className={`inline-block rounded-full px-3 py-1 text-sm ${badge(selected.outcome)}`}
              >
                {outcomeLabels[selected.outcome] || selected.outcome}
              </span>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">Performed by</dt>
                  <dd className="mt-1 font-medium">
                    {selected.actorName ||
                      selected.actorId ||
                      "System / unspecified actor"}
                  </dd>
                  <dd className="mt-1 break-all text-xs text-muted-foreground">
                    {selected.actorId || "Identity not recorded in source"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Started / recorded</dt>
                  <dd className="mt-1">{time(selected.createdAt)} WAT</dd>
                </div>
                {selected.finishedAt && (
                  <div>
                    <dt className="text-muted-foreground">Outcome recorded</dt>
                    <dd className="mt-1">{time(selected.finishedAt)} WAT</dd>
                  </div>
                )}
                {selected.targetId && (
                  <div>
                    <dt className="text-muted-foreground">
                      Affected reference
                    </dt>
                    <dd className="mt-1 break-all font-mono text-xs">
                      {selected.targetId}
                    </dd>
                  </div>
                )}
              </dl>
              <div className="rounded-xl border border-border p-4">
                <h3 className="mb-4 text-sm font-semibold">Recorded details</h3>
                <div className="text-sm">
                  <Details
                    value={readableDetails(selected)}
                    area={selected.module}
                  />
                </div>
              </div>
              {selected.route && (
                <details className="text-xs text-muted-foreground">
                  <DisclosureSummary className="cursor-pointer">
                    Request reference
                  </DisclosureSummary>
                  <p className="mt-3 break-all">
                    {selected.method} {selected.route} · HTTP{" "}
                    {selected.httpStatus || "unconfirmed"}
                  </p>
                  <p className="mt-2 break-all">{selected.key}</p>
                </details>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
