'use client';
import { useWarehouseConfirmation } from './useWarehouseConfirmation';
import { warehouseConfirmationCopy } from '@/lib/warehouse/confirmation';
import TrackingScanner from './TrackingScanner';
import { trackingKey } from '@/lib/warehouse/parcels';
import WarehouseDisclosure from './WarehouseDisclosure';
import { useEffect, useState } from 'react';
import { PackageCheck, ArrowLeft, ArrowUpRight, Search } from 'lucide-react';
import WarehouseWorkspace from './WarehouseWorkspace';
type Row = {
  id: string;
  originId: string;
  originKind: string;
  updatedAt: string;
  title?: string;
  status?: string;
  supplierTracking?: string[];
};
const button =
  'si-button si-button-default si-button-primary inline-flex items-center justify-center gap-2 px-4 py-2.5';
export default function WarehouseBoard({
  admin = false,
  initialRecord = '',
  initialOriginId = '',
  initialKind = 'SHIPPING_ONLY',
}: {
  admin?: boolean;
  initialRecord?: string;
  initialOriginId?: string;
  initialKind?: string;
}) {
  const [rows, setRows] = useState<Row[]>([]),
    [selected, setSelected] = useState(initialRecord),
    [query, setQuery] = useState(''),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const [canOpen, setCanOpen] = useState(false);
  const { confirm, confirmationDialog } = useWarehouseConfirmation();
  async function load(search = query, signal?: AbortSignal) {
    setError('');
    setLoading(true);
    try {
      const response = await fetch(
        '/api/warehouse' +
          (search.trim() ? '?q=' + encodeURIComponent(search.trim()) : ''),
        { cache: 'no-store', signal },
      );
      const body = await response.json();
      if (!response.ok)
        throw Error(body.message || 'Unable to search warehouse records.');
      if (!signal?.aborted) {
        setRows(body.records || []);
        setCanOpen(body.canEdit !== false);
      }
    } catch (error) {
      if (!signal?.aborted) setError((error as Error).message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        void load(query, controller.signal);
      },
      query.trim() ? 300 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  useEffect(() => {
    if (!initialOriginId) return;
    fetch(
      `/api/warehouse?originKind=${encodeURIComponent(initialKind)}&originId=${encodeURIComponent(initialOriginId)}`,
      { cache: 'no-store' },
    )
      .then((r) => r.json())
      .then((result) => {
        if (result.record?.id) setSelected(result.record.id);
      })
      .catch(() => {});
  }, [initialOriginId, initialKind]);
  async function openOrigin(form: HTMLFormElement) {
    const f = new FormData(form);
    if (
      !(await confirm({
        ...warehouseConfirmationCopy.open_record,
        details: [
          { label: 'Request', value: String(f.get('reference') || '') },
        ],
      }))
    )
      return;
    setError('');
    try {
      const response = await fetch('/api/warehouse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originKind: f.get('kind'),
          originId: f.get('reference'),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.message);
      setSelected(body.record.id);
      void load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (selected)
    return (
      <div className="space-y-5">
        <button
          type="button"
          className="si-button si-button-outline inline-flex items-center gap-2 px-4 py-2.5"
          onClick={() => {
            setSelected('');
            void load();
          }}
        >
          <ArrowLeft size={16} />
          All warehouse records
        </button>
        <WarehouseWorkspace id={selected} />
      </div>
    );
  const visible = rows;
  return (
    <div className="space-y-6">
      {confirmationDialog}
      <header>
        <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">
          China warehouse
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {admin ? 'Receipts & dispatches' : 'Your warehouse updates'}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {admin
            ? 'Record arrivals, share inspection photos and prepare each customer’s agreed air, sea or nominated-shipper dispatch.'
            : 'See what has arrived in China, review your inspection photos and follow your goods through dispatch.'}
        </p>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200"
        >
          {error}
        </p>
      )}
      {admin && canOpen && (
        <details
          open={!!initialOriginId}
          className="group rounded-2xl border border-border bg-card p-5"
        >
          <WarehouseDisclosure className="flex cursor-pointer items-center gap-2 font-medium">
            Open an order’s warehouse record
          </WarehouseDisclosure>
          <form
            className="mt-4 grid items-end gap-4 sm:grid-cols-[1fr_2fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              void openOrigin(e.currentTarget);
            }}
          >
            <label className="grid gap-2 text-sm font-medium">
              Order type
              <select
                name="kind"
                className="rounded-xl border border-input bg-background px-3 py-3"
                defaultValue={initialKind}
              >
                <option value="SHIPPING_ONLY">Shipping only</option>
                <option value="PROCUREMENT">Buy from Chinese Websites</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm font-medium">
              Existing order / request reference
              <input
                name="reference"
                defaultValue={initialOriginId}
                required
                maxLength={191}
                className="rounded-xl border border-input bg-background px-3.5 py-3"
              />
            </label>
            <button className={button}>
              Open record <ArrowUpRight size={16} />
            </button>
          </form>
        </details>
      )}
      <label className="relative block">
        <span className="sr-only">Search warehouse records</span>
        <Search
          size={18}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={160}
          placeholder={
            admin
              ? 'Search shipments, references or supplier tracking'
              : 'Search shipments or references'
          }
          className="w-full rounded-xl border border-input bg-background py-3 pl-12 pr-4"
        />
      </label>
      {admin && (
        <TrackingScanner
          disabled={loading}
          expected={rows.flatMap((row) => row.supplierTracking || [])}
          onConfirm={(tracking) => setQuery(tracking)}
        />
      )}
      {loading ? (
        <p role="status">Loading warehouse records…</p>
      ) : !visible.length ? (
        <div className="rounded-2xl bg-muted/40 px-6 py-14 text-center">
          <PackageCheck size={36} className="mx-auto mb-4 text-primary" />
          <h2 className="font-semibold">
            {query ? 'No matching records' : 'No warehouse updates yet'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            {query
              ? 'Try another shipment name, reference or supplier tracking number, or clear your search.'
              : admin
                ? 'Open an existing order to start recording its arrivals. Procurement receipt quantities continue to come from the existing supplier checks.'
                : 'Your arrivals and inspection photos will appear here once our China team records them.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((r) => (
            <button
              type="button"
              onClick={() => setSelected(r.id)}
              key={r.id}
              className="rounded-2xl border border-border bg-card p-5 text-left transition hover:bg-muted/40"
            >
              <PackageCheck size={22} className="mb-4 text-primary" />
              <p className="text-xs text-muted-foreground">
                {r.originKind === 'PROCUREMENT'
                  ? 'Buy from Chinese Websites'
                  : 'Shipping only'}
              </p>
              <h2 className="mt-2 break-words text-base font-semibold">
                {r.title || r.originId}
              </h2>
              {r.title && (
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  {r.originId}
                </p>
              )}
              {admin &&
                query.trim() &&
                (r.supplierTracking || [])
                  .filter((tracking) =>
                    trackingKey(tracking).includes(trackingKey(query)),
                  )
                  .map((tracking) => (
                    <p
                      key={tracking}
                      className="mt-2 break-all text-xs font-medium text-primary"
                    >
                      Supplier tracking: {tracking}
                    </p>
                  ))}
              <p className="mt-3 text-xs text-muted-foreground">
                Updated{' '}
                {new Date(r.updatedAt).toLocaleString('en-GB', {
                  timeZone: 'Africa/Lagos',
                })}
              </p>
              <span className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-primary">
                View goods and updates <ArrowUpRight size={16} />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
