'use client';
import WarehouseDisclosure from './WarehouseDisclosure';
import WarehouseCamera from './WarehouseCamera';
import { availableWarehouseQuantity } from '@/lib/warehouse/policy';
/* eslint-disable @next/next/no-img-element -- inspection images require the customer's session cookie */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Check,
  Flag,
  PackageCheck,
  Truck,
  RefreshCw,
  ArrowRight,
  X,
  Plus,
  ImageIcon,
  History,
  Ship,
  Plane,
} from 'lucide-react';
import type {
  WarehouseDocument,
  WarehouseReceipt,
  WarehouseDispatch,
  WarehouseCharge,
  FeeSettings,
} from '@/lib/warehouse/policy';
const primary =
  'si-button si-button-default si-button-primary inline-flex items-center justify-center gap-2 px-4 py-2.5';
const secondary =
  'si-button si-button-default si-button-outline inline-flex items-center justify-center gap-2 px-4 py-2.5';
const field =
  'w-full min-w-0 rounded-xl border border-input bg-background px-3.5 py-3 text-base';
const panel = 'rounded-2xl border border-border bg-card p-5 sm:p-6';
type Snapshot = {
  id: string;
  originKind: string;
  originId: string;
  originStatus?: string;
  countryId?: string;
  title?: string;
  source?: { description?: string | null; expectedShipments?: string | null };
  revision: number;
  document: WarehouseDocument;
  role: 'CUSTOMER' | 'WAREHOUSE' | 'REVIEWER';
  superadmin: boolean;
  canEdit?: boolean;
  invoices?: Array<{
    pidInvoice: string;
    invoiceNumber: string;
    status: string;
    balanceDue: string;
    currency: string;
  }>;
  notifications?: Array<{
    id: string;
    recipientKind: string;
    status: string;
    providerId: string | null;
    errorCode: string | null;
    createdAt: string;
  }>;
  events: Array<{
    id: string;
    summary: string;
    createdAt: string;
    actorKind?: string;
    actorId?: string;
  }>;
};
type Plan = {
  id: string;
  countryId: string;
  name: string;
  country: string;
  unit: 'KG' | 'CBM';
  rate: string;
  currency: string;
};
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-2 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}
function statusLabel(value: string, customer = true) {
  return (
    (
      {
        PENDING: customer ? 'Awaiting your review' : 'Awaiting customer review',
        CONFIRMED: customer ? 'Confirmed by you' : 'Customer confirmed',
        FLAGGED: 'Problem reported',
        OVERRIDDEN: 'Agreement recorded by reviewer',
        DRAFT: 'Being prepared',
        QUOTED: customer
          ? 'Ready for your review'
          : 'Awaiting customer agreement',
        ACCEPTED: 'Plan agreed',
        DISPATCHED: 'Dispatched',
        CHANGE_PENDING: 'Change awaiting refund',
        CANCELLED: 'Cancelled',
      } as Record<string, string>
    )[value] || value
  );
}
async function smallerImage(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('Choose a JPG, PNG or WebP photo.');
  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * ratio);
  canvas.height = Math.round(bitmap.height * ratio);
  const context = canvas.getContext('2d');
  if (!context) throw Error('Image processing unavailable.');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(Error('Unable to prepare image.')),
      'image/jpeg',
      0.86,
    ),
  );
  if (blob.size > 3 * 1024 * 1024)
    throw Error('This photo is too large. Choose a smaller image.');
  return blob;
}
export default function WarehouseWorkspace({
  id,
  apiBase = '/api/warehouse',
}: {
  id: string;
  apiBase?: string;
}) {
  const [data, setData] = useState<Snapshot | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [plans, setPlans] = useState<Plan[]>([]),
    [selectedImage, setSelectedImage] = useState<string | null>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const load = useCallback(async () => {
    const response = await fetch(`${apiBase}/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    const value = await response.json();
    if (!response.ok)
      throw Error(value.message || 'Unable to load warehouse updates.');
    setData(value);
    return value as Snapshot;
  }, [apiBase, id]);
  useEffect(() => {
    let active = true;
    load()
      .then((value) => {
        if (active && value.role !== 'CUSTOMER')
          fetch(`${apiBase}/catalogue`, { cache: 'no-store' })
            .then((r) => r.json())
            .then((p) => {
              if (active && Array.isArray(p)) setPlans(p);
            });
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [load, apiBase]);
  async function act(action: string, payload: Record<string, unknown> = {}) {
    if (!data || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${apiBase}/${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: data.revision, action, ...payload }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.message || 'Unable to save.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function photos(
    receipt: WarehouseReceipt,
    files: FileList | File[] | null,
  ) {
    if (!files?.length || busy) return false;
    setBusy(true);
    setError('');
    try {
      for (const file of Array.from(files)) {
        const blob = await smallerImage(file),
          current = await load();
        const response = await fetch(
          `${apiBase}/${id}/receipts/${receipt.id}/photos`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'image/jpeg',
              'X-Revision': String(current.revision),
            },
            body: blob,
          },
        );
        const result = await response.json();
        if (!response.ok) throw Error(result.message || 'Image upload failed.');
      }
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function createInvoice(dispatchId: string, currency: string) {
    if (!data || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(
        `${apiBase}/${id}/dispatches/${dispatchId}/invoice`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currency, revision: data.revision }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw Error(result.message || 'Unable to prepare invoice.');
      await load();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function openImage(photoId: string) {
    setSelectedImage(photoId);
    viewer.current?.showModal();
  }
  if (!data)
    return (
      <div className={panel} role={error ? 'alert' : 'status'}>
        {error || 'Loading warehouse updates…'}
        {error && (
          <button
            type="button"
            className={`${secondary} mt-4`}
            onClick={() => {
              setError('');
              void load().catch((e) => setError(e.message));
            }}
          >
            Try again
          </button>
        )}
      </div>
    );
  const customer = data.role === 'CUSTOMER',
    closed = [
      'completed',
      'product-delivered',
      'handed-to-shipper',
      'cancelled',
      'request-cancelled',
      'cancelled-request',
    ].includes(data.originStatus || ''),
    editable = data.canEdit !== false && !closed,
    warehouse = editable && (data.role === 'WAREHOUSE' || data.superadmin),
    reviewer = editable && data.role === 'REVIEWER',
    receipts = data.document.receipts;
  return (
    <div className="space-y-6">
      {closed && (
        <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">
          This shipment is closed. Its receipt checks, photos and shipping
          history remain available below.
        </p>
      )}
      {!customer && !editable && !closed && (
        <p className="rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">
          You have read-only access to these warehouse records.
        </p>
      )}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">
            China warehouse
          </p>
          <h1 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
            {customer
              ? 'Your goods, step by step'
              : data.title || 'Receipt & dispatch details'}
          </h1>
          <p className="mt-2 break-words text-xs font-medium text-muted-foreground">
            {data.originId}
          </p>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {customer
              ? 'See what has arrived, check the photos and agree how your goods should ship.'
              : 'Receive, inspect and prepare goods for the customer’s agreed shipping plan.'}
          </p>
        </div>
        <button
          className={`${secondary} shrink-0 !px-3`}
          aria-label="Refresh warehouse updates"
          disabled={busy}
          onClick={() => void load().catch((e) => setError(e.message))}
        >
          <RefreshCw size={16} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </header>
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200"
        >
          {error}
        </div>
      )}
      <div className="grid grid-cols-3 gap-3">
        {[
          {
            label: 'Arrivals',
            value: receipts.length,
            icon: PackageCheck,
          },
          {
            label: 'Confirmed',
            value: receipts.filter(
              (r) =>
                ['CONFIRMED', 'OVERRIDDEN'].includes(r.review.state) &&
                r.review.revision === r.revision,
            ).length,
            icon: Check,
          },
          {
            label: 'Dispatches',
            value: data.document.dispatches.filter(
              (d) => d.state === 'DISPATCHED',
            ).length,
            icon: Truck,
          },
        ].map((s) => (
          <div
            key={s.label}
            className="min-w-0 rounded-2xl bg-muted/50 p-3.5 sm:p-4"
          >
            <s.icon size={18} className="mb-2 text-primary" />
            <strong className="block text-2xl tabular-nums">{s.value}</strong>
            <span className="mt-1 block text-xs text-muted-foreground">
              {s.label}
            </span>
          </div>
        ))}
      </div>
      {(data.source?.description || data.source?.expectedShipments) && (
        <details className={`group ${panel}`}>
          <WarehouseDisclosure>Original shipment details</WarehouseDisclosure>
          {data.source.description && (
            <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">
              {data.source.description}
            </p>
          )}
          {data.source.expectedShipments && (
            <p className="mt-3 text-sm">
              <span className="font-medium">Expected arrivals: </span>
              {data.source.expectedShipments}
            </p>
          )}
        </details>
      )}
      {data.document.intake && (
        <aside className={panel}>
          <h2 className="font-semibold">
            Initial shipping preference ·{' '}
            {data.document.intake.preference === 'MIXED'
              ? 'Air and sea'
              : 'Nominated shipper'}
          </h2>
          <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">
            {data.document.intake.note}
          </p>
        </aside>
      )}
      {!customer && data.originKind === 'PROCUREMENT' && (
        <a
          className={secondary}
          href={`/dashboard/procurement?pidOrder=${encodeURIComponent(data.originId)}`}
        >
          Open supplier receipt checks
        </a>
      )}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold">Received in China</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Each supplier arrival is checked separately. A partial arrival does
            not mean all your goods are here.
          </p>
        </div>
        {!receipts.length && (
          <div className={`${panel} py-10 text-center`}>
            <PackageCheck className="mx-auto mb-3 text-primary" size={32} />
            <h3 className="font-semibold">Waiting for the first arrival</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Your warehouse checks and inspection photos will appear here as
              goods arrive.
            </p>
          </div>
        )}
        {receipts.map((r, index) => (
          <article key={r.id} className={panel}>
            <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  Arrival {index + 1} ·{' '}
                  {new Date(r.receivedAt).toLocaleDateString('en-GB', {
                    timeZone: 'Africa/Lagos',
                  })}
                </p>
                <h3 className="mt-1 font-semibold">{r.supplier}</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Supplier tracking: {r.tracking || 'Recorded by the warehouse'}
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${r.review.state === 'FLAGGED' ? 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200' : 'bg-primary/10 text-primary'}`}
              >
                {r.published
                  ? statusLabel(r.review.state, customer)
                  : 'Inspection in progress'}
              </span>
            </header>
            <div className="space-y-3">
              {r.lines.map((line) => (
                <div key={line.id} className="rounded-xl bg-muted/40 p-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h4 className="font-medium">{line.name}</h4>
                    <span className="text-sm tabular-nums">
                      Received {line.received} · Accepted {line.accepted}
                    </span>
                  </div>
                  {line.note && (
                    <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">
                      {line.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
            {!!r.photoIds.length && (
              <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4">
                {r.photoIds.map((photoId) => (
                  <button
                    type="button"
                    key={photoId}
                    onClick={() => openImage(photoId)}
                    className="aspect-square overflow-hidden rounded-xl bg-muted"
                    aria-label="Open inspection photo"
                  >
                    <img
                      className="h-full w-full object-cover"
                      src={`${apiBase}/${id}/photos/${photoId}`}
                      alt="Goods received at the Sure Imports China warehouse"
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            )}
            {r.review.note && (
              <div className="mt-4 rounded-xl bg-muted/50 p-4 text-sm">
                <p className="font-medium">
                  {r.review.state === 'FLAGGED'
                    ? 'Problem reported'
                    : 'Recorded agreement'}
                </p>
                <p className="mt-1 whitespace-pre-line">{r.review.note}</p>
                {r.review.agreement && (
                  <p className="mt-2 text-muted-foreground">
                    {r.review.agreement}
                  </p>
                )}
              </div>
            )}
            {customer &&
              editable &&
              r.published &&
              !data.document.dispatches.some(
                (d) =>
                  d.state === 'DISPATCHED' &&
                  d.allocations.some((a) => a.receiptId === r.id),
              ) &&
              ['PENDING', 'CONFIRMED', 'OVERRIDDEN'].includes(
                r.review.state,
              ) && (
                <div className="mt-5 space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Review the product details and photos. Flag anything
                    incorrect before we dispatch.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      className={primary}
                      disabled={busy || r.review.state === 'CONFIRMED'}
                      onClick={() =>
                        void act('confirm_receipt', {
                          receiptId: r.id,
                          receiptRevision: r.revision,
                        })
                      }
                    >
                      <Check size={17} />
                      {r.review.state === 'CONFIRMED'
                        ? 'Goods confirmed'
                        : 'Confirm these goods'}
                    </button>
                    <details className="group">
                      <WarehouseDisclosure
                        className={`${secondary} cursor-pointer`}
                      >
                        <Flag size={16} />
                        Flag a problem
                      </WarehouseDisclosure>
                      <form
                        className="mt-3 grid gap-3"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void act('flag_receipt', {
                            receiptId: r.id,
                            receiptRevision: r.revision,
                            note: new FormData(e.currentTarget).get('note'),
                          });
                        }}
                      >
                        <textarea
                          className={field}
                          name="note"
                          required
                          maxLength={2000}
                          placeholder="Tell us what needs checking"
                        />
                        <button className={secondary} disabled={busy}>
                          Report problem
                        </button>
                      </form>
                    </details>
                  </div>
                </div>
              )}
            {customer && r.review.state === 'FLAGGED' && (
              <p className="mt-4 text-sm font-medium text-red-700 dark:text-red-300">
                Dispatch is on hold while your concern is reviewed.
              </p>
            )}
            {!customer &&
              editable &&
              !data.document.dispatches.some(
                (d) =>
                  d.state === 'DISPATCHED' &&
                  d.allocations.some((a) => a.receiptId === r.id),
              ) && (
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <WarehouseCamera
                    disabled={busy}
                    onCapture={(file) => photos(r, [file])}
                  />
                  <label className={`${secondary} cursor-pointer`}>
                    <ImageIcon size={17} />
                    Upload photos
                    <input
                      className="sr-only"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={busy}
                      onChange={(e) => {
                        void photos(r, e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {warehouse && !r.published && (
                    <button
                      className={primary}
                      disabled={busy || !r.photoIds.length}
                      onClick={() =>
                        void act('publish_receipt', { receiptId: r.id })
                      }
                    >
                      Send for customer review <ArrowRight size={16} />
                    </button>
                  )}
                  <p className="w-full text-xs text-muted-foreground">
                    Images only · up to 12 per arrival · changes require a fresh
                    customer review.
                  </p>
                </div>
              )}
            {warehouse &&
              data.originKind === 'SHIPPING_ONLY' &&
              !data.document.dispatches.some(
                (d) =>
                  d.state === 'DISPATCHED' &&
                  d.allocations.some((a) => a.receiptId === r.id),
              ) && (
                <ReceiptForm
                  initial={r}
                  busy={busy}
                  save={(receipt) =>
                    act('save_receipt', { receiptId: r.id, receipt })
                  }
                />
              )}
            {reviewer &&
              r.published &&
              r.review.state !== 'CONFIRMED' &&
              r.review.state !== 'OVERRIDDEN' && (
                <details className="group mt-5">
                  <WarehouseDisclosure className="cursor-pointer text-sm font-medium text-primary">
                    Record the customer’s agreement
                  </WarehouseDisclosure>
                  <form
                    className="mt-4 grid gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void act('override_receipt', {
                        receiptId: r.id,
                        receiptRevision: r.revision,
                        note: f.get('note'),
                        agreement: f.get('agreement'),
                      });
                    }}
                  >
                    <Field label="Reason for recording an agreement">
                      <textarea
                        className={field}
                        name="note"
                        required
                        maxLength={2000}
                      />
                    </Field>
                    <Field label="How and when the customer agreed">
                      <textarea
                        className={field}
                        name="agreement"
                        required
                        maxLength={2000}
                        placeholder="Channel, date and message/reference"
                      />
                    </Field>
                    <p className="text-xs text-muted-foreground">
                      The customer is notified. This preserves any earlier flag
                      in the audit history.
                    </p>
                    <button className={primary} disabled={busy}>
                      Record agreement
                    </button>
                  </form>
                </details>
              )}
          </article>
        ))}
        {warehouse && data.originKind === 'SHIPPING_ONLY' && (
          <ReceiptForm
            busy={busy}
            save={(receipt) => act('save_receipt', { receipt })}
          />
        )}
        {warehouse && data.originKind === 'PROCUREMENT' && (
          <p className="text-sm text-muted-foreground">
            Record quantities in the order’s supplier receipt checks. Those
            checks feed this screen automatically.
          </p>
        )}
        {warehouse && (
          <form
            className={panel}
            onSubmit={(e) => {
              e.preventDefault();
              void act('confirm_all_received', {
                note: new FormData(e.currentTarget).get('note'),
              });
            }}
          >
            <h3 className="font-semibold">Final receipt check</h3>
            <p className="mt-2 text-sm text-muted-foreground">
              Confirm the full expected shipment is here and every arrival has
              completed customer review.{' '}
              {data.originKind === 'PROCUREMENT' &&
                'Finish the existing purchasing warehouse verification too.'}
            </p>
            <textarea
              name="note"
              className={`${field} mt-4`}
              required
              maxLength={2000}
              aria-label="Final receipt confirmation"
              placeholder="Confirm all expected goods are received and checked"
            />
            <button className={`${primary} mt-3`} disabled={busy}>
              Confirm all goods received
            </button>
          </form>
        )}
        {data.document.completedReceiptCheck && (
          <p className="text-sm text-muted-foreground">
            Final receipt check recorded{' '}
            {new Date(data.document.completedReceiptCheck.at).toLocaleString(
              'en-GB',
              { timeZone: 'Africa/Lagos' },
            )}
            . New or changed arrivals require this check again.
          </p>
        )}
      </section>
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold">Shipping plans</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Different goods can travel by air or sea. Each dispatch has its own
            contents, measurement, charges and tracking.
          </p>
        </div>
        {data.document.dispatches.map((d) => (
          <article key={d.id} className={panel}>
            <div className="flex flex-wrap justify-between gap-3">
              <h3 className="flex items-center gap-2 font-semibold">
                {d.method === 'AIR' ? (
                  <Plane size={19} />
                ) : d.method === 'SEA' ? (
                  <Ship size={19} />
                ) : (
                  <Truck size={19} />
                )}{' '}
                {d.method === 'EXTERNAL'
                  ? 'Your nominated shipper'
                  : d.method === 'SEA'
                    ? 'Sea shipping'
                    : 'Air shipping'}
              </h3>
              <span className="text-xs font-medium text-primary">
                {statusLabel(d.state, customer)}
              </span>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              {d.measurement} {d.unit} · {d.destination}
            </p>
            <ul className="mt-3 space-y-1 text-sm">
              {d.allocations.map((a) => (
                <li key={a.receiptId + a.lineId}>
                  {receipts
                    .find((r) => r.id === a.receiptId)
                    ?.lines.find((l) => l.id === a.lineId)?.name ||
                    'Received goods'}{' '}
                  × {a.quantity}
                </li>
              ))}
            </ul>
            {d.quote && (
              <div className="mt-5 rounded-xl bg-muted/50 p-4">
                <h4 className="font-medium">Itemised charges</h4>
                {d.quote.lines.map((line, index) => (
                  <div
                    key={index}
                    className="mt-2 flex justify-between gap-4 text-sm"
                  >
                    <span>
                      {line.label} × {line.quantity}
                    </span>
                    <span>RMB {line.unitRmb} each</span>
                  </div>
                ))}
                <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-base font-semibold tabular-nums">
                  <span>
                    ₦
                    {Number(d.quote.totalNgn).toLocaleString('en-NG', {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                  <span>US${d.quote.totalUsd}</span>
                  <span>RMB {d.quote.totalRmb}</span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Conversion fixed when this quote was issued.
                </p>
                {customer && d.quote.invoiceId && (
                  <div className="mt-4">
                    <p className="mb-2 text-sm font-medium">
                      {
                        data.invoices?.find(
                          (i) => i.pidInvoice === d.quote?.invoiceId,
                        )?.invoiceNumber
                      }{' '}
                      ·{' '}
                      {data.invoices?.find(
                        (i) => i.pidInvoice === d.quote?.invoiceId,
                      )?.status === 'PAID'
                        ? 'Paid'
                        : 'Invoice payment pending'}
                    </p>
                    <a className={secondary} href="/dashboard/my-invoices">
                      View your invoices
                    </a>
                  </div>
                )}
                {d.quote.invoiceId && (
                  <p className="mt-2 text-xs">
                    Invoice linked · payment is recorded through the existing
                    invoice system.
                  </p>
                )}
              </div>
            )}
            {d.arrivedAt && (
              <p className="mt-3 text-sm font-medium text-primary">
                Arrived{' '}
                {new Date(d.arrivedAt).toLocaleDateString('en-GB', {
                  timeZone: 'Africa/Lagos',
                })}
                {d.releasedAt
                  ? ` · ${d.releaseMethod === 'PICKUP' ? 'Collected' : 'Released for onward delivery'} · ${d.releaseReference}`
                  : ''}
              </p>
            )}
            {customer && d.quote && (
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                {d.method === 'EXTERNAL'
                  ? 'The agreed fees are payable before handover to your nominated shipper.'
                  : data.originKind === 'PROCUREMENT'
                    ? 'You may pay the agreed balance as soon as the invoice is available or after arrival. Shipping can continue; the balance must be settled before collection or onward delivery.'
                    : d.countryName?.toLowerCase() === 'nigeria'
                      ? 'Your shipping payment is due after arrival in Lagos, before collection or onward delivery.'
                      : 'Settle the agreed invoice before dispatch.'}
              </p>
            )}
            {reviewer &&
              d.state === 'DISPATCHED' &&
              d.method !== 'EXTERNAL' &&
              !d.arrivedAt && (
                <form
                  className="mt-4 grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act('mark_arrived', {
                      dispatchId: d.id,
                      note: new FormData(e.currentTarget).get('note'),
                    });
                  }}
                >
                  <Field label="Arrival confirmation / reference">
                    <input
                      name="note"
                      className={field}
                      required
                      maxLength={2000}
                    />
                  </Field>
                  <button className={secondary} disabled={busy}>
                    Record{' '}
                    {d.countryName?.toLowerCase() === 'nigeria' ? 'Lagos ' : ''}
                    arrival
                  </button>
                </form>
              )}
            {reviewer && d.arrivedAt && !d.releasedAt && (
              <form
                className="mt-4 grid gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void act('release_dispatch', {
                    dispatchId: d.id,
                    method: f.get('method'),
                    reference: f.get('reference'),
                  });
                }}
              >
                <p className="text-xs text-muted-foreground">
                  The agreed balance must be paid before these goods leave the
                  destination office.
                </p>
                <Field label="How were these goods released?">
                  <select name="method" className={field}>
                    <option value="PICKUP">Customer collected</option>
                    <option value="WAYBILL">
                      Handed over for onward delivery
                    </option>
                  </select>
                </Field>
                <Field label="Collection acknowledgement / waybill reference">
                  <input
                    name="reference"
                    className={field}
                    required
                    maxLength={240}
                  />
                </Field>
                <button className={primary} disabled={busy}>
                  Record release
                </button>
              </form>
            )}
            {d.tracking && (
              <p className="mt-4 text-sm">
                <strong>
                  {d.method === 'EXTERNAL' ? 'Handover reference' : 'Tracking'}:
                </strong>{' '}
                {d.tracking}
              </p>
            )}
            {customer && editable && d.state === 'QUOTED' && (
              <button
                className={`${primary} mt-5`}
                disabled={busy}
                onClick={() =>
                  void act('accept_dispatch', {
                    dispatchId: d.id,
                    quoteId: d.quote?.id,
                  })
                }
              >
                Agree to this plan and charges <Check size={16} />
              </button>
            )}
            {reviewer && d.state === 'DRAFT' && (
              <QuoteForm
                dispatch={d}
                apiBase={apiBase}
                busy={busy}
                save={(lines) =>
                  act('quote_dispatch', {
                    dispatchId: d.id,
                    lines,
                    eligibilityConfirmed: true,
                  })
                }
              />
            )}
            {reviewer &&
              ['ACCEPTED', 'DISPATCHED'].includes(d.state) &&
              d.quote &&
              !d.quote.invoiceId &&
              Number(d.quote.totalRmb) > 0 && (
                <div className="mt-5 space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Create a draft tied to this agreed quote, then review and
                    issue it through Invoicing. This requires your existing
                    Invoicing permission.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      className={secondary}
                      disabled={busy}
                      onClick={() => void createInvoice(d.id, 'NGN')}
                    >
                      Prepare naira invoice
                    </button>
                    <button
                      className={secondary}
                      disabled={busy}
                      onClick={() => void createInvoice(d.id, 'USD')}
                    >
                      Prepare USD invoice
                    </button>
                  </div>
                </div>
              )}
            {reviewer && d.quote?.invoiceId && (
              <a
                className={`${secondary} mt-4`}
                href={`/dashboard/invoicing/${encodeURIComponent(d.quote.invoiceId)}`}
              >
                Review linked invoice
              </a>
            )}
            {d.quote?.refundId && d.state === 'CHANGE_PENDING' && (
              <div className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <p>
                  A refund is required before this paid plan can be replaced.
                  The earlier payment remains in the system.
                </p>
                {customer && (
                  <a
                    href="/dashboard/refunds"
                    className="mt-2 inline-block font-medium underline"
                  >
                    Open your refund balance
                  </a>
                )}
                {reviewer && d.state === 'CHANGE_PENDING' && (
                  <button
                    className={`${secondary} mt-3`}
                    disabled={busy}
                    onClick={() =>
                      void act('finish_dispatch_change', { dispatchId: d.id })
                    }
                  >
                    Verify refund settlement and release allocation
                  </button>
                )}
              </div>
            )}
            {reviewer &&
              d.quote?.invoiceId &&
              !['DISPATCHED', 'CANCELLED', 'CHANGE_PENDING'].includes(
                d.state,
              ) && (
                <details className="group mt-4">
                  <WarehouseDisclosure className="cursor-pointer text-sm text-primary">
                    Change an invoiced plan
                  </WarehouseDisclosure>
                  <form
                    className="mt-3 grid gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act('prepare_dispatch_change', {
                        dispatchId: d.id,
                        note: new FormData(e.currentTarget).get('note'),
                      });
                    }}
                  >
                    <p className="text-xs text-muted-foreground">
                      An unpaid invoice must be cancelled in Invoicing first. A
                      paid amount creates a customer refund; it must settle
                      before its quantities can be reallocated. Existing
                      payments are preserved.
                    </p>
                    <textarea
                      className={field}
                      name="note"
                      required
                      maxLength={2000}
                      placeholder="Customer request, agreement and reason for changing this plan"
                    />
                    <button className={secondary} disabled={busy}>
                      Begin agreed plan change
                    </button>
                  </form>
                </details>
              )}
            {warehouse && d.state === 'ACCEPTED' && (
              <form
                className="mt-4 grid gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act('dispatch', {
                    dispatchId: d.id,
                    tracking: new FormData(e.currentTarget).get('tracking'),
                  });
                }}
              >
                <Field
                  label={
                    d.method === 'EXTERNAL'
                      ? 'Handover reference'
                      : 'Shipping tracking reference'
                  }
                >
                  <input
                    className={field}
                    name="tracking"
                    required
                    maxLength={240}
                    defaultValue={d.tracking}
                  />
                </Field>
                <button className={primary} disabled={busy}>
                  <Truck size={17} />
                  Record dispatch
                </button>
              </form>
            )}
            {reviewer &&
              !['DISPATCHED', 'CANCELLED'].includes(d.state) &&
              !d.quote?.invoiceId && (
                <details className="group mt-4">
                  <WarehouseDisclosure className="cursor-pointer text-sm text-muted-foreground">
                    Cancel this undispatched plan
                  </WarehouseDisclosure>
                  <form
                    className="mt-3 grid gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act('cancel_dispatch', {
                        dispatchId: d.id,
                        note: new FormData(e.currentTarget).get('note'),
                      });
                    }}
                  >
                    <input
                      className={field}
                      name="note"
                      required
                      placeholder="Reason for cancelling"
                      maxLength={400}
                    />
                    <button className={secondary} disabled={busy}>
                      Cancel plan
                    </button>
                  </form>
                </details>
              )}
          </article>
        ))}
        {!data.document.dispatches.length && (
          <div className={panel}>
            <p className="text-sm text-muted-foreground">
              Your shipping plan will appear once the warehouse has checked the
              goods.
            </p>
          </div>
        )}
        {!customer && editable && (
          <DispatchForm
            receipts={receipts}
            dispatches={data.document.dispatches}
            plans={plans.filter(
              (p) =>
                !data.countryId ||
                p.countryId === data.countryId ||
                p.country === data.countryId,
            )}
            busy={busy}
            save={(dispatch) => act('save_dispatch', { dispatch })}
          />
        )}
      </section>
      {customer && editable && (
        <section className={panel}>
          <h2 className="font-semibold">Need to change how your goods ship?</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Ask to split air and sea, change the remaining goods to one method,
            or use another shipper. Goods already dispatched cannot be rerouted
            here. An outside-shipper handover may include consolidation,
            checking and forwarding fees, shown for your agreement first.
          </p>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void act('request_change', {
                note: new FormData(e.currentTarget).get('note'),
              });
            }}
          >
            <textarea
              className={field}
              name="note"
              required
              maxLength={2000}
              aria-label="Requested shipping change"
              placeholder="Which goods should change, and how would you like them shipped?"
            />
            <button className={secondary} disabled={busy}>
              Request a shipping change
            </button>
          </form>
        </section>
      )}
      {!!data.document.requests.length && (
        <section className={panel}>
          <h2 className="mb-4 font-semibold">Shipping change requests</h2>
          {data.document.requests.map((r) => (
            <div key={r.id} className="mb-4 rounded-xl bg-muted/40 p-4">
              <p className="whitespace-pre-line text-sm">{r.text}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {r.resolvedAt ? 'Resolved' : 'Awaiting review'} ·{' '}
                {new Date(r.at).toLocaleString('en-GB', {
                  timeZone: 'Africa/Lagos',
                })}
              </p>
              {reviewer && !r.resolvedAt && (
                <form
                  className="mt-3 flex flex-wrap gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act('resolve_request', {
                      requestId: r.id,
                      note: new FormData(e.currentTarget).get('note'),
                    });
                  }}
                >
                  <input
                    name="note"
                    className={field}
                    required
                    maxLength={400}
                    placeholder="Agreed resolution"
                  />
                  <button className={secondary} disabled={busy}>
                    Record resolution
                  </button>
                </form>
              )}
            </div>
          ))}
        </section>
      )}
      <section className={panel}>
        <p className="mb-3 text-xs text-muted-foreground">
          Times shown in WAT.
        </p>
        <h2 className="mb-4 flex items-center gap-2 font-semibold">
          <History size={19} />
          Order updates
        </h2>
        {!data.events.length ? (
          <p className="text-sm text-muted-foreground">
            Updates will appear here as your goods move through the warehouse.
          </p>
        ) : (
          <ol className="max-h-[30rem] space-y-5 overflow-y-auto pr-2">
            {data.events.map((event) => (
              <li key={event.id}>
                <p className="text-sm">{event.summary}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(event.createdAt).toLocaleString('en-GB', {
                    timeZone: 'Africa/Lagos',
                  })}
                  {!customer && event.actorKind
                    ? ` · ${event.actorKind.toLowerCase()}`
                    : ''}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
      {!customer && !!data.notifications?.length && (
        <section className={panel}>
          <h2 className="mb-4 font-semibold">Notification history</h2>
          <p className="mb-4 text-xs text-muted-foreground">
            Accepted means the mail server accepted the message; it is not proof
            that the person read it.
          </p>
          <div className="space-y-3">
            {data.notifications.map((notice) => (
              <div key={notice.id} className="rounded-xl bg-muted/40 p-4">
                <p className="text-sm font-medium">
                  {notice.recipientKind === 'CUSTOMER'
                    ? 'Customer update'
                    : 'Staff update'}{' '}
                  · {notice.status.replaceAll('_', ' ').toLowerCase()}
                </p>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  {new Date(notice.createdAt).toLocaleString('en-GB', {
                    timeZone: 'Africa/Lagos',
                  })}
                  {notice.providerId ? ` · ${notice.providerId}` : ''}
                  {notice.errorCode ? ` · ${notice.errorCode}` : ''}
                </p>
                {reviewer &&
                  ['REVIEW_REQUIRED', 'FAILED'].includes(notice.status) && (
                    <form
                      className="mt-3 grid gap-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void act('retry_notification', {
                          notificationId: notice.id,
                          confirmedNotDelivered: true,
                          note: new FormData(e.currentTarget).get('note'),
                        });
                      }}
                    >
                      <input
                        className={field}
                        name="note"
                        required
                        maxLength={2000}
                        placeholder="Delivery check and reason for retry"
                      />
                      <label className="flex gap-3 text-xs">
                        <input type="checkbox" required />I checked that this
                        message was not delivered.
                      </label>
                      <button className={secondary} disabled={busy}>
                        Retry notification
                      </button>
                    </form>
                  )}
              </div>
            ))}
          </div>
        </section>
      )}
      <dialog
        ref={viewer}
        aria-label="Inspection photo"
        className="max-h-[92vh] w-[min(94vw,900px)] rounded-2xl bg-background p-3 text-foreground backdrop:bg-black/70"
        onClose={() => setSelectedImage(null)}
      >
        <div className="mb-3 flex justify-between gap-4 px-2 pt-1">
          <h2 className="font-semibold">Inspection photo</h2>
          <button
            type="button"
            className={secondary}
            aria-label="Close photo"
            onClick={() => viewer.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        {selectedImage && (
          <img
            className="max-h-[75vh] w-full rounded-xl object-contain"
            src={`${apiBase}/${id}/photos/${selectedImage}`}
            alt="Detailed inspection of received goods"
          />
        )}
      </dialog>
    </div>
  );
}
function ReceiptForm({
  busy,
  save,
  initial,
}: {
  busy: boolean;
  save: (r: unknown) => Promise<void>;
  initial?: WarehouseReceipt;
}) {
  const [lines, setLines] = useState(
    initial?.lines.map((l) => ({
      name: l.name,
      received: l.received,
      accepted: l.accepted,
      note: l.note,
    })) || [{ name: '', received: '', accepted: '', note: '' }],
  );
  return (
    <details className={`group ${panel}`}>
      <WarehouseDisclosure className="flex cursor-pointer items-center gap-2 font-semibold">
        {initial ? 'Update this receipt' : 'Record an arrival'}
      </WarehouseDisclosure>
      <form
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void save({
            supplier: f.get('supplier'),
            tracking: f.get('tracking'),
            lines,
          });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier or parcel label">
            <input
              name="supplier"
              className={field}
              required
              maxLength={240}
              defaultValue={initial?.supplier}
            />
          </Field>
          <Field label="Supplier tracking / arrival reference">
            <input
              name="tracking"
              className={field}
              required
              maxLength={240}
              defaultValue={initial?.tracking}
            />
          </Field>
        </div>
        {lines.map((line, index) => (
          <div
            key={index}
            className="grid gap-3 rounded-xl bg-muted/40 p-4 sm:grid-cols-2"
          >
            {(['name', 'received', 'accepted', 'note'] as const).map((key) => (
              <Field
                key={key}
                label={
                  {
                    name: 'Product',
                    received: 'Quantity received',
                    accepted: 'Quantity accepted',
                    note: 'Inspection notes',
                  }[key]
                }
              >
                <input
                  className={field}
                  required={key !== 'note'}
                  inputMode={
                    key === 'received' || key === 'accepted'
                      ? 'decimal'
                      : undefined
                  }
                  value={line[key]}
                  onChange={(e) =>
                    setLines((old) =>
                      old.map((l, i) =>
                        i === index ? { ...l, [key]: e.target.value } : l,
                      ),
                    )
                  }
                />
              </Field>
            ))}
          </div>
        ))}
        <button
          className={secondary}
          type="button"
          disabled={busy || lines.length >= 100}
          onClick={() =>
            setLines((l) => [
              ...l,
              { name: '', received: '', accepted: '', note: '' },
            ])
          }
        >
          <Plus size={16} />
          Add another product
        </button>
        <button className={primary} disabled={busy}>
          Save receipt checks
        </button>
      </form>
    </details>
  );
}
function DispatchForm({
  receipts,
  dispatches,
  plans,
  busy,
  save,
}: {
  receipts: WarehouseReceipt[];
  dispatches: WarehouseDispatch[];
  plans: Plan[];
  busy: boolean;
  save: (d: unknown) => Promise<void>;
}) {
  const [method, setMethod] = useState('AIR'),
    [planId, setPlan] = useState(''),
    [unit, setUnit] = useState('KG');
  const available = plans.filter(
    (p) => (method === 'SEA') === /SEA/i.test(p.name),
  );
  const remaining = receipts
    .flatMap((r) =>
      r.lines.map((l) => ({
        receipt: r,
        line: l,
        quantity: availableWarehouseQuantity(
          dispatches,
          r.id,
          l.id,
          l.accepted,
        ),
      })),
    )
    .filter((item) => item.quantity !== '0');
  if (!remaining.length)
    return (
      <p className="rounded-xl bg-muted/40 p-4 text-sm text-muted-foreground">
        {receipts.length
          ? 'All accepted goods are assigned to shipping plans. To change an undispatched allocation, cancel or replace that plan first.'
          : 'Record received goods before preparing a dispatch.'}
      </p>
    );
  return (
    <details className={`group ${panel}`}>
      <WarehouseDisclosure className="flex cursor-pointer items-center gap-2 font-semibold">
        Prepare a dispatch
      </WarehouseDisclosure>
      <form
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            allocations = receipts.flatMap((r) =>
              r.lines.flatMap((l) => {
                const value = String(f.get(r.id + ':' + l.id) || '').trim();
                return value && Number(value) > 0
                  ? [{ receiptId: r.id, lineId: l.id, quantity: value }]
                  : [];
              }),
            );
          void save({
            method,
            planId,
            unit,
            allocations,
            measurement: f.get('measurement'),
            shipper: f.get('shipper') || '',
            destination: f.get('destination'),
            tracking: '',
            proposedCharges: String(f.get('extraRmb') || '').trim()
              ? [
                  {
                    label: String(f.get('extraLabel') || ''),
                    quantity: '1',
                    unitRmb: String(f.get('extraRmb')),
                  },
                ]
              : [],
            note: f.get('note') || '',
          });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How will these goods ship?">
            <select
              className={field}
              value={method}
              onChange={(e) => {
                setMethod(e.target.value);
                setPlan('');
                setUnit(e.target.value === 'SEA' ? 'CBM' : 'KG');
              }}
            >
              <option value="AIR">Air shipping</option>
              <option value="SEA">Sea shipping</option>
              <option value="EXTERNAL">Customer’s nominated shipper</option>
            </select>
          </Field>
          {method !== 'EXTERNAL' ? (
            <Field label="Configured shipping route">
              <select
                className={field}
                value={planId}
                required
                onChange={(e) => {
                  setPlan(e.target.value);
                  setUnit(
                    plans.find((p) => p.id === e.target.value)?.unit || 'KG',
                  );
                }}
              >
                <option value="">Choose a route</option>
                {available.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.country} · {p.name.replaceAll('_', ' ').toLowerCase()} ·{' '}
                    {p.currency} {p.rate}/{p.unit}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Nominated shipper">
              <input
                className={field}
                name="shipper"
                required
                maxLength={240}
              />
            </Field>
          )}
        </div>
        <Field
          label={
            method === 'EXTERNAL'
              ? 'Shipper handover address'
              : 'Destination / collection point'
          }
        >
          <input
            className={field}
            name="destination"
            required
            maxLength={1000}
          />
        </Field>
        <div className="space-y-3">
          <p className="text-sm font-medium">Allocate the accepted goods</p>
          {remaining.map(({ receipt: r, line: l, quantity }) => (
            <div
              key={r.id + l.id}
              className="flex flex-wrap items-center gap-3 rounded-xl bg-muted/40 p-3"
            >
              <span className="min-w-0 flex-1 text-sm">
                {l.name}
                <span className="mt-1 block text-xs text-muted-foreground">
                  Available: {quantity} of {l.accepted} · {r.supplier}
                </span>
              </span>
              <Field label="Quantity in this dispatch">
                <input
                  className={`${field} max-w-36`}
                  name={r.id + ':' + l.id}
                  inputMode="decimal"
                  type="number"
                  min="0"
                  max={quantity}
                  step="any"
                  placeholder="0"
                />
              </Field>
            </div>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={`Final billable ${unit === 'CBM' ? 'volume' : 'weight'} (${unit})`}
          >
            <input
              className={field}
              inputMode="decimal"
              name="measurement"
              required
            />
          </Field>
          {method === 'EXTERNAL' && (
            <Field label="Measurement unit">
              <select
                className={field}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              >
                <option>KG</option>
                <option>CBM</option>
              </select>
            </Field>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Proposed extra charge (optional)">
            <input
              className={field}
              name="extraLabel"
              maxLength={240}
              placeholder="For example, extra packing"
            />
          </Field>
          <Field label="Actual extra cost (RMB)">
            <input
              className={field}
              name="extraRmb"
              inputMode="decimal"
              placeholder="Leave blank if none"
            />
          </Field>
        </div>
        <Field label="Packing / dispatch note">
          <textarea className={field} name="note" maxLength={2000} />
        </Field>
        <button className={primary} disabled={busy}>
          Save dispatch plan
        </button>
      </form>
    </details>
  );
}
function QuoteForm({
  dispatch,
  apiBase,
  busy,
  save,
}: {
  dispatch: WarehouseDispatch;
  apiBase: string;
  busy: boolean;
  save: (lines: WarehouseCharge[]) => Promise<void>;
}) {
  const [lines, setLines] = useState<WarehouseCharge[]>([
    {
      label:
        dispatch.method === 'EXTERNAL'
          ? 'Consolidation and checks'
          : 'International shipping',
      quantity: '1',
      unitRmb: '',
    },
    ...(dispatch.proposedCharges || []),
  ]);
  useEffect(() => {
    if (dispatch.method === 'EXTERNAL')
      fetch(apiBase + '/fees', { cache: 'no-store' })
        .then((r) => r.json())
        .then((fees: FeeSettings) => {
          if (
            fees.consolidationRmb !== null &&
            fees.checkingRmb !== null &&
            fees.forwardingRmb !== null &&
            fees.consolidationRmb !== undefined
          )
            setLines([
              {
                label: 'Consolidation for nominated shipper',
                quantity: '1',
                unitRmb: fees.consolidationRmb,
              },
              {
                label: 'Goods checks',
                quantity: '1',
                unitRmb: fees.checkingRmb,
              },
              {
                label: 'Forwarding to nominated shipper',
                quantity: '1',
                unitRmb: fees.forwardingRmb,
              },
            ]);
        })
        .catch(() => {});
  }, [apiBase, dispatch.method]);
  return (
    <details className="group mt-5">
      <WarehouseDisclosure className="cursor-pointer text-sm font-semibold text-primary">
        Review charges and issue a quote
      </WarehouseDisclosure>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save(lines);
        }}
      >
        <p className="text-xs text-muted-foreground">
          Enter complete charges in RMB. Use the configured shipping rate and
          account for amounts already paid; do not charge prepaid shipping a
          second time. Naira and USD totals use the current system rates and are
          fixed when issued.
        </p>
        {lines.map((line, index) => (
          <div key={index} className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
            {(['label', 'quantity', 'unitRmb'] as const).map((key) => (
              <Field
                key={key}
                label={
                  {
                    label: 'Charge description',
                    quantity: 'Quantity',
                    unitRmb: 'Unit fee (RMB)',
                  }[key]
                }
              >
                <input
                  className={field}
                  required
                  value={line[key]}
                  inputMode={key === 'label' ? undefined : 'decimal'}
                  onChange={(e) =>
                    setLines((old) =>
                      old.map((l, i) =>
                        i === index ? { ...l, [key]: e.target.value } : l,
                      ),
                    )
                  }
                />
              </Field>
            ))}
          </div>
        ))}
        <button
          type="button"
          className={secondary}
          disabled={lines.length >= 30}
          onClick={() =>
            setLines((l) => [...l, { label: '', quantity: '1', unitRmb: '' }])
          }
        >
          <Plus size={16} />
          Add a charge
        </button>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" required className="mt-1" />
          <span>
            I checked the goods’ route eligibility, measurements and charges,
            including any prepaid amounts.
          </span>
        </label>
        <button className={primary} disabled={busy}>
          Issue quote for customer agreement
        </button>
      </form>
    </details>
  );
}
