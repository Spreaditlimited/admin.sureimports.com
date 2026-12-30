"use client";

import { DisclosureSummary } from '@/components/ui/disclosure';
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import {
  paymentPeriodLabels,
  paymentRange,
  type PaymentPeriod,
  type PaidVolume,
} from "@/lib/financials/payment-policy";

import {
  filterFinancialRecords,
  pageFinancialRecords,
} from "@/lib/financials/record-view";
import PaymentPeriodSelector from "@/components/financials/PaymentPeriodSelector";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  RefreshCw,
  Search,
  Wallet,
  X,
} from "lucide-react";
import styles from "./Financials.module.css";

type Row = {
  id: string;
  source:
    | "legacy_payments"
    | "invoice_payments"
    | "invoice_payment_claims"
    | "payment_ledger"
    | "refunds";
  direction?: "IN" | "OUT";
  status:
    | "PENDING"
    | "COMPLETED"
    | "FAILED"
    | "REFUNDED"
    | "REVERSED"
    | "DISPUTED"
    | "CHARGEBACK"
    | "CANCELLED";
  settlementAmount?: number | null;
  settlementCurrency?: string | null;
  amount: number;
  currency: string;
  paymentMethod: string;
  reference: string;
  serviceName: string;
  serviceType:
    | "CORPORATE_GIFT"
    | "INVOICE"
    | "ORDER"
    | "PAY_SUPPLIER"
    | "LINESCOUT"
    | "OTHER"
    | "REFUND";
  links: Array<{ label: string; href: string }>;
  customer: {
    pidUser: string;
    name: string;
    email: string;
    phone: string;
  };
  createdAt: string;
};

type ExportStatus = "ALL" | Row["status"];
const exportStatusLabels: Record<ExportStatus, string> = {
  ALL: "All statuses",
  FAILED: "Failed",
  REFUNDED: "Refunded",
  REVERSED: "Reversed",
  DISPUTED: "Disputed",
  CHARGEBACK: "Chargeback",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
  PENDING: "Pending",
};

export default function FinancialsTable({
  initialPeriod = "all",
}: {
  initialPeriod?: PaymentPeriod;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const pageSize = 25;
  const [rows, setRows] = useState<Row[]>([]);
  const [pending, setPending] = useState(0);
  const [completed, setCompleted] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<PaymentPeriod>(initialPeriod);
  const [selectedPeriod, setSelectedPeriod] =
    useState<PaymentPeriod>(initialPeriod);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [appliedDates, setAppliedDates] = useState({ start: "", end: "" });
  const [rangeError, setRangeError] = useState("");
  const [paidVolume, setPaidVolume] = useState<PaidVolume | null>(null);
  const [asOf, setAsOf] = useState("");
  const [preview, setPreview] = useState<{ snapshotAt: string | null } | null>(
    null,
  );
  const [loadedKey, setLoadedKey] = useState("");
  const currentKey = JSON.stringify(
    period === "custom" ? [period, appliedDates] : [period],
  );
  const fetching = loading || (!error && loadedKey !== currentKey);
  const cached = useRef(new Map<string, { at: number; data: any }>());
  const [exportStatus, setExportStatus] = useState<ExportStatus>("ALL");

  useEffect(() => {
    const controller = new AbortController();
    const key = currentKey;
    const accept = (data: any) => {
      setLoadedKey(key);
      setRows(data.rows || []);
      setPending(Number(data.summary?.pending || 0));
      setCompleted(Number(data.summary?.completed || 0));
      setPaidVolume(data.summary?.paidVolume || null);
      setAsOf(data.generatedAt || "");
      setPreview(data.preview || null);
      setError(null);
      setLoading(false);
    };
    const hit = cached.current.get(key);
    if (hit && Date.now() - hit.at < 30_000) {
      accept(hit.data);
      return;
    }
    const run = async () => {
      try {
        setLoading(true);
        setError(null);
        const params = new URLSearchParams();
        params.set("period", period);
        if (period === "custom") {
          params.set("startDate", appliedDates.start);
          params.set("endDate", appliedDates.end);
        }
        const res = await fetch(
          `/api/financials/payments?${params.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok || data?.statusx !== "SUCCESS") {
          throw new Error(data?.message || "Failed to load financial payments");
        }
        accept(data);
        if ((data.rows?.length || 0) <= 2000) {
          cached.current.set(key, { at: Date.now(), data });
          while (cached.current.size > 4)
            cached.current.delete(cached.current.keys().next().value!);
        }
      } catch (e: any) {
        if (!controller.signal.aborted)
          setError(e.message || "Failed to load financial payments");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void run();
    return () => controller.abort();
  }, [period, appliedDates, currentKey, refreshVersion]);

  const fmtMoney = (amount: number, currency: string) => {
    try {
      return new Intl.NumberFormat(
        currency.toUpperCase() === "NGN" ? "en-NG" : "en-US",
        {
          style: "currency",
          currency,
        },
      ).format(amount || 0);
    } catch {
      return `${currency || "UNSPECIFIED"} ${(amount || 0).toFixed(2)}`;
    }
  };

  const sourceLabel = useMemo(
    () => ({
      legacy_payments: "Website payment",
      invoice_payments: "Invoice payment",
      invoice_payment_claims: "Invoice Claim",
      payment_ledger: "LineScout",
      refunds: "Refund paid",
    }),
    [],
  );

  const filteredRows = useMemo(
    () => filterFinancialRecords(rows, exportStatus, search, sourceLabel),
    [rows, exportStatus, search, sourceLabel],
  );
  const { pages, currentPage, visibleRows } = pageFinancialRecords(
    filteredRows,
    page,
    pageSize,
  );
  const exportRows = filteredRows.map((row) => ({
    timestamp: row.createdAt
      ? new Date(row.createdAt).toLocaleString("en-GB", {
          timeZone: "Africa/Lagos",
        })
      : "Date not recorded",
    status: row.status,
    source: sourceLabel[row.source],
    sourceLinks: (row.links || [])
      .map((l) => `${l.label}: ${l.href}`)
      .join(" | "),
    amount: `${row.currency} ${new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(row.amount)}`,
    method: row.paymentMethod,
    reference: row.reference,
    service: row.serviceName,
    serviceType: row.serviceType,
    customerName: row.customer.name,
    customerEmail: row.customer.email,
    customerPhone: row.customer.phone,
    customerId: row.customer.pidUser,
  }));

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    if (!exportRows.length) return;
    const headers = [
      "Timestamp",
      "Status",
      "Source",
      "Source Links",
      "Amount",
      "Method",
      "Reference",
      "Service",
      "Service Type",
      "Customer Name",
      "Customer Email",
      "Customer Phone",
      "Customer ID",
    ];
    const lines = [
      headers.join(","),
      ...exportRows.map((r) =>
        [
          r.timestamp,
          r.status,
          r.source,
          r.sourceLinks,
          r.amount,
          r.method,
          r.reference,
          r.service,
          r.serviceType,
          r.customerName,
          r.customerEmail,
          r.customerPhone,
          r.customerId,
        ]
          .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
          .join(","),
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join("\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    downloadBlob(
      blob,
      `financials-${exportStatus.toLowerCase()}-${period}-${new Date().toISOString().slice(0, 19)}.csv`,
    );
  };

  const handleExportPdf = async () => {
    if (!exportRows.length) return;
    const jsPDFModule = await import("jspdf");
    const autoTableModule = await import("jspdf-autotable");
    const doc = new jsPDFModule.jsPDF({
      orientation: "landscape",
      unit: "pt",
      format: "a4",
    });
    const autoTable = (autoTableModule as any).default;
    doc.setFontSize(12);
    doc.text(`Financial Records — ${exportStatusLabels[exportStatus]}`, 40, 34);
    doc.setFontSize(9);
    doc.text(
      `Period: ${appliedLabel}${search ? " | Search: " + search.slice(0, 80) : ""}`,
      40,
      50,
    );
    doc.text(
      `Generated: ${new Date().toLocaleString("en-GB", { timeZone: "Africa/Lagos" })} WAT`,
      40,
      64,
    );
    autoTable(doc, {
      startY: 76,
      head: [
        [
          "Timestamp",
          "Status",
          "Source",
          "Amount",
          "Method",
          "Reference",
          "Service",
          "Service Type",
          "Customer",
        ],
      ],
      body: exportRows.map((r) => [
        r.timestamp,
        r.status,
        r.source,
        r.amount,
        r.method,
        r.reference,
        r.service,
        r.serviceType,
        `${r.customerName}\n${r.customerEmail}\n${r.customerPhone}`,
      ]),
      styles: { fontSize: 8, cellPadding: 4, valign: "top" },
      headStyles: { fillColor: [31, 41, 55] },
      margin: { left: 32, right: 32 },
      columnStyles: { 3: { halign: "right" } },
    });
    doc.save(
      `financials-${exportStatus.toLowerCase()}-${period}-${new Date().toISOString().slice(0, 19)}.pdf`,
    );
  };

  const appliedLabel =
    period === "custom"
      ? `${appliedDates.start} to ${appliedDates.end}`
      : paymentPeriodLabels[period];
  const range = paymentRange(
    period,
    new Date(asOf || Date.now()),
    appliedDates.start,
    appliedDates.end,
  );
  const dateLabel = (date: Date) =>
    date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Africa/Lagos",
    });
  const rangeLabel =
    range.from && range.to
      ? `${dateLabel(range.from)} – ${dateLabel(new Date(+range.to - (period === "custom" ? 1 : 0)))} · WAT`
      : "All available history";
  const refresh = () => {
    cached.current.clear();
    setLoading(true);
    setRefreshVersion((value) => value + 1);
  };
  const displayCount = (value: number) =>
    fetching || error ? "—" : new Intl.NumberFormat("en-NG").format(value);
  const nice = (value: string) =>
    value
      .toLowerCase()
      .replaceAll("_", " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Payments & records</p>
          <h1>Financials</h1>
          <p>
            Track receipts, review pending payments and manage your financial
            records.
          </p>
        </div>
        <button
          type="button"
          className={styles.button}
          onClick={refresh}
          disabled={fetching}
        >
          <RefreshCw
            size={16}
            className={fetching ? styles.spinning : undefined}
            aria-hidden="true"
          />
          Refresh records
        </button>
      </header>
      {preview && (
        <p className={styles.preview}>
          Local preview · sanitized payment history
          {preview.snapshotAt
            ? ` as of ${new Date(preview.snapshotAt).toLocaleString("en-GB", { timeZone: "Africa/Lagos" })} WAT`
            : ""}
          . Customer details and references are anonymized.
        </p>
      )}
      <section className={styles.periodSection} aria-label="Reporting period">
        <div className={styles.periodHeading}>
          <div>
            <span className={styles.eyebrow}>Reporting period</span>
            <h2>{appliedLabel}</h2>
            <p>{rangeLabel}</p>
          </div>
          <span className={styles.timeNote}>Nigeria time · WAT</span>
        </div>
        <PaymentPeriodSelector
          toolbar
          value={selectedPeriod}
          options={["today", "7d", "30d", "60d", "90d", "ytd", "all", "custom"]}
          onChange={(next) => {
            setSelectedPeriod(next);
            setRangeError("");
            setPage(1);
            if (next !== "custom") setPeriod(next);
          }}
        />
        {selectedPeriod === "custom" && (
          <div className={styles.customRange}>
            <label>
              Start date
              <input
                aria-label="Payment range start date"
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </label>
            <label>
              End date
              <input
                aria-label="Payment range end date"
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </label>
            <button
              type="button"
              className={`${styles.button} ${styles.primaryButton}`}
              onClick={() => {
                try {
                  paymentRange("custom", new Date(), startDate, endDate);
                  setRangeError("");
                  setAppliedDates({ start: startDate, end: endDate });
                  setPeriod("custom");
                  setPage(1);
                } catch (cause) {
                  setRangeError((cause as Error).message);
                }
              }}
            >
              Apply range
            </button>
            <span className={styles.hint}>
              Dates apply when you select Apply range.
            </span>
          </div>
        )}
        {rangeError && (
          <p role="alert" className={styles.error}>
            {rangeError}
          </p>
        )}
        <p className={styles.hint}>
          Day presets cover the preceding 24-hour periods. Calendar dates use
          WAT.
        </p>
      </section>
      {error && (
        <div className={styles.error} role="alert">
          <strong>Records could not be loaded.</strong> {error}{" "}
          <button type="button" onClick={refresh}>
            Try again
          </button>
        </div>
      )}
      <section
        className={styles.summary}
        aria-label="Payment summary for the selected period"
        aria-live="polite"
        aria-busy={fetching}
      >
        <div className={styles.received}>
          <span className={styles.summaryLabel}>
            <Wallet size={17} aria-hidden="true" />
            Payments received
          </span>
          <strong className={styles.amount}>
            {fetching
              ? "Loading…"
              : error
                ? "Unavailable"
                : paidVolume?.totalNgn === null
                  ? "NGN equivalent unavailable"
                  : fmtMoney(paidVolume?.totalNgn || 0, "NGN")}
          </strong>
          <span className={styles.hint}>
            {fetching || error
              ? "Completed incoming payments"
              : `${displayCount(paidVolume?.count || 0)} completed incoming payments · ${appliedLabel}`}
          </span>
        </div>
        <dl className={styles.recordCounts}>
          <div>
            <dt>Total records</dt>
            <dd>{displayCount(rows.length)}</dd>
          </div>
          <div>
            <dt>Pending</dt>
            <dd>{displayCount(pending)}</dd>
          </div>
          <div>
            <dt>Completed records</dt>
            <dd>{displayCount(completed)}</dd>
          </div>
        </dl>
      </section>
      {!fetching && !error && (
        <div className={styles.summaryFooter}>
          <details className={styles.calculation}>
            <DisclosureSummary>How this total is calculated</DisclosureSummary>
            <div>
              <p>
                Completed incoming payments only. Pending payments, failed or
                reversed records and outgoing refunds are excluded. Recorded
                settlements are used where available; other currencies use the
                current configured exchange rate.
              </p>
              <p>
                Amounts included:{" "}
                {Object.entries(paidVolume?.byCurrency || {})
                  .map(([currency, amount]) => fmtMoney(amount, currency))
                  .join(" + ") || "No completed incoming payments."}
              </p>
              <p>
                Completed records also include completed refund payouts, so that
                count can differ from incoming payments.
              </p>
            </div>
          </details>
          {asOf && (
            <span className={styles.hint}>
              Updated{" "}
              {new Date(asOf).toLocaleString("en-GB", {
                timeZone: "Africa/Lagos",
              })}{" "}
              WAT
            </span>
          )}
        </div>
      )}
      {!fetching && !error && !!paidVolume?.unconverted && (
        <p className={styles.error} role="status">
          An exchange rate is missing for {paidVolume.unconverted} payments.
          Open the calculation details to see recorded currencies.
        </p>
      )}
      <section
        className={styles.records}
        aria-labelledby="transactions-heading"
      >
        <div className={styles.recordsHeading}>
          <div>
            <h2 id="transactions-heading">Transactions</h2>
            <p>
              {fetching
                ? "Loading records…"
                : error
                  ? "Records unavailable"
                  : `${filteredRows.length.toLocaleString("en-NG")} of ${rows.length.toLocaleString("en-NG")} records · ${appliedLabel}`}
            </p>
          </div>
          <div className={styles.exports}>
            <button
              type="button"
              className={styles.button}
              onClick={handleExportCsv}
              disabled={fetching || !!error || !exportRows.length}
            >
              <Download size={15} aria-hidden="true" />
              CSV
            </button>
            <button
              type="button"
              className={styles.button}
              onClick={handleExportPdf}
              disabled={fetching || !!error || !exportRows.length}
            >
              <FileText size={15} aria-hidden="true" />
              PDF
            </button>
          </div>
        </div>
        <div className={styles.tableToolbar}>
          <div className={styles.search}>
            <AdminSearchInput
              showAction={false}
              type="search"
              aria-label="Search financial records"
              placeholder="Search customer, reference or service…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
          <label className={styles.statusFilter}>
            <span>Status</span>
            <select
              aria-label="Filter transactions by status"
              value={exportStatus}
              onChange={(event) => {
                setExportStatus(event.target.value as ExportStatus);
                setPage(1);
              }}
            >
              {Object.entries(exportStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {(search || exportStatus !== "ALL") && (
            <button
              type="button"
              className={styles.clearButton}
              onClick={() => {
                setSearch("");
                setExportStatus("ALL");
                setPage(1);
              }}
            >
              <X size={14} aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
        <p className={styles.exportNote}>
          Search and status filter the records and exports. Exports include all
          matches across every page. The payment summary above covers the full
          selected period.
        </p>
        <div
          className={styles.tableWrap}
          tabIndex={0}
          role="region"
          aria-label="Financial transaction records"
        >
          <table className={styles.table}>
            <thead>
              <tr>
                {[
                  "Transaction",
                  "Customer",
                  "Amount",
                  "Status",
                  "Date · WAT",
                ].map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(fetching || error || !filteredRows.length) && (
                <tr>
                  <td colSpan={5} className={styles.empty}>
                    <Wallet size={24} aria-hidden="true" />
                    <strong>
                      {fetching
                        ? "Loading transactions…"
                        : error
                          ? "Records unavailable"
                          : rows.length
                            ? "No matching transactions"
                            : "No transactions in this period"}
                    </strong>
                    <span>
                      {error
                        ? "Use Refresh records to try again."
                        : !fetching && rows.length
                          ? "Try another search or clear the filters."
                          : !fetching
                            ? "Choose another period to see more activity."
                            : "Preparing your financial records."}
                    </span>
                  </td>
                </tr>
              )}
              {!fetching &&
                !error &&
                visibleRows.map((row) => (
                  <tr key={`${row.source}-${row.id}`}>
                    <td className={styles.transactionCell}>
                      <div className={styles.transactionTitle}>
                        <span className={styles.directionIcon}>
                          {row.direction === "OUT" ? (
                            <ArrowUpRight size={16} aria-label="Money out" />
                          ) : (
                            <ArrowDownLeft
                              size={16}
                              aria-label="Incoming payment record"
                            />
                          )}
                        </span>
                        <strong>
                          {row.serviceName || sourceLabel[row.source]}
                        </strong>
                      </div>
                      <span className={styles.source}>
                        {sourceLabel[row.source]}
                      </span>
                      <code className={styles.reference} title={row.reference}>
                        {row.reference || "No reference recorded"}
                      </code>
                      {!!row.links?.length && (
                        <div className={styles.links}>
                          {row.links.map((link) => (
                            <a key={`${row.id}-${link.label}`} href={link.href}>
                              {link.label}
                              <ArrowUpRight size={12} aria-hidden="true" />
                            </a>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className={styles.customerCell} data-label="Customer">
                      <strong>{row.customer.name || "Customer"}</strong>
                      {row.customer.email && <span>{row.customer.email}</span>}
                      {row.customer.phone &&
                        row.customer.phone !== "N/A" &&
                        row.customer.phone !== row.customer.email && (
                          <span>{row.customer.phone}</span>
                        )}
                      <details className={styles.customerDetails}>
                        <DisclosureSummary>Customer ID</DisclosureSummary>
                        <code>{row.customer.pidUser}</code>
                      </details>
                    </td>
                    <td className={styles.amountCell} data-label="Amount">
                      <strong>{fmtMoney(row.amount, row.currency)}</strong>
                      <span>{nice(row.paymentMethod || "Not recorded")}</span>
                      {row.settlementAmount != null &&
                        row.settlementCurrency && (
                          <span>
                            Settled{" "}
                            {fmtMoney(
                              row.settlementAmount,
                              row.settlementCurrency,
                            )}
                          </span>
                        )}
                      {row.direction === "OUT" && (
                        <span className={styles.outgoing}>
                          Money out · refund
                        </span>
                      )}
                    </td>
                    <td className={styles.statusCell}>
                      <span className={styles.badge} data-status={row.status}>
                        {nice(row.status)}
                      </span>
                    </td>
                    <td className={styles.dateCell}>
                      <span>
                        {row.createdAt
                          ? new Date(row.createdAt).toLocaleDateString(
                              "en-GB",
                              {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                                timeZone: "Africa/Lagos",
                              },
                            )
                          : "Date not recorded"}
                      </span>
                      {row.createdAt && (
                        <small>
                          {new Date(row.createdAt).toLocaleTimeString("en-GB", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: "Africa/Lagos",
                          })}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <footer className={styles.pagination}>
          <span role="status">
            {fetching
              ? "Loading records…"
              : error
                ? "Records unavailable"
                : filteredRows.length
                  ? `Showing ${((currentPage - 1) * pageSize + 1).toLocaleString("en-NG")}–${Math.min(currentPage * pageSize, filteredRows.length).toLocaleString("en-NG")} of ${filteredRows.length.toLocaleString("en-NG")} matches`
                  : "0 matching records"}
          </span>
          <div>
            <button
              type="button"
              className={styles.button}
              aria-label="Previous transaction page"
              disabled={fetching || !!error || currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span>
              Page {currentPage} of {pages}
            </span>
            <button
              type="button"
              className={styles.button}
              aria-label="Next transaction page"
              disabled={fetching || !!error || currentPage >= pages}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
