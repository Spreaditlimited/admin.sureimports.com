"use client"

import { useAuth } from "@/lib/AuthContext"
import { hasServiceAccess } from "@/lib/accessControl"
import {
  ArrowRight,
  CreditCard,
  MessageSquare,
  Package,
  RefreshCw,
  ShoppingBag,
  Users,
  Wallet,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import styles from "./DashboardOverview.module.css"

interface DashboardStats {
  totalCustomers: number
  activeCustomers: number
  activeOrders: number
  storeProducts: number
  completedPayments: number
  pendingPayments: number
  pendingPaySupplier: number
  issuedInvoices: number
  totalAffiliates: number
  totalPaySmallSmall: number
  completedPaySmallSmall: number
  totalRevenue: number
  recentOrders: number
}

const formatCount = new Intl.NumberFormat("en-US")
const formatNaira = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 2,
})

function StatusCard({
  label,
  value,
  detail,
  icon: Icon,
  href,
}: {
  label: string
  value: number | string
  detail: string
  icon: LucideIcon
  href?: string
}) {
  const body = (
    <>
      <span className={styles.statLabel}><Icon size={18} aria-hidden="true" />{label}</span>
      <strong className={typeof value === "string" ? styles.moneyValue : undefined}>{typeof value === "number" ? formatCount.format(value) : value}</strong>
      <span className={styles.statDetail}>{detail}{href && <ArrowRight size={15} aria-hidden="true" />}</span>
    </>
  )
  return href ? (
    <Link href={href} className={`${styles.stat} ${styles.statLink}`}>{body}</Link>
  ) : (
    <div className={styles.stat}>{body}</div>
  )
}

function ActionRow({
  href,
  title,
  detail,
  icon: Icon,
}: {
  href: string
  title: string
  detail: string
  icon: LucideIcon
}) {
  return (
    <Link className={styles.action} href={href}>
      <span className={styles.icon}><Icon size={21} aria-hidden="true" /></span>
      <span><strong>{title}</strong><small>{detail}</small></span>
      <ArrowRight size={18} aria-hidden="true" />
    </Link>
  )
}

function SummaryItem({ label, value }: { label: string; value: string | number }) {
  return (
    <div className={styles.summaryItem}>
      <span>{label}</span>
      <strong>{typeof value === "number" ? formatCount.format(value) : value}</strong>
    </div>
  )
}

export function DashboardContent() {
  const { user } = useAuth()
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const requestRef = useRef<AbortController | null>(null)

  const isAdmin = user?.userEmail === "nkwochatochukwu@gmail.com" || user?.userEmail === "atsuemmanuel@gmail.com"
  const can = (key: Parameters<typeof hasServiceAccess>[0]) =>
    hasServiceAccess(key, user?.userStatus, user?.serviceKeys || [])

  const loadStats = useCallback(async () => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setLoading(true)
    setError(false)
    try {
      const response = await fetch("/api/dashboard/stats", {
        cache: "no-store",
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`Dashboard statistics returned ${response.status}`)
      const data = (await response.json()) as DashboardStats
      if (controller.signal.aborted) return
      setStats(data)
      setUpdatedAt(new Date())
    } catch (cause) {
      if (controller.signal.aborted) return
      console.error("Failed to fetch dashboard statistics:", cause)
      setError(true)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadStats()
    return () => requestRef.current?.abort()
  }, [loadStats])

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Your workspace</p>
          <h1>{user?.userFirstname ? `Welcome back, ${user.userFirstname}.` : "Welcome to your dashboard."}</h1>
          <p>See payment activity, orders, customers and work needing attention.</p>
        </div>
        <button type="button" className={styles.refresh} onClick={() => void loadStats()} disabled={loading}>
          <RefreshCw size={16} className={loading ? styles.spinning : undefined} aria-hidden="true" /> Refresh overview
        </button>
      </header>

      {error && (
        <div className={styles.error} role="alert">
          <div><strong>Dashboard figures are unavailable</strong><p>The statistics could not be loaded. Please try again.</p></div>
          <button type="button" className={styles.refresh} onClick={() => void loadStats()}>Try again</button>
        </div>
      )}

      {loading && !stats && (
        <div className={styles.loading} role="status" aria-label="Loading dashboard statistics">
          {Array.from({ length: 4 }, (_, index) => <div className={styles.skeleton} key={index} />)}
        </div>
      )}

      {!loading && !error && stats && (
        <>
          <section aria-labelledby="business-overview">
            <div className={styles.sectionHeading}>
              <h2 id="business-overview">Business at a glance</h2>
              {isAdmin && <Link href="/dashboard/financials">View financials <ArrowRight size={16} aria-hidden="true" /></Link>}
            </div>
            <div className={styles.stats}>
              {isAdmin && <StatusCard label="Recorded paid volume" value={formatNaira.format(stats.totalRevenue)} detail="Gross completed payments · current FX" icon={Wallet} href="/dashboard/financials" />}
              {isAdmin && <StatusCard label="Pending payments" value={stats.pendingPayments} detail="Require payment follow-up" icon={CreditCard} href="/dashboard/financials" />}
              <StatusCard label="Active orders" value={stats.activeOrders} detail="In the current workflow" icon={Package} />
              <StatusCard label="Customers" value={stats.totalCustomers} detail="Registered accounts in the database" icon={Users} href={can("customer_accounts") ? "/dashboard/customer-accounts/customers" : undefined} />
              {isAdmin && <StatusCard label="Completed payments" value={stats.completedPayments} detail="Recorded paid transactions" icon={CreditCard} href="/dashboard/financials" />}
              <StatusCard label="New orders" value={stats.recentOrders} detail="Created in the last 30 days" icon={ShoppingBag} />
              <StatusCard label="Issued Invoices" value={stats.issuedInvoices} detail="Issued to customers, including paid" icon={CreditCard} href={can("invoicing") ? "/dashboard/invoicing" : undefined} />
              <StatusCard label="Shop products" value={stats.storeProducts} detail="Currently visible in the shop" icon={Package} href={can("store_mgt") ? "/dashboard/store/view" : undefined} />
            </div>
            <p className={styles.dataNote}>Historical totals reflect records currently available. Activity before the website rebuild may be incomplete.</p>
          </section>

          <div className={styles.columns}>
            <section className={styles.panel} aria-labelledby="workspaces-heading">
              <div className={styles.sectionHeading}><h2 id="workspaces-heading">What would you like to manage?</h2></div>
              {can("procurement") && <ActionRow href="/dashboard/procurement?status=pending" title="Procurement orders" detail="Review purchases and move customer orders forward." icon={ShoppingBag} />}
              {can("store_mgt") && <ActionRow href="/dashboard/store-sales" title="Store orders" detail="Follow gadget and vehicle sales through fulfilment." icon={Package} />}
              {can("pay_supplier") && <ActionRow href="/dashboard/pay-supplier" title="Supplier payments" detail="Review requests to pay suppliers in China." icon={Wallet} />}
              {!can("procurement") && !can("store_mgt") && !can("pay_supplier") && <p className={styles.updated}>Your assigned workspaces are available in the sidebar.</p>}
            </section>

            <aside className={styles.panel} aria-labelledby="quick-access-heading">
              <div className={styles.sectionHeading}><h2 id="quick-access-heading">Quick access</h2></div>
              {can("customer_accounts") && <Link className={styles.shortcut} href="/dashboard/customer-accounts/customers"><Users size={18} aria-hidden="true" />Customers<ArrowRight size={16} aria-hidden="true" /></Link>}
              {can("store_mgt") && <Link className={styles.shortcut} href="/dashboard/store/view"><Package size={18} aria-hidden="true" />Store products<ArrowRight size={16} aria-hidden="true" /></Link>}
              {can("customer_support") && <Link className={styles.shortcut} href="/dashboard/support"><MessageSquare size={18} aria-hidden="true" />Customer support<ArrowRight size={16} aria-hidden="true" /></Link>}
              {isAdmin && <Link className={styles.shortcut} href="/dashboard/financials"><CreditCard size={18} aria-hidden="true" />Financials<ArrowRight size={16} aria-hidden="true" /></Link>}
              <div className={styles.help}>
                <h3>Looking for a specific record?</h3>
                <p>Use the search field at the top to find an order, customer or invoice.</p>
              </div>
            </aside>
          </div>

          <div className={`${styles.summary} ${styles.summarySingle}`}>
            <section className={styles.panel} aria-labelledby="business-totals-heading">
              <div className={styles.sectionHeading}><h2 id="business-totals-heading">Other records</h2></div>
              <div className={styles.summaryList}>
                <SummaryItem label="Verified customers" value={stats.activeCustomers} />
                <SummaryItem label="Affiliates" value={stats.totalAffiliates} />
                <SummaryItem label="PaySmallSmall plans" value={`${formatCount.format(stats.totalPaySmallSmall)} (${formatCount.format(stats.completedPaySmallSmall)} completed)`} />
              </div>
            </section>
          </div>
          {updatedAt && <p className={styles.updated} aria-live="polite">Updated {updatedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</p>}
        </>
      )}
    </div>
  )
}
