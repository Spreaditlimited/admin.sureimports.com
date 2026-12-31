'use client';
import {
  useState,
  useRef,
  useEffect,
  cloneElement,
  isValidElement,
  type FormEvent,
  type ReactNode,
  type ReactElement,
  type InputHTMLAttributes,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import * as FinanceDialog from '@radix-ui/react-alert-dialog';
import { AdminSearchInput } from '@/components/search/AdminSearchInput';
import {
  ArrowUpRight,
  ArrowLeftRight,
  ChartNoAxesCombined,
  CheckCircle2,
  Coins,
  FileCheck2,
  Package,
  Plus,
  ReceiptText,
  ShieldCheck,
  Truck,
  Wallet,
} from 'lucide-react';
import { adminButtons as buttons } from '@/lib/ui/admin-buttons';
import {
  categories,
  categoryLabels,
  gadgetExpected,
  type Category,
} from '@/lib/business-finance/policy';
import styles from './finance.module.css';
type Row = {
  id: string;
  kind: string;
  status: string;
  category: string;
  title: string;
  referenceKey: string;
  effectiveAt: string;
  amountNgn: string | null;
  quantity: string | null;
  parentId: string | null;
  caseId: string | null;
  data: Record<string, any>;
  revision: number;
  recordedBy: string;
};
type Snapshot = {
  period: string;
  records: Row[];
  summary: Record<string, any>;
  byService: Record<string, any>[];
  monthly: Record<string, any>[];
  balances: Record<string, any>[];
  periods: Record<string, any>[];
  events: Record<string, any>[];
  counts: Record<string, any>[];
  candidates: Record<string, any>[];
  growth: Record<string, any>;
  changes: Record<string, any>[];
  nextCursor: string | null;
  purchaseQuote: {
    data: Record<string, any>;
    title: string;
    effectiveAt: string;
  } | null;
  configuration: { data: Record<string, any>; revision: number };
  sell: { exNairaToYuan: string; service_charge: string } | null;
};
const money = (v: unknown) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 2,
  }).format(Number(v || 0));
const number = (v: unknown) =>
  new Intl.NumberFormat('en-GB', { maximumFractionDigits: 6 }).format(
    Number(v || 0),
  );
const day = (v: string) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(new Date(v)) + ' WAT';
const nowLocal = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
const sourceLabels: Record<string, string> = {
  ORDER: 'Procurement order',
  INVOICE: 'Invoice',
  SHOP: 'Shop purchase',
  GROUP_BUY: 'Group Buy purchase',
  VEHICLE: 'Vehicle order',
};
const recordLabels: Record<string, string> = {
  CASE: 'Sale reconciliation',
  BATCH: 'Actual cost batch',
  ALLOCATION: 'Cost allocation',
  EXPENSE: 'Operating expense',
  REVERSAL: 'Correction',
  RATE: 'Rate quote',
};
const statusLabels: Record<string, string> = {
  POSTED: 'Confirmed',
  DRAFT: 'Needs review',
  VOID: 'Withdrawn',
  REVERSED: 'Reversed',
  CLOSED: 'Closed',
  OPEN: 'Open',
};
const tabs = [
  ['overview', 'Overview'],
  ['rates', 'Rates & costs'],
  ['batches', 'RMB & freight'],
  ['reconcile', 'Reconciliation'],
  ['growth', 'Growth'],
  ['close', 'Expenses & close'],
] as const;
function Field({
  label,
  name,
  type = 'text',
  value,
  required = true,
  help,
  children,
}: {
  label: string;
  name: string;
  type?: string;
  value?: string | number;
  required?: boolean;
  help?: string;
  children?: ReactNode;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      {(isValidElement(children) &&
      ['select', 'input', 'textarea'].includes(String(children.type))
        ? cloneElement(
            children as ReactElement<InputHTMLAttributes<HTMLInputElement>>,
            { name, required },
          )
        : children) || (
        <input
          name={name}
          type={type}
          defaultValue={value}
          required={required}
          maxLength={type === 'text' ? 2000 : undefined}
          step={type === 'number' ? 'any' : undefined}
          min={type === 'number' ? '0' : undefined}
        />
      )}{' '}
      {help && <small>{help}</small>}
    </label>
  );
}
function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.panel}>
      <h2>{title}</h2>
      {description && <p className={styles.description}>{description}</p>}
      {children}
    </section>
  );
}
function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint: string;
}) {
  return (
    <div className={styles.metric}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{hint}</small>
    </div>
  );
}
export default function FinanceWorkspace({
  initial,
  canEdit,
  superAdmin,
}: {
  initial: Snapshot;
  canEdit: boolean;
  superAdmin: boolean;
}) {
  const router = useRouter(),
    params = useSearchParams();
  const view = params.get('view') || 'overview';
  const [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState(''),
    [error, setError] = useState(false);
  const pending = useRef<{ body: string; key: string } | null>(null);
  const [rateType, setRateType] = useState('RMB'),
    [batchType, setBatchType] = useState('RMB'),
    [batchCurrency, setBatchCurrency] = useState('NGN'),
    [selectedCase, setSelectedCase] = useState(''),
    [candidate, setCandidate] = useState<Record<string, any> | null>(null),
    [actionForm, setActionForm] = useState('');
  const { records, summary, configuration } = initial;
  const drafts = records.filter(
      (r) => r.kind === 'CASE' && r.status === 'DRAFT',
    ),
    cases = records.filter((r) => r.kind === 'CASE');
  const c = drafts.find((r) => r.id === selectedCase) || drafts[0];
  const batches = initial.balances;
  const config = configuration.data;
  const [customDates, setCustomDates] = useState({
    start: params.get('start') || '',
    end: params.get('end') || '',
  });
  const [customShown, setCustomShown] = useState(initial.period === 'custom');
  function setDate(key: 'start' | 'end', value: string) {
    const next = { ...customDates, [key]: value };
    setCustomDates(next);
    if (next.start && next.end && next.start <= next.end) {
      const q = new URLSearchParams(params);
      q.set('period', 'custom');
      q.set('start', next.start);
      q.set('end', next.end);
      q.delete('before');
      router.push('?' + q.toString(), { scroll: false });
    }
  }

  const [review, setReview] = useState<Record<string, any> | null>(null);
  const [correction, setCorrection] = useState<{
    record?: Row;
    month?: string;
  } | null>(null);
  useEffect(() => setReview(null), [c?.id, c?.revision]);
  async function reviewCase() {
    if (!c || busy) return;
    setBusy(true);
    setFeedback('');
    try {
      const r = await fetch(
        '/api/business-finance?preview=' + encodeURIComponent(c.id),
        { cache: 'no-store' },
      );
      const data = await r.json();
      if (!r.ok)
        throw Error(data.message || 'The contribution could not be reviewed.');
      setReview(data);
    } catch (e) {
      setError(true);
      setFeedback(
        e instanceof Error ? e.message : 'Review could not be loaded.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit(action: string, data: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setFeedback('');
    const body = JSON.stringify({ action, data });
    const key =
      pending.current?.body === body
        ? pending.current.key
        : crypto.randomUUID();
    pending.current = { body, key };
    try {
      const r = await fetch('/api/business-finance', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, data, requestKey: key }),
      });
      const result = await r.json();
      if (!r.ok) {
        pending.current = null;
        throw Error(result.message || 'The change could not be saved.');
      }
      pending.current = null;
      setError(false);
      setFeedback(
        result.replayed
          ? 'This change was already saved.'
          : 'Saved. The finance records have been updated.',
      );
      setReview(null);
      setCorrection(null);
      setActionForm('');
      setCandidate(null);
      router.refresh();
    } catch (e) {
      setReview(null);
      setError(true);
      setFeedback(
        e instanceof Error
          ? e.message
          : 'Connection interrupted. Retry the same details to check the result safely.',
      );
    } finally {
      setBusy(false);
    }
  }
  function form(action: string, overrides: Record<string, unknown> = {}) {
    return (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const data: Record<string, unknown> = {
        ...Object.fromEntries(fd),
        ...overrides,
      };
      for (const k of ['clearing', 'costReview', 'scopeReviewed'])
        data[k] = fd.get(k) === 'on';
      if (
        action === 'batch' &&
        (data.type === 'RMB' || data.currency === 'NGN')
      ) {
        data.currency = 'NGN';
        data.originalAmount = data.amountNgn;
      }
      if (typeof data.effectiveAt === 'string')
        data.effectiveAt = new Date(data.effectiveAt).toISOString();
      void submit(action, data);
    };
  }
  function navigate(next: string, period = initial.period) {
    const q = new URLSearchParams(params);
    q.delete('before');
    if (next !== view) q.delete('q');
    q.set('view', next);
    q.set('period', period);
    if (period !== 'custom') {
      q.delete('start');
      q.delete('end');
      setCustomShown(false);
    }
    router.push('?' + q.toString(), { scroll: false });
    setActionForm('');
  }
  const draftCount = initial.counts
    .filter((x) => x.kind === 'CASE' && x.status === 'DRAFT')
    .reduce((s, r) => s + Number(r.total), 0);
  const postedCount = initial.counts
    .filter((x) => x.kind === 'CASE' && x.status === 'POSTED')
    .reduce((s, r) => s + Number(r.total), 0);
  return (
    <main className={styles.workspace}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>
            <ChartNoAxesCombined size={16} /> Finance & performance
          </p>
          <h1>Business performance</h1>
          <p>
            Follow your costs, reconcile each sale and see the contribution
            behind the collections.
          </p>
        </div>
        <div className={styles.period}>
          <label htmlFor="finance-period">Reporting period</label>
          <select
            id="finance-period"
            value={initial.period}
            onChange={(e) => navigate(view, e.target.value)}
          >
            {[
              ['30d', 'Last 30 days'],
              ['7d', 'Last 7 days'],
              ['60d', 'Last 60 days'],
              ['90d', 'Last 90 days'],
              ['ytd', 'Year to date'],
              ['all', 'All time'],
              ['custom', 'Custom dates'],
            ].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </header>
      {customShown && (
        <div className={styles.customDates}>
          <Field name="start" label="From · Nigeria date" type="date">
            <input
              type="date"
              value={customDates.start}
              onChange={(e) => setDate('start', e.target.value)}
            />
          </Field>
          <Field name="end" label="To · Nigeria date" type="date">
            <input
              type="date"
              value={customDates.end}
              onChange={(e) => setDate('end', e.target.value)}
            />
          </Field>
          {customDates.start &&
            customDates.end &&
            customDates.start > customDates.end && (
              <p role="alert">The end date must follow the start date.</p>
            )}
        </div>
      )}
      <div className={styles.exportLine}>
        <span>Amounts shown in NGN unless stated otherwise.</span>
        <a
          className={buttons.outline}
          href={
            '/api/business-finance?format=csv&period=' +
            encodeURIComponent(initial.period) +
            (params.get('start')
              ? '&start=' + encodeURIComponent(params.get('start')!)
              : '') +
            (params.get('end')
              ? '&end=' + encodeURIComponent(params.get('end')!)
              : '')
          }
        >
          Export reconciled journal <ArrowUpRight size={15} />
        </a>
      </div>
      <nav className={styles.tabs} aria-label="Business performance sections">
        {tabs.map(([key, label]) => (
          <button
            type="button"
            aria-current={view === key ? 'page' : undefined}
            key={key}
            onClick={() => navigate(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      {['rates', 'reconcile'].includes(view) && (
        <form method="get" className={styles.recordSearch}>
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="period" value={initial.period} />
          <AdminSearchInput
            name="q"
            defaultValue={params.get('q') || ''}
            actionType="submit"
            placeholder="Find a reference, provider or finance record…"
            maxLength={160}
          />
          {params.get('q') && (
            <button
              type="button"
              className={buttons.ghost}
              onClick={() => {
                const q = new URLSearchParams(params);
                q.delete('q');
                q.delete('before');
                router.push('?' + q.toString(), { scroll: false });
              }}
            >
              Clear
            </button>
          )}
        </form>
      )}
      {initial.changes.length > 0 && (
        <div className={styles.error} role="status">
          <strong>New refund activity needs review.</strong>{' '}
          {initial.changes.length} linked refund records changed after a sale
          was confirmed. Review those sales and post any required correction;
          their original ledger entries remain preserved.
        </div>
      )}
      {feedback && (
        <div
          role={error ? 'alert' : 'status'}
          className={error ? styles.error : styles.success}
        >
          {feedback}
        </div>
      )}
      {view === 'overview' && (
        <>
          <div className={styles.metrics}>
            <Metric
              label="Reconciled net sales"
              value={money(summary.netSales)}
              hint="Reviewed sales in this period, excluding tax"
            />
            <Metric
              label="Reconciled contribution"
              value={money(summary.contribution)}
              hint="After recorded direct costs; before overheads"
            />
            <Metric
              label="Recorded overheads"
              value={money(summary.overhead)}
              hint="Expenses entered for this period"
            />
          </div>
          <div className={styles.notice}>
            <ShieldCheck size={22} />
            <div>
              <strong>Reconciliation status</strong>
              <p>
                {postedCount} confirmed sale records · {draftCount} awaiting
                reconciliation (all dates). Figures cover reviewed sales and
                recorded costs; unreconciled sales and unrecorded expenses are
                excluded.
              </p>
              <button
                className={buttons.link}
                onClick={() => navigate('reconcile')}
              >
                Review sales <ArrowUpRight size={15} />
              </button>
            </div>
          </div>
          <div className={styles.two}>
            <Panel
              title="Where the contribution comes from"
              description="Each component reconciles to net sales less its actual direct costs."
            >
              <dl className={styles.breakdown}>
                {[
                  ['Product trading margin', 'product'],
                  ['Exchange margin', 'exchangeMargin'],
                  ['Purchasing fee contribution', 'fee'],
                  ['Domestic transport margin', 'domestic'],
                  ['International & customer delivery margin', 'shipping'],
                  ['Other sales', 'other'],
                ].map(([label, key]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{money(summary[key])}</dd>
                  </div>
                ))}
              </dl>
              <p className={styles.fine}>
                Purchasing contribution includes deductions for buyer and
                affiliate commissions, payment charges and other direct costs.
                The product and exchange components are separated so the same
                gain is counted once.
              </p>
            </Panel>
            <Panel
              title="By service"
              description="Confirmed contribution, including any corrections posted in the selected period."
            >
              {initial.byService.length ? (
                <div className={styles.tableWrap}>
                  <table>
                    <thead>
                      <tr>
                        <th>Service</th>
                        <th>Net sales</th>
                        <th>Contribution</th>
                      </tr>
                    </thead>
                    <tbody>
                      {initial.byService.map((r) => (
                        <tr key={r.category}>
                          <td>
                            {categoryLabels[r.category as Category] ||
                              r.category}
                          </td>
                          <td>{money(r.netSales)}</td>
                          <td>{money(r.contribution)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title="Your first reconciled sale starts the picture."
                  text="Record the actual costs, split the customer charges and confirm the sale. Its contribution will appear here."
                />
              )}
            </Panel>
          </div>
          <Panel
            title="Monthly view"
            description="Months use Nigeria time. Entries retain the rates and costs recorded against them."
          >
            {initial.monthly.length ? (
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Net sales</th>
                      <th>Contribution</th>
                      <th>Overheads</th>
                    </tr>
                  </thead>
                  <tbody>
                    {initial.monthly.map((r) => (
                      <tr key={r.month}>
                        <td>{r.month}</td>
                        <td>{money(r.netSales)}</td>
                        <td>{money(r.contribution)}</td>
                        <td>{money(r.overhead)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={styles.fine}>
                No reconciled entries in this reporting period.
              </p>
            )}
          </Panel>
        </>
      )}
      {view === 'rates' && (
        <>
          <div className={styles.rateFacts}>
            <Metric
              label="Current system sell rate"
              value={
                Number(initial.sell?.exNairaToYuan) > 0
                  ? `${number(initial.sell?.exNairaToYuan)} NGN / RMB`
                  : 'Not available'
              }
              hint="The customer rate remains in Exchange Rates settings"
            />
            <Metric
              label="Latest recorded purchase rate"
              value={
                initial.purchaseQuote
                  ? `${number(initial.purchaseQuote.data.rate)} NGN / RMB`
                  : 'Not recorded'
              }
              hint={
                initial.purchaseQuote
                  ? `${initial.purchaseQuote.title} · ${day(initial.purchaseQuote.effectiveAt)}`
                  : 'Add a dated purchase rate below'
              }
            />
            <Metric
              label="Indicative spread per RMB"
              value={
                initial.purchaseQuote && Number(initial.sell?.exNairaToYuan) > 0
                  ? money(
                      Number(initial.sell?.exNairaToYuan) -
                        Number(initial.purchaseQuote.data.rate),
                    )
                  : '—'
              }
              hint="Rate comparison only; actual funding and fees determine realised margin"
            />
          </div>
          <Panel
            title="Purchase-rate history"
            description="Keep a dated record of what RMB and shipping cost you. Rate quotes guide estimates; actual funding and supplier bills determine the realised cost."
          >
            {canEdit && (
              <form
                onSubmit={form('rate', { type: rateType })}
                className={styles.form}
              >
                <div className={styles.fields}>
                  <Field label="Rate type" name="type">
                    <select
                      value={rateType}
                      onChange={(e) => setRateType(e.target.value)}
                    >
                      <option value="RMB">RMB purchase · NGN per RMB</option>
                      <option value="AIR">Air freight · per kg</option>
                      <option value="SEA">Sea freight · per CBM</option>
                    </select>
                  </Field>
                  <Field
                    label={
                      rateType === 'RMB'
                        ? 'Currency provider'
                        : 'Shipping provider'
                    }
                    name="provider"
                  />
                  <Field
                    label="Effective from (your local time)"
                    name="effectiveAt"
                    type="datetime-local"
                    value={nowLocal()}
                  />
                  <Field label="Purchase rate" name="rate" type="number" />
                  <Field label="Rate currency" name="currency">
                    <select defaultValue="NGN">
                      {(rateType === 'RMB'
                        ? ['NGN']
                        : ['NGN', 'USD', 'CNY']
                      ).map((v) => (
                        <option key={v} value={v}>
                          {sourceLabels[v] || v}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {rateType !== 'RMB' && (
                    <>
                      <Field
                        label="Route / service"
                        name="route"
                        value="China → Lagos"
                      />
                      <Field
                        label="Minimum charge"
                        name="minimum"
                        type="number"
                        value="0"
                      />
                      <Field
                        label="Fixed surcharge"
                        name="surcharge"
                        type="number"
                        value="0"
                      />
                    </>
                  )}
                </div>
                {rateType !== 'RMB' && (
                  <label className={styles.check}>
                    <input type="checkbox" name="clearing" /> This provider rate
                    includes customs clearing
                  </label>
                )}
                <Field label="Source / notes" name="notes" required={false} />
                <button disabled={busy} className={buttons.primary}>
                  <Plus size={16} /> Record purchase rate
                </button>
              </form>
            )}
            <History
              rows={records.filter((r) => r.kind === 'RATE')}
              columns={['Effective from', 'Provider / route', 'Rate', 'Status']}
              render={(r) => (
                <>
                  <td>{day(r.effectiveAt)}</td>
                  <td>
                    {r.title}
                    <small>{r.data.route}</small>
                  </td>
                  <td>
                    {number(r.data.rate)} {r.data.currency} /{' '}
                    {r.category === 'RMB'
                      ? 'RMB'
                      : r.category === 'AIR'
                        ? 'kg'
                        : 'CBM'}
                    <small>
                      {r.category !== 'RMB' &&
                        (r.data.clearing
                          ? 'Clearing included'
                          : 'Clearing not included')}
                    </small>
                  </td>
                  <td>
                    {statusLabels[r.status] || r.status}
                    {canEdit && r.status === 'POSTED' && (
                      <button
                        type="button"
                        className={buttons.compact}
                        onClick={() => setCorrection({ record: r })}
                      >
                        Withdraw quote
                      </button>
                    )}
                  </td>
                </>
              )}
            />
          </Panel>
          {canEdit && (
            <Panel
              title="Planning assumptions & targets"
              description={`Phone guide: RMB ${gadgetExpected(String(config.phoneMarkupRmb), String(config.phoneDeliveryRmb))}; laptop guide: RMB ${gadgetExpected(String(config.laptopMarkupRmb), String(config.laptopDeliveryRmb))}, before other costs. These assumptions do not change shop prices or completed sales.`}
            >
              <form
                onSubmit={form('configuration', {
                  revision: configuration.revision,
                })}
                className={styles.form}
              >
                <div className={styles.fields}>
                  {[
                    ['phoneMarkupRmb', 'Phone markup · RMB'],
                    ['phoneDeliveryRmb', 'Phone delivery allowance · RMB'],
                    ['laptopMarkupRmb', 'Laptop markup · RMB'],
                    ['laptopDeliveryRmb', 'Laptop delivery allowance · RMB'],
                    ['monthlyRegistrations', 'Monthly registration target'],
                    ['monthlyOrdersLow', 'Monthly orders · lower target'],
                    ['monthlyOrdersHigh', 'Monthly orders · upper target'],
                  ].map(([key, label]) => (
                    <Field
                      key={key}
                      name={key}
                      label={label}
                      type="number"
                      value={config[key]}
                    />
                  ))}
                </div>
                <button disabled={busy} className={buttons.primary}>
                  Save planning assumptions
                </button>
              </form>
            </Panel>
          )}
        </>
      )}
      {view === 'batches' && (
        <>
          <Panel
            title="RMB funding & freight bills"
            description="Record actual acquisitions and bills, then allocate their cost to the orders they funded. Include conversion, transfer and clearing costs in the actual NGN amount where applicable."
          >
            {canEdit && (
              <form
                onSubmit={form('batch', { type: batchType })}
                className={styles.form}
              >
                <div className={styles.fields}>
                  <Field name="type" label="Record type">
                    <select
                      value={batchType}
                      onChange={(e) => setBatchType(e.target.value)}
                    >
                      <option value="RMB">RMB purchase / funding batch</option>
                      <option value="AIR">Air freight supplier bill</option>
                      <option value="SEA">Sea freight supplier bill</option>
                    </select>
                  </Field>
                  <Field name="provider" label="Provider" />
                  <Field
                    name="reference"
                    label="Unique payment / invoice reference"
                  />
                  <Field
                    name="effectiveAt"
                    label="Transaction date (your local time)"
                    type="datetime-local"
                    value={nowLocal()}
                  />
                  <Field
                    name="quantity"
                    label={
                      batchType === 'RMB'
                        ? 'RMB acquired'
                        : batchType === 'AIR'
                          ? 'Total billable kg'
                          : 'Total billable CBM'
                    }
                    type="number"
                  />
                  <Field
                    name="amountNgn"
                    label="Actual total cost · NGN"
                    type="number"
                    help="Include the acquisition or settlement fees once."
                  />
                  {batchType !== 'RMB' && (
                    <>
                      <Field name="currency" label="Original bill currency">
                        <select
                          value={batchCurrency}
                          onChange={(e) => setBatchCurrency(e.target.value)}
                        >
                          <option>NGN</option>
                          <option>USD</option>
                          <option>CNY</option>
                        </select>
                      </Field>
                      {batchCurrency !== 'NGN' && (
                        <Field
                          name="originalAmount"
                          label="Original foreign bill amount"
                          type="number"
                        />
                      )}
                    </>
                  )}
                  {batchType !== 'RMB' && (
                    <Field
                      label="Route / service"
                      name="route"
                      value="China → Lagos"
                    />
                  )}
                </div>
                {batchType !== 'RMB' && (
                  <label className={styles.check}>
                    <input type="checkbox" name="clearing" /> Clearing is
                    included in the recorded cost
                  </label>
                )}
                <Field
                  label="Payment / bill evidence and cost notes"
                  name="notes"
                  help="State what is covered, the settlement reference and any minimums or exceptional charges."
                />
                <button disabled={busy} className={buttons.primary}>
                  <Plus size={16} /> Record actual cost
                </button>
              </form>
            )}
          </Panel>
          <Panel
            title="Unallocated cost balances"
            description="Accounting allocation balances, rather than bank or wallet balances. Each allocation retains the batch’s actual cost and rounding is reconciled exactly."
          >
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Basis</th>
                    <th>Original cost</th>
                    <th>Unallocated quantity</th>
                    <th>Unallocated cost</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.referenceKey}
                        <small>{r.title}</small>
                      </td>
                      <td>
                        {r.category === 'RMB'
                          ? 'RMB'
                          : r.category === 'AIR'
                            ? 'kg'
                            : 'CBM'}
                      </td>
                      <td>{money(r.amountNgn)}</td>
                      <td>
                        {number(Number(r.quantity) - Number(r.usedQuantity))}
                      </td>
                      <td>{money(Number(r.amountNgn) - Number(r.usedNgn))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!batches.length && (
              <Empty
                title="No actual costs recorded yet."
                text="A purchase rate alone does not create an expense or an exchange gain."
              />
            )}
          </Panel>
        </>
      )}
      {view === 'reconcile' && (
        <>
          <div className={styles.notice}>
            <FileCheck2 size={22} />
            <div>
              <strong>One underlying sale. One contribution record.</strong>
              <p>
                Record net charges after refunds, keep tax separate and review
                all direct costs. Invoice-linked shop and procurement sales
                share an identity to prevent duplicate earnings.
              </p>
            </div>
          </div>
          <Panel
            title="Sales awaiting a finance record"
            description="Latest 50 eligible paid references across procurement, invoices, shop and Group Buy, across all dates. This is a work queue, not a revenue total."
          >
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Source</th>
                    <th>Recorded collections</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {initial.candidates.map((r) => (
                    <tr key={r.sourceType + r.sourceId}>
                      <td>
                        {r.title}
                        <small>{r.sourceId}</small>
                      </td>
                      <td>{sourceLabels[r.sourceType] || r.sourceType}</td>
                      <td>{money(r.amount)}</td>
                      <td>
                        {canEdit && (
                          <button
                            className={buttons.compact}
                            onClick={() => {
                              setCandidate(r);
                              setActionForm('case');
                            }}
                          >
                            Review sale <ArrowUpRight size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!initial.candidates.length && (
              <p className={styles.fine}>
                No eligible references are waiting in this queue.
              </p>
            )}
          </Panel>
          {canEdit && (
            <Panel
              title="Build a reconciliation"
              description="Enter the actual customer charge breakdown. Unknown costs must be investigated; enter zero only when you have confirmed no cost applies."
            >
              <button
                className={buttons.outline}
                onClick={() => {
                  setCandidate(null);
                  setActionForm(actionForm === 'case' ? '' : 'case');
                }}
              >
                Enter a sale reference <Plus size={16} />
              </button>
              {actionForm === 'case' && (
                <form
                  key={candidate?.sourceId || 'new'}
                  onSubmit={form(
                    'case',
                    candidate?.id
                      ? { id: candidate.id, revision: candidate.revision }
                      : {},
                  )}
                  className={styles.form}
                >
                  <div className={styles.fields}>
                    <Field name="sourceType" label="Source">
                      <select defaultValue={candidate?.sourceType || 'ORDER'}>
                        {[
                          'ORDER',
                          'INVOICE',
                          'SHOP',
                          'GROUP_BUY',
                          'VEHICLE',
                        ].map((v) => (
                          <option key={v} value={v}>
                            {sourceLabels[v] || v}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field
                      name="sourceId"
                      label="Existing order / invoice / purchase reference"
                      value={candidate?.sourceId}
                    />
                    <Field name="category" label="Service">
                      <select
                        defaultValue={
                          candidate?.category ||
                          (candidate?.sourceType === 'GROUP_BUY'
                            ? 'GROUP_BUY'
                            : candidate?.sourceType === 'SHOP'
                              ? 'RETAIL'
                              : candidate?.sourceType === 'INVOICE'
                                ? 'CORPORATE'
                                : 'PROCUREMENT')
                        }
                      >
                        {categories.map((v) => (
                          <option key={v} value={v}>
                            {categoryLabels[v]}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field
                      name="effectiveAt"
                      label="Contribution date (your local time)"
                      type="datetime-local"
                      value={
                        candidate?.effectiveAt
                          ? new Date(
                              new Date(candidate.effectiveAt).getTime() -
                                new Date(
                                  candidate.effectiveAt,
                                ).getTimezoneOffset() *
                                  60000,
                            )
                              .toISOString()
                              .slice(0, 16)
                          : nowLocal()
                      }
                    />
                    <Field
                      label="Net customer collections after refunds · NGN"
                      name="netCollected"
                      type="number"
                      value={candidate?.netCollected ?? candidate?.amount}
                    />
                    <Field
                      label="Included tax · NGN"
                      name="tax"
                      type="number"
                      value={candidate?.tax || '0'}
                    />
                  </div>
                  <details className={styles.optional}>
                    <summary>Foreign-currency receipts</summary>
                    <p className={styles.fine}>
                      For a USD or other foreign-currency customer payment,
                      record the actual gross NGN value from the settlement
                      records, before payment processing fees. Include all
                      receipts for this sale. The system will preserve this
                      evidence instead of using today’s exchange rate.
                    </p>
                    <div className={styles.fields}>
                      <Field
                        name="grossSettlementNgn"
                        label="Actual gross receipts · NGN"
                        type="number"
                        required={false}
                        value={candidate?.grossSettlementNgn}
                      />
                      <Field
                        name="settlementEvidence"
                        label="Settlement / conversion evidence"
                        required={false}
                        value={candidate?.settlementEvidence}
                      />
                    </div>
                  </details>
                  <h3>Split the net customer charges · NGN</h3>
                  <div className={styles.fields}>
                    {[
                      ['productSales', 'Products / gadget selling amount'],
                      ['serviceFee', 'Purchasing / service fee excluding tax'],
                      ['domesticSales', 'Domestic transport charged'],
                      [
                        'freightSales',
                        'International & customer delivery charged',
                      ],
                      ['otherSales', 'Other net sales'],
                    ].map(([key, label]) => (
                      <Field
                        key={key}
                        name={key}
                        label={label}
                        type="number"
                        value={
                          candidate?.[key] ??
                          (key === 'productSales' ? candidate?.amount : '0')
                        }
                      />
                    ))}
                  </div>
                  <h3>Record the cost basis</h3>
                  <div className={styles.fields}>
                    <Field label="Product purchase cost" name="productMode">
                      <select defaultValue={candidate?.productMode || 'RMB'}>
                        <option value="RMB">Allocate actual RMB funding</option>
                        <option value="NGN">
                          Record a direct NGN product cost
                        </option>
                        <option value="NONE">
                          No product purchase in this sale
                        </option>
                      </select>
                    </Field>
                    <Field
                      label="Direct NGN product cost"
                      name="localProductCost"
                      type="number"
                      value={candidate?.localProductCost || '0'}
                    />
                    <Field
                      label="Customer sell-rate snapshot · NGN per RMB"
                      name="sellRate"
                      type="number"
                      required={false}
                      value={candidate?.sellRate}
                      help="Use the rate actually charged, rather than today’s system rate."
                    />
                    <Field label="Buyer commission" name="buyerMode">
                      <select
                        defaultValue={
                          candidate?.buyerMode ||
                          (candidate?.sourceType === 'GROUP_BUY' ||
                          candidate?.sourceType === 'SHOP'
                            ? 'NONE'
                            : 'RMB')
                        }
                      >
                        <option value="RMB">
                          Allocate the actual buyer commission
                        </option>
                        <option value="NONE">No commissioned buyer</option>
                      </select>
                    </Field>
                    <Field label="Freight cost" name="freightMode">
                      <select
                        defaultValue={candidate?.freightMode || 'ALLOCATED'}
                      >
                        <option value="ALLOCATED">
                          Allocate a supplier freight bill
                        </option>
                        <option value="NONE">
                          No freight cost in this sale
                        </option>
                      </select>
                    </Field>
                    {[
                      ['deliveryCost', 'Additional last-mile delivery · NGN'],
                      ['affiliateCost', 'Affiliate commission · NGN'],
                      ['paymentCost', 'Payment processing charges · NGN'],
                      ['otherCost', 'Other direct costs · NGN'],
                    ].map(([key, label]) => (
                      <Field name={key} label={label} key={key} type="number" />
                    ))}
                  </div>
                  <Field
                    label="Collection, refund and fulfilment evidence"
                    name="evidence"
                    required={false}
                    value={candidate?.evidence}
                    help="Record settlement references, any refunded amount and the fulfilment evidence used for this reconciliation."
                  />
                  <Field
                    label="Cost review notes / reasons for non-applicable costs"
                    name="note"
                    required={false}
                    value={candidate?.note}
                  />
                  <label className={styles.check}>
                    <input
                      name="costReview"
                      type="checkbox"
                      defaultChecked={!!candidate?.costReview}
                    />{' '}
                    I reviewed the direct costs and refunds. Any zero amount is
                    intentional.
                  </label>
                  <button disabled={busy} className={buttons.primary}>
                    {candidate?.id
                      ? 'Save draft changes'
                      : 'Create draft reconciliation'}
                  </button>
                </form>
              )}
            </Panel>
          )}
          <Panel
            title="Draft reconciliations"
            description="Allocate their actual costs, then confirm. Confirmed figures enter the contribution report."
          >
            {drafts.length ? (
              <>
                <Field label="Choose a draft" name="caseId">
                  <select
                    value={c?.id || ''}
                    onChange={(e) => setSelectedCase(e.target.value)}
                  >
                    {drafts.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} · {categoryLabels[r.category as Category]}
                      </option>
                    ))}
                  </select>
                </Field>
                {c && (
                  <>
                    <div className={styles.caseSummary}>
                      <strong>{c.title}</strong>
                      <span>
                        {money(c.data.netCollected)} net collected ·{' '}
                        {day(c.effectiveAt)}
                      </span>
                      <small>{c.data.note}</small>
                      {canEdit && (
                        <button
                          type="button"
                          className={buttons.outline}
                          onClick={() => {
                            setCandidate({
                              ...c.data,
                              id: c.id,
                              revision: c.revision,
                              category: c.category,
                              effectiveAt: c.effectiveAt,
                            });
                            setActionForm('case');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                        >
                          Edit draft & complete costs
                        </button>
                      )}
                    </div>
                    {canEdit && (
                      <form
                        onSubmit={form('allocate', { caseId: c.id })}
                        className={styles.form}
                      >
                        <div className={styles.fields}>
                          <Field
                            label="RMB funding batch or freight bill"
                            name="batchId"
                          >
                            <>
                              <input
                                name="batchId"
                                list="finance-batch-options"
                                placeholder="Enter a batch / bill reference"
                                required
                              />
                              <datalist id="finance-batch-options">
                                {batches.map((r) => (
                                  <option key={r.id} value={r.referenceKey}>
                                    {r.title} · {r.category} ·{' '}
                                    {number(
                                      Number(r.quantity) -
                                        Number(r.usedQuantity),
                                    )}{' '}
                                    available
                                  </option>
                                ))}
                              </datalist>
                            </>
                          </Field>
                          <Field label="Cost purpose" name="role">
                            <select>
                              <option value="PRODUCT">
                                Product purchase · RMB
                              </option>
                              <option value="BUYER">
                                Buyer commission · RMB
                              </option>
                              <option value="DOMESTIC">
                                Domestic transport · RMB
                              </option>
                              <option value="FREIGHT">
                                Freight supplier bill · kg / CBM
                              </option>
                            </select>
                          </Field>
                          <Field
                            label="Quantity to allocate (RMB / kg / CBM)"
                            name="quantity"
                            type="number"
                          />
                          <Field label="Allocation note" name="note" />
                        </div>
                        <button disabled={busy} className={buttons.outline}>
                          Allocate actual cost
                        </button>
                      </form>
                    )}
                    <History
                      rows={records.filter(
                        (r) => r.kind === 'ALLOCATION' && r.caseId === c.id,
                      )}
                      columns={['Purpose', 'Quantity', 'Actual cost', 'Status']}
                      render={(r) => (
                        <>
                          <td>
                            {r.category}
                            <small>{r.data.batchReference}</small>
                          </td>
                          <td>
                            {number(r.quantity)} {r.data.unit}
                          </td>
                          <td>{money(r.amountNgn)}</td>
                          <td>{statusLabels[r.status] || r.status}</td>
                        </>
                      )}
                    />
                    {canEdit && (
                      <div className={styles.review}>
                        <button
                          type="button"
                          disabled={busy}
                          className={buttons.outline}
                          onClick={reviewCase}
                        >
                          <FileCheck2 size={16} /> Review contribution
                        </button>
                        {review && review.id === c.id && (
                          <>
                            {review.missing ? (
                              <p role="status" className={styles.error}>
                                {review.missing}
                              </p>
                            ) : (
                              <>
                                <h3>Ready for confirmation</h3>
                                <dl className={styles.breakdown}>
                                  {[
                                    ['Net sales excluding tax', 'netSalesNgn'],
                                    ['Product trading margin', 'productNgn'],
                                    ['Exchange margin', 'exchangeNgn'],
                                    ['Purchasing fee contribution', 'feeNgn'],
                                    [
                                      'Domestic transport margin',
                                      'domesticNgn',
                                    ],
                                    [
                                      'Freight & delivery margin',
                                      'shippingNgn',
                                    ],
                                    ['Other sales', 'otherNgn'],
                                    [
                                      'Contribution before overheads',
                                      'contributionNgn',
                                    ],
                                  ].map(([label, key]) => (
                                    <div key={key}>
                                      <dt>{label}</dt>
                                      <dd>{money(review.calculated[key])}</dd>
                                    </div>
                                  ))}
                                </dl>
                                <p className={styles.fine}>
                                  Review these figures and the cost evidence. A
                                  change to costs or collections requires a
                                  fresh review.
                                </p>
                                <button
                                  disabled={busy || !review.ready}
                                  className={buttons.primary}
                                  onClick={() =>
                                    void submit('confirm', {
                                      id: c.id,
                                      revision: review.revision,
                                      reviewHash: review.reviewHash,
                                    })
                                  }
                                >
                                  <CheckCircle2 size={17} /> Confirm reviewed
                                  contribution
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              <Empty
                title="No draft reconciliations."
                text="Start with a paid sale above, then allocate its actual costs."
              />
            )}
          </Panel>
          <Panel
            title="Recent finance records"
            description="Latest 200 records. Corrections retain the original record and an audit trail."
          >
            <History
              rows={records.filter((r) => r.kind !== 'RATE')}
              columns={['Record', 'Type', 'Status', 'Action']}
              render={(r) => (
                <>
                  <td>
                    {r.title}
                    <small>{r.referenceKey}</small>
                  </td>
                  <td>{recordLabels[r.kind] || r.kind}</td>
                  <td>{statusLabels[r.status] || r.status}</td>
                  <td>
                    {canEdit &&
                      !['REVERSED', 'VOID', 'REVERSAL'].includes(r.status) &&
                      r.kind !== 'REVERSAL' && (
                        <button
                          className={buttons.compact}
                          disabled={busy}
                          onClick={() => setCorrection({ record: r })}
                        >
                          Correct / withdraw
                        </button>
                      )}
                  </td>
                </>
              )}
            />
          </Panel>
        </>
      )}
      {view === 'growth' && (
        <>
          <div className={styles.metrics}>
            <Metric
              label="Training registrations"
              value={number(initial.growth.registrations)}
              hint="Registrations created in the selected period"
            />
            <Metric
              label="First-order conversions"
              value={number(initial.growth.firstOrderConversions)}
              hint="These registrants made their first paid order within 30 days"
            />
            <Metric
              label="Orders receiving payment"
              value={number(initial.growth.paidOrders)}
              hint="First recorded payment in the period; includes part-payments"
            />
          </div>
          <div className={styles.two}>
            <Panel title="From learning to a first order">
              <dl className={styles.breakdown}>
                <div>
                  <dt>Registration target / month</dt>
                  <dd>{number(config.monthlyRegistrations)}</dd>
                </div>
                <div>
                  <dt>Order target / month</dt>
                  <dd>
                    {number(config.monthlyOrdersLow)}–
                    {number(config.monthlyOrdersHigh)}
                  </dd>
                </div>
                <div>
                  <dt>Registration-to-first-order conversion</dt>
                  <dd>
                    {Number(initial.growth.registrations)
                      ? (
                          (Number(initial.growth.firstOrderConversions) /
                            Number(initial.growth.registrations)) *
                          100
                        ).toFixed(1) + '%'
                      : '—'}
                  </dd>
                </div>
              </dl>
              <p className={styles.fine}>
                {number(initial.growth.openWindows)} registrants still have an
                open 30-day conversion window. A join click is not attendance,
                and existing customers whose first order preceded registration
                are not counted as new-customer conversions.
              </p>
            </Panel>
            <Panel title="Customers who come back">
              <dl className={styles.breakdown}>
                <div>
                  <dt>Paying customers in period</dt>
                  <dd>{number(initial.growth.payingCustomers)}</dd>
                </div>
                <div>
                  <dt>Customers making a repeat purchase in this period</dt>
                  <dd>{number(initial.growth.returningCustomers)}</dd>
                </div>
              </dl>
              <p className={styles.fine}>
                Customer counts follow recorded paid sales; they do not infer ad
                attribution. Invoice-linked procurement orders are counted once.
                These are operational acquisition metrics, separate from
                reconciled earnings.
              </p>
            </Panel>
          </div>
        </>
      )}
      {view === 'close' && (
        <>
          <div className={styles.two}>
            <Panel
              title="Record an operating expense"
              description="Enter actual NGN costs with a traceable reference. Product, buyer and freight costs belong in their sale reconciliations."
            >
              {canEdit ? (
                <form onSubmit={form('expense')} className={styles.form}>
                  <Field label="Expense description" name="title" />
                  <Field
                    label="Unique payment / invoice reference"
                    name="reference"
                  />
                  <Field
                    label="Actual amount · NGN"
                    name="amountNgn"
                    type="number"
                  />
                  <Field
                    label="Expense date (your local time)"
                    name="effectiveAt"
                    type="datetime-local"
                    value={nowLocal()}
                  />
                  <Field label="Evidence / reference notes" name="evidence" />
                  <button disabled={busy} className={buttons.primary}>
                    Record expense
                  </button>
                </form>
              ) : (
                <p className={styles.fine}>
                  Expense entry requires finance edit access.
                </p>
              )}
            </Panel>
            <Panel
              title="Close a reporting month"
              description="Closing protects the finance ledger for that month. It does not certify unrecorded transactions or replace a full accounting reconciliation."
            >
              {canEdit && (
                <form onSubmit={form('close')} className={styles.form}>
                  <Field
                    label="Month · Nigeria time"
                    name="month"
                    type="month"
                  />
                  <Field
                    label="Reconciliation scope and any unresolved gaps"
                    name="reason"
                  />
                  <label className={styles.check}>
                    <input type="checkbox" name="scopeReviewed" required /> I
                    reviewed the ledger, source records and any excluded or
                    missing costs.
                  </label>
                  <button disabled={busy} className={buttons.primary}>
                    <ShieldCheck size={17} /> Close reviewed month
                  </button>
                </form>
              )}
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {initial.periods.map((r) => (
                      <tr key={r.month}>
                        <td>
                          {r.month}
                          <small>{r.reason}</small>
                        </td>
                        <td>{statusLabels[r.status] || r.status}</td>
                        <td>
                          {superAdmin && r.status === 'CLOSED' && (
                            <button
                              disabled={busy}
                              className={buttons.compact}
                              onClick={() => setCorrection({ month: r.month })}
                            >
                              Reopen
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
          <Panel
            title="Finance activity"
            description="The finance audit identifies each action. The unified admin activity log also records these requests."
          >
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Action</th>
                    <th>Recorded by</th>
                  </tr>
                </thead>
                <tbody>
                  {initial.events.map((r) => (
                    <tr key={r.id}>
                      <td>{day(r.createdAt)}</td>
                      <td>{r.action}</td>
                      <td>{r.actor || 'Admin record'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
      {initial.nextCursor && (
        <a
          className={buttons.outline}
          href={
            '?' +
            (() => {
              const q = new URLSearchParams(params);
              q.set('before', initial.nextCursor!);
              return q.toString();
            })()
          }
        >
          Older records <ArrowUpRight size={15} />
        </a>
      )}
      <FinanceDialog.Root
        open={!!correction}
        onOpenChange={(open) => {
          if (!open && !busy) setCorrection(null);
        }}
      >
        <FinanceDialog.Portal>
          <FinanceDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <FinanceDialog.Content className="admin-theme-surface fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-card p-6 text-foreground shadow-xl">
            <FinanceDialog.Title className="text-xl font-semibold tracking-tight">
              {correction?.month
                ? 'Reopen reporting month'
                : 'Correct a finance record'}
            </FinanceDialog.Title>
            <FinanceDialog.Description className="mt-3 text-sm leading-7 text-muted-foreground">
              {correction?.month
                ? `Reopen ${correction.month} for a documented correction. The action and reason will remain in the audit trail.`
                : 'The original record stays in the history. Confirmed earnings and expenses receive a linked reversing entry; unused drafts, quotes and allocations are withdrawn.'}
            </FinanceDialog.Description>
            {correction && (
              <form
                className={styles.form}
                onSubmit={form(
                  correction.month ? 'reopen' : 'void',
                  correction.month
                    ? { month: correction.month }
                    : {
                        id: correction.record!.id,
                        revision: correction.record!.revision,
                      },
                )}
              >
                {correction.record && (
                  <div className={styles.caseSummary}>
                    <strong>{correction.record.title}</strong>
                    <span>
                      {recordLabels[correction.record.kind]} ·{' '}
                      {statusLabels[correction.record.status]}
                    </span>
                  </div>
                )}
                <Field name="reason" label="Reason and correction evidence" />
                {correction.record &&
                  (correction.record.kind === 'EXPENSE' ||
                    (correction.record.kind === 'CASE' &&
                      correction.record.status === 'POSTED')) && (
                    <Field
                      name="effectiveAt"
                      label="Correction date (your local time)"
                      type="datetime-local"
                      value={nowLocal()}
                    />
                  )}
                <div className={styles.dialogActions}>
                  <FinanceDialog.Cancel asChild>
                    <button
                      type="button"
                      className={buttons.ghost}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                  </FinanceDialog.Cancel>
                  <button
                    type="submit"
                    className={buttons.primary}
                    disabled={busy}
                  >
                    {busy
                      ? 'Saving…'
                      : correction.month
                        ? 'Reopen month'
                        : 'Record correction'}
                  </button>
                </div>
              </form>
            )}
            {feedback && error && (
              <p role="alert" className={styles.error}>
                {feedback}
              </p>
            )}
          </FinanceDialog.Content>
        </FinanceDialog.Portal>
      </FinanceDialog.Root>
    </main>
  );
}
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className={styles.empty}>
      <ReceiptText size={28} />
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
function History({
  rows,
  columns,
  render,
}: {
  rows: Row[];
  columns: string[];
  render: (r: Row) => ReactNode;
}) {
  return rows.length ? (
    <div className={styles.tableWrap}>
      <table>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>{render(r)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className={styles.fine}>No records to show yet.</p>
  );
}
