"use client";

import PaymentPeriodSelector from "@/components/financials/PaymentPeriodSelector";
import {
  paymentPeriodLabels,
  paymentRange,
  volumePeriods,
  type VolumePeriod,
} from "@/lib/financials/payment-policy";
import type { OverviewActivity } from "@/lib/financials/overview-activity";
import { useAuth } from "@/lib/AuthContext";
import { hasServiceAccess } from "@/lib/accessControl";
import {
  ArrowRight,
  CreditCard,
  MessageSquare,
  Package,
  RefreshCw,
  ShoppingBag,
  Users,
  UserPlus,
  Layers3,
  PackagePlus,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./DashboardOverview.module.css";

interface DashboardStats {
  totalCustomers: number;
  activeCustomers: number;
  activeOrders: number;
  storeProducts: number;
  completedPayments: number;
  pendingPayments: number;
  pendingPaySupplier: number;
  issuedInvoices: number;
  totalAffiliates: number;
  totalPaySmallSmall: number;
  completedPaySmallSmall: number;
  paidVolume: {
    asOf: string;
    periods: Record<
      VolumePeriod,
      {
        totalNgn: number | null;
        count: number;
        unconverted: number;
      }
    >;
  };
  activity: {
    periods: Record<VolumePeriod, OverviewActivity>;
    liveProducts: number;
  };
  preview?: { snapshotAt: string | null } | null;
  generatedAt: string;
  totalRevenue: number | null;
  recentOrders: number;
}

const formatCount = new Intl.NumberFormat("en-US");

function StatusCard({
  label,
  value,
  detail,
  icon: Icon,
  href,
}: {
  label: string;
  value: number | string;
  detail: string;
  icon: LucideIcon;
  href?: string;
}) {
  const body = (
    <>
      <span className={styles.statLabel}>
        <Icon size={18} aria-hidden="true" />
        {label}
      </span>
      <strong
        title={typeof value === "string" ? value : undefined}
        className={typeof value === "string" ? styles.moneyValue : undefined}
      >
        {typeof value === "number" ? formatCount.format(value) : value}
      </strong>
      <span className={styles.statDetail}>
        {detail}
        {href && <ArrowRight size={15} aria-hidden="true" />}
      </span>
    </>
  );
  return href ? (
    <Link href={href} className={`${styles.stat} ${styles.statLink}`}>
      {body}
    </Link>
  ) : (
    <div className={styles.stat}>{body}</div>
  );
}

function ActionRow({
  href,
  title,
  detail,
  icon: Icon,
}: {
  href: string;
  title: string;
  detail: string;
  icon: LucideIcon;
}) {
  return (
    <Link className={styles.action} href={href}>
      <span className={styles.icon}>
        <Icon size={21} aria-hidden="true" />
      </span>
      <span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
      <ArrowRight size={18} aria-hidden="true" />
    </Link>
  );
}

function ActivityMetric({
  label,
  value,
  icon: Icon,
  href,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  href?: string;
}) {
  const content = (
    <>
      <span className={styles.activityIcon}>
        <Icon size={18} aria-hidden="true" />
      </span>
      <dl>
        <dt>{label}</dt>
        <dd>{formatCount.format(value)}</dd>
      </dl>
      {href && (
        <ArrowRight
          className={styles.metricArrow}
          size={16}
          aria-hidden="true"
        />
      )}
    </>
  );
  return href ? (
    <Link
      className={`${styles.activityMetric} ${styles.activityLink}`}
      aria-label={`${label}: ${formatCount.format(value)}`}
      href={href}
    >
      {content}
    </Link>
  ) : (
    <div className={styles.activityMetric}>{content}</div>
  );
}

export function DashboardContent() {
  const { user } = useAuth();
  const [period, setPeriod] = useState<VolumePeriod>("30d");
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  const isAdmin =
    user?.userEmail === "nkwochatochukwu@gmail.com" ||
    user?.userEmail === "atsuemmanuel@gmail.com";
  const can = (key: Parameters<typeof hasServiceAccess>[0]) =>
    hasServiceAccess(key, user?.userStatus, user?.serviceKeys || []);

  const loadStats = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setError(false);
    try {
      const response = await fetch("/api/dashboard/stats", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok)
        throw new Error(`Dashboard statistics returned ${response.status}`);
      const data = (await response.json()) as DashboardStats;
      if (controller.signal.aborted) return;
      setStats(data);
      setUpdatedAt(new Date(data.generatedAt));
    } catch (cause) {
      if (controller.signal.aborted) return;
      console.error("Failed to fetch dashboard statistics:", cause);
      setError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
    return () => requestRef.current?.abort();
  }, [loadStats]);

  const selected = stats?.activity.periods[period];
  const volume = stats?.paidVolume.periods[period];
  const range = stats
    ? paymentRange(period, new Date(stats.generatedAt))
    : null;
  const dateLabel = (date: Date) =>
    date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Africa/Lagos",
    });
  const periodDetail =
    range?.from && range.to
      ? `${dateLabel(range.from)} – ${dateLabel(range.to)} · WAT`
      : "All available history";
  const money =
    volume?.totalNgn == null
      ? "FX unavailable"
      : new Intl.NumberFormat("en-NG", {
          style: "currency",
          currency: "NGN",
          maximumFractionDigits: 2,
        }).format(volume.totalNgn);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Your workspace</p>
          <h1>
            {user?.userFirstname
              ? `Welcome back, ${user.userFirstname}.`
              : "Welcome to your dashboard."}
          </h1>
          <p>
            See payment activity, orders, customers and work needing attention.
          </p>
        </div>
        <button
          type="button"
          className={styles.refresh}
          onClick={() => void loadStats()}
          disabled={loading}
        >
          <RefreshCw
            size={16}
            className={loading ? styles.spinning : undefined}
            aria-hidden="true"
          />{" "}
          Refresh overview
        </button>
      </header>

      {error && (
        <div className={styles.error} role="alert">
          <div>
            <strong>Dashboard figures are unavailable</strong>
            <p>The statistics could not be loaded. Please try again.</p>
          </div>
          <button
            type="button"
            className={styles.refresh}
            onClick={() => void loadStats()}
          >
            Try again
          </button>
        </div>
      )}

      {loading && !stats && (
        <div
          className={styles.loading}
          role="status"
          aria-label="Loading dashboard statistics"
        >
          {Array.from({ length: 4 }, (_, index) => (
            <div className={styles.skeleton} key={index} />
          ))}
        </div>
      )}

      {!error && stats && (
        <>
          <section aria-labelledby="business-overview">
            <div className={styles.sectionHeading}>
              <h2 id="business-overview">Business at a glance</h2>
              {isAdmin && (
                <Link href="/dashboard/financials">
                  View financials <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
            </div>
            {stats.preview && (
              <p className={styles.previewNote}>
                Local preview database
                {stats.preview.snapshotAt
                  ? ` · sanitized payment history as of ${new Date(stats.preview.snapshotAt).toLocaleString("en-GB", { timeZone: "Africa/Lagos" })} WAT`
                  : " · payment history has not been loaded"}
                . Other local records may be incomplete.
              </p>
            )}
            <div className={styles.reportingBar}>
              <div className={styles.reportingLabel}>
                <span>Reporting period</span>
                <strong>{paymentPeriodLabels[period]}</strong>
                <small>{periodDetail}</small>
              </div>
              <PaymentPeriodSelector
                toolbar
                label="Business overview reporting period"
                value={period}
                options={volumePeriods}
                onChange={(value) => setPeriod(value as VolumePeriod)}
              />
            </div>
            <div className={styles.stats} aria-live="polite" aria-atomic="true">
              {isAdmin && (
                <StatusCard
                  label="Payments received"
                  value={money}
                  detail={`${formatCount.format(volume?.count || 0)} completed incoming payments`}
                  icon={Wallet}
                  href={`/dashboard/financials?period=${period}`}
                />
              )}
              <StatusCard
                label="Orders created"
                value={selected?.orders || 0}
                detail={`${formatCount.format(selected?.activeOrders || 0)} currently in progress`}
                icon={ShoppingBag}
                href={can("procurement") ? "/dashboard/procurement" : undefined}
              />
              <StatusCard
                label="Customers joined"
                value={selected?.customers || 0}
                detail={`${formatCount.format(selected?.verifiedCustomers || 0)} currently verified`}
                icon={Users}
                href={
                  can("customer_accounts")
                    ? "/dashboard/customer-accounts/customers"
                    : undefined
                }
              />
              <StatusCard
                label="Invoices issued"
                value={selected?.invoices || 0}
                detail="Issued in this period, including paid"
                icon={CreditCard}
                href={can("invoicing") ? "/dashboard/invoicing" : undefined}
              />
            </div>
            <div
              className={styles.periodSummary}
              role="group"
              aria-label="Additional activity in the selected period"
            >
              <ActivityMetric
                icon={UserPlus}
                label="New affiliates"
                value={selected?.affiliates || 0}
              />
              <ActivityMetric
                icon={Layers3}
                label="PaySmallSmall plans started"
                value={selected?.plans || 0}
              />
              <ActivityMetric
                icon={PackagePlus}
                label="New shop listings"
                value={selected?.products || 0}
              />
            </div>
            <p className={styles.dataNote}>
              All figures above follow the reporting period. Payment totals
              exclude pending payments and outgoing refunds; recorded
              settlements or current FX apply. Historical records may be
              incomplete.
            </p>
          </section>

          <section
            className={styles.attentionPanel}
            aria-labelledby="attention-heading"
          >
            <div className={styles.attentionHeading}>
              <h2 id="attention-heading">Operations now</h2>
              <span>Current position · all dates</span>
            </div>
            <div className={styles.attentionItems}>
              {isAdmin && (
                <ActivityMetric
                  icon={CreditCard}
                  label="Outstanding payments"
                  value={stats.pendingPayments}
                  href="/dashboard/financials?period=all"
                />
              )}
              <ActivityMetric
                icon={ShoppingBag}
                label="Orders in progress"
                value={stats.activeOrders}
                href={can("procurement") ? "/dashboard/procurement" : undefined}
              />
              {can("store_mgt") && (
                <ActivityMetric
                  icon={Package}
                  label="Live shop listings"
                  value={stats.storeProducts}
                  href="/dashboard/store/view"
                />
              )}
            </div>
          </section>

          <div className={styles.columns}>
            <section
              className={styles.panel}
              aria-labelledby="workspaces-heading"
            >
              <div className={styles.sectionHeading}>
                <h2 id="workspaces-heading">What would you like to manage?</h2>
              </div>
              {can("procurement") && (
                <ActionRow
                  href="/dashboard/procurement?status=pending"
                  title="Procurement orders"
                  detail="Review purchases and move customer orders forward."
                  icon={ShoppingBag}
                />
              )}
              {can("store_mgt") && (
                <ActionRow
                  href="/dashboard/store-sales"
                  title="Store orders"
                  detail="Follow gadget and vehicle sales through fulfilment."
                  icon={Package}
                />
              )}
              {can("pay_supplier") && (
                <ActionRow
                  href="/dashboard/pay-supplier"
                  title="Supplier payments"
                  detail="Review requests to pay suppliers in China."
                  icon={Wallet}
                />
              )}
              {!can("procurement") &&
                !can("store_mgt") &&
                !can("pay_supplier") && (
                  <p className={styles.updated}>
                    Your assigned workspaces are available in the sidebar.
                  </p>
                )}
            </section>

            <aside
              className={styles.panel}
              aria-labelledby="quick-access-heading"
            >
              <div className={styles.sectionHeading}>
                <h2 id="quick-access-heading">Quick access</h2>
              </div>
              {can("customer_accounts") && (
                <Link
                  className={styles.shortcut}
                  href="/dashboard/customer-accounts/customers"
                >
                  <Users size={18} aria-hidden="true" />
                  Customers
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
              {can("store_mgt") && (
                <Link className={styles.shortcut} href="/dashboard/store/view">
                  <Package size={18} aria-hidden="true" />
                  Store products
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
              {can("customer_support") && (
                <Link className={styles.shortcut} href="/dashboard/support">
                  <MessageSquare size={18} aria-hidden="true" />
                  Customer support
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
              {isAdmin && (
                <Link className={styles.shortcut} href="/dashboard/financials">
                  <CreditCard size={18} aria-hidden="true" />
                  Financials
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
              <div className={styles.help}>
                <h3>Looking for a specific record?</h3>
                <p>
                  Use the search field at the top to find an order, customer or
                  invoice.
                </p>
              </div>
            </aside>
          </div>

          {updatedAt && (
            <p className={styles.updated} aria-live="polite">
              Updated{" "}
              {updatedAt.toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
