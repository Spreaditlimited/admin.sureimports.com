'use client';
import { useWarehouseConfirmation } from './useWarehouseConfirmation';
import WarehouseDeliveryAddress from './WarehouseDeliveryAddress';
import { warehouseConfirmationCopy } from '@/lib/warehouse/confirmation';
import WarehouseDisclosure from './WarehouseDisclosure';
import WarehouseCamera from './WarehouseCamera';
import ShipmentTrackingReference from './ShipmentTrackingReference';
import SupplierParcels from './SupplierParcels';
import ReceiptForm from './WarehouseArrivalForm';
import {
  saveArrivalWithPhotos,
  type ArrivalSaveOptions,
  type ArrivalSaveResult,
} from '@/lib/warehouse/arrival';
import {
  expectedReceiptProgress,
  assertExpectedGoodsReceived,
} from '@/lib/warehouse/parcels';
import {
  availableWarehouseQuantity,
  feeLines,
  receiptApproved,
  decimalUnits,
} from '@/lib/warehouse/policy';
import {
  requestedShipmentDefaults,
  shippingRouteLabel,
  type RequestedShipping,
  type ShipmentArrangement,
} from '@/lib/warehouse/shipment';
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
  requestedShipping?: RequestedShipping;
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
function shipmentGoods(
  dispatch: WarehouseDispatch,
  receipts: WarehouseReceipt[],
) {
  const goods = new Map<string, { name: string; quantity: bigint }>();
  for (const allocation of dispatch.allocations) {
    const line = receipts
      .find((receipt) => receipt.id === allocation.receiptId)
      ?.lines.find((item) => item.id === allocation.lineId);
    const key =
      line?.productId || `${allocation.receiptId}:${allocation.lineId}`;
    const existing = goods.get(key);
    goods.set(key, {
      name: line?.name || 'Received goods',
      quantity:
        (existing?.quantity || BigInt(0)) +
        decimalUnits(allocation.quantity, 6),
    });
  }
  return [...goods].map(([id, item]) => ({
    id,
    name: item.name,
    quantity: `${item.quantity / BigInt(1000000)}${
      item.quantity % BigInt(1000000)
        ? '.' +
          String(item.quantity % BigInt(1000000))
            .padStart(6, '0')
            .replace(/0+$/, '')
        : ''
    }`,
  }));
}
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
        DISPATCHED: 'Shipped',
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
  accountCreated = false,
}: {
  id: string;
  apiBase?: string;
  accountCreated?: boolean;
}) {
  const [data, setData] = useState<Snapshot | null>(null),
    [error, setError] = useState(''),
    [working, setBusy] = useState(false),
    [plans, setPlans] = useState<Plan[]>([]),
    [routesLoading, setRoutesLoading] = useState(true),
    [selectedImage, setSelectedImage] = useState<string | null>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const { confirm, confirmationDialog, confirmationPending } =
    useWarehouseConfirmation();
  const busy = working || confirmationPending;
  async function confirmAction(
    action: string,
    payload: Record<string, unknown> = {},
  ) {
    if (!data) return false;
    const copy = warehouseConfirmationCopy[action];
    if (!copy) throw new Error('Confirmation for this action is unavailable.');
    const details = [{ label: data.originKind === 'PROCUREMENT' ? 'Order' : 'Shipment', value: data.originId }];
    const receipt = data.document.receipts.find(
      (item) => item.id === payload.receiptId,
    );
    const dispatch = data.document.dispatches.find(
      (item) => item.id === payload.dispatchId,
    );
    const supplied = payload.receipt as WarehouseReceipt | undefined;
    const arrival = receipt || supplied;
    if (arrival?.lines?.length)
      details.push({
        label: 'Goods',
        value: arrival.lines
          .map(
            (line) =>
              `${line.name} · received ${line.received}, passed inspection ${line.accepted}`,
          )
          .join('\n'),
      });
    if (dispatch) {
      details.push({
        label: 'Shipment plan',
        value: `${dispatch.method === 'EXTERNAL' ? 'Another agent in China' : dispatch.method === 'SEA' ? 'Sea shipping' : 'Air shipping'} · ${dispatch.measurement} ${dispatch.unit}\n${dispatch.destination}`,
      });
      if (dispatch.quote)
        details.push({
          label: 'Quoted total',
          value: `₦${Number(dispatch.quote.totalNgn).toLocaleString('en-NG', { minimumFractionDigits: 2 })} · US$${dispatch.quote.totalUsd} · RMB ${dispatch.quote.totalRmb}`,
        });
    }
    const parcel = payload.parcel as
      | { supplier?: string; tracking?: string }
      | undefined;
    const savedParcel = data.document.supplierParcels?.find(
      (item) => item.id === payload.parcelId,
    );
    if (parcel || savedParcel)
      details.push({
        label: 'Supplier parcel',
        value: `${(parcel || savedParcel)?.supplier || ''} · ${(parcel || savedParcel)?.tracking || ''}`,
      });
    if (typeof payload.note === 'string' && payload.note.trim())
      details.push({ label: 'Your note', value: payload.note });
    if (typeof payload.photoCount === 'number')
      details.push({
        label: 'Selected photos',
        value: String(payload.photoCount),
      });
    if (typeof payload.currency === 'string')
      details.push({ label: 'Invoice currency', value: payload.currency });
    const proposal = payload.dispatch as WarehouseDispatch | undefined;
    if (proposal) {
      details.push({
        label: 'Billable measurement',
        value: `${proposal.measurement} ${proposal.unit} · ${proposal.destination}`,
      });
      if (proposal.proposedCharges?.length)
        details.push({
          label: 'Extra charges',
          value: proposal.proposedCharges
            .map(
              (line) => `${line.label}: RMB ${line.unitRmb} × ${line.quantity}`,
            )
            .join('\n'),
        });
    }
    const products = payload.products as
      | Array<{ name: string; quantity: string }>
      | undefined;
    if (products?.length)
      details.push({
        label: 'Expected products',
        value: products
          .map((product) => `${product.name} × ${product.quantity}`)
          .join('\n'),
      });
    return confirm({ ...copy, details });
  }
  const load = useCallback(async () => {
    const response = await fetch(`${apiBase}/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    const value = await response.json();
    if (!response.ok)
      throw Error(value.message || 'Unable to load warehouse updates.');
    setData(value);
    setError('');
    return value as Snapshot;
  }, [apiBase, id]);
  useEffect(() => {
    let active = true;
    load()
      .then((value) => {
        if (active && value.role !== 'CUSTOMER')
          fetch(`${apiBase}/catalogue`, { cache: 'no-store' })
            .then(async (r) => {
              const body = await r.json();
              if (!r.ok)
                throw Error(
                  body.message || 'Shipping services could not be loaded.',
                );
              return body;
            })
            .then((p) => {
              if (active && Array.isArray(p)) setPlans(p);
            })
            .catch((e) => {
              if (active) setError(e.message);
            })
            .finally(() => {
              if (active) setRoutesLoading(false);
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
    if (!data || busy) return false;
    if (!(await confirmAction(action, payload))) return false;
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
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function uploadPhoto(receiptId: string, file: File) {
    const blob = await smallerImage(file),
      current = await load();
    const response = await fetch(
      `${apiBase}/${id}/receipts/${receiptId}/photos`,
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
  async function photos(
    receipt: WarehouseReceipt,
    files: FileList | File[] | null,
  ) {
    if (!files?.length || busy) return false;
    if (
      !(await confirmAction('upload_photos', {
        receiptId: receipt.id,
        photoCount: files.length,
      }))
    )
      return false;
    setBusy(true);
    setError('');
    try {
      for (const file of Array.from(files)) await uploadPhoto(receipt.id, file);
      await load();
      return true;
    } catch (error) {
      setError((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function saveArrival(
    receipt: unknown,
    files: File[],
    options: ArrivalSaveOptions,
  ): Promise<ArrivalSaveResult> {
    if (!data || busy)
      return {
        uploaded: 0,
        error: 'Please wait for the current update to finish.',
      };
    if (
      !(await confirmAction('save_receipt', {
        receipt,
        receiptId: options.receiptId,
        photoCount: files.length,
      }))
    )
      return { uploaded: 0, cancelled: true };
    setBusy(true);
    setError('');
    try {
      const result = await saveArrivalWithPhotos({
        receiptId: options.receiptId,
        resume: options.resume,
        files,
        uploadPhoto,
        saveDetails: async () => {
          const response = await fetch(`${apiBase}/${encodeURIComponent(id)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'save_receipt',
              revision: data.revision,
              receipt,
              receiptId: options.receiptId,
              overageConfirmation: options.overageConfirmation,
              createKey: options.receiptId ? undefined : options.createKey,
            }),
          });
          const body = await response.json();
          if (!response.ok)
            throw Error(body.message || 'Unable to save this arrival.');
          if (typeof body.receiptId !== 'string')
            throw Error(
              'The arrival could not be identified. Refresh before retrying.',
            );
          return body.receiptId;
        },
      });
      try {
        const snapshot = await load();
        result.receipt = snapshot.document.receipts.find(
          (item) => item.id === result.receiptId,
        );
      } catch {
        result.error ||= 'Refresh the warehouse record before continuing.';
      }
      return result;
    } finally {
      setBusy(false);
    }
  }
  async function createInvoice(dispatchId: string, currency: string) {
    if (!data || busy) return;
    if (!(await confirmAction('create_invoice', { dispatchId, currency })))
      return;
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
  const receiptProgress = expectedReceiptProgress(data.document);
  const pendingReviews = receipts.filter(
    (receipt) => !receiptApproved(receipt),
  );
  const customerReviewsDue = receipts.filter(
    (receipt) => receipt.published && receipt.review.state === 'PENDING',
  );
  let receiptBlocker = '';
  if (warehouse && data.originKind === 'SHIPPING_ONLY') {
    try {
      assertExpectedGoodsReceived(data.document);
    } catch (error) {
      receiptBlocker = (error as Error).message;
    }
    if (!receiptBlocker && pendingReviews.length)
      receiptBlocker = `All expected quantities are received and have passed the warehouse check. ${pendingReviews.length} arrival ${pendingReviews.length === 1 ? 'record still needs' : 'records still need'} completed customer review.`;
    if (
      !receiptBlocker &&
      data.document.requests.some((request) => !request.resolvedAt)
    )
      receiptBlocker =
        'Resolve the open parcel issues and shipping requests before the final check.';
    if (!receiptBlocker && !receipts.length)
      receiptBlocker =
        'Record the product arrivals before completing this check.';
  }
  return (
    <div
      className={
        customer
          ? 'mx-auto w-full max-w-6xl space-y-6 sm:space-y-8'
          : 'space-y-6'
      }
    >
      {confirmationDialog}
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
      {customer && accountCreated && (
        <aside className="rounded-2xl bg-primary/10 p-4 sm:p-5" role="status">
          <h2 className="font-semibold">Your shipment and account are ready</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Check your email to set a password for future sign-ins. You can
            manage this shipment and record supplier parcels now.
          </p>
        </aside>
      )}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">
            China warehouse
          </p>
          <h1 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
            {customer
              ? 'Your shipment'
              : data.title || 'Receipt & dispatch details'}
          </h1>
          {(!customer || data.originKind !== 'SHIPPING_ONLY') && (
            <p className="mt-2 break-words text-xs font-medium text-muted-foreground">
              {data.originId}
            </p>
          )}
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
      {customer && data.originKind === 'SHIPPING_ONLY' && (
        <ShipmentTrackingReference
          reference={data.originId}
          publicTracking={
            data.requestedShipping?.country?.toLowerCase() === 'nigeria'
          }
        />
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200"
        >
          {error}
        </div>
      )}
      {customer && data.originKind === 'SHIPPING_ONLY' && (
        <WarehouseDeliveryAddress
          reference={data.originId}
          expanded={!data.document.supplierParcels?.length}
        />
      )}
      {customer && editable && customerReviewsDue.length > 0 && (
        <aside className="flex flex-col gap-4 rounded-2xl bg-primary/5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-primary/10 p-2.5 text-primary">
              <PackageCheck size={22} />
            </span>
            <div>
              <h2 className="font-semibold">
                Your inspection photos are ready
              </h2>
              <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
                {customerReviewsDue.length}{' '}
                {customerReviewsDue.length === 1
                  ? 'arrival needs'
                  : 'arrivals need'}{' '}
                your review. Check the photos, then confirm the goods or tell us
                what needs attention.
              </p>
            </div>
          </div>
          <a
            href="#shipment-inspections"
            className={`${primary} shrink-0 self-start sm:self-auto`}
          >
            Review arrivals <ArrowRight size={16} />
          </a>
        </aside>
      )}
      <div className="grid grid-cols-3 gap-3">
        {[
          {
            label: customer ? 'Inspection reports' : 'Arrivals',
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
            label: 'Shipped',
            value: data.document.dispatches.filter(
              (d) => d.state === 'DISPATCHED',
            ).length,
            icon: Truck,
          },
        ].map((s) => (
          <div
            key={s.label}
            className="flex min-w-0 flex-col rounded-2xl bg-muted/40 p-3.5 sm:flex-row sm:items-center sm:gap-3 sm:p-4"
          >
            <s.icon size={18} className="mb-2 shrink-0 text-primary sm:mb-0" />
            <div>
              <strong className="block text-2xl tabular-nums">{s.value}</strong>
              <span className="mt-1 block text-xs text-muted-foreground">
                {s.label}
              </span>
            </div>
          </div>
        ))}
      </div>
      {(data.requestedShipping ||
        data.source?.description ||
        data.source?.expectedShipments) && (
        <details className={`group ${panel}`}>
          <WarehouseDisclosure>Original shipment details</WarehouseDisclosure>
          {data.requestedShipping && (
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Requested service</dt>
                <dd className="mt-1 font-medium">
                  {shippingRouteLabel(data.requestedShipping.planName)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Destination</dt>
                <dd className="mt-1 font-medium">
                  {data.requestedShipping.country || 'Needs review'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">
                  Arrival / collection point
                </dt>
                <dd className="mt-1">
                  {data.requestedShipping.destination || 'Needs review'}
                </dd>
              </div>
            </dl>
          )}
          {data.source?.description && (
            <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">
              {data.source.description}
            </p>
          )}
          {data.source?.expectedShipments && (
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
      {data.originKind === 'SHIPPING_ONLY' &&
        (customer && !!data.document.supplierParcels?.length ? (
          <details className={`group ${panel}`}>
            <WarehouseDisclosure>
              Supplier parcels{' '}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {data.document.supplierParcels.length} recorded
              </span>
            </WarehouseDisclosure>
            <div className="mt-5">
              <SupplierParcels
                doc={data.document}
                canRecord={!closed && data.canEdit !== false}
                busy={busy}
                act={act}
              />
            </div>
          </details>
        ) : (
          <SupplierParcels
            doc={data.document}
            canRecord={!closed && customer && data.canEdit !== false}
            busy={busy}
            act={act}
          />
        ))}
      {!customer && data.originKind === 'PROCUREMENT' && (
        <a
          className={secondary}
          href={`/dashboard/procurement?pidOrder=${encodeURIComponent(data.originId)}`}
        >
          Open supplier receipt checks
        </a>
      )}
      <section id="shipment-inspections" className="scroll-mt-28 space-y-5">
        <div>
          <h2 className="text-xl font-semibold">
            {customer ? 'Arrival inspections' : 'Received in China'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {customer ? (
              'Review each arrival separately. Open a photo for a closer look, then confirm the goods or flag a problem.'
            ) : (
              <>
                Each received product has its own inspection photos and
                confirmation. Later quantities are recorded separately; a
                partial arrival does not mean all your goods are here.
              </>
            )}
          </p>
        </div>
        {!customer && receiptProgress.length > 0 && (
          <section
            className={`${panel} space-y-4`}
            aria-label="Expected and received quantities"
          >
            <div>
              <h3 className="font-semibold">What is still outstanding?</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Expected is the full request. Supplier-dispatched is what the
                customer has recorded in parcels; received is what the warehouse
                has actually counted.
              </p>
            </div>
            {receiptProgress.map((product) => (
              <div key={product.id} className="border-t border-border pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">{product.name}</h4>
                  <span
                    className={`text-xs font-medium ${product.remaining === '0' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-200'}`}
                  >
                    {product.remaining === '0'
                      ? 'All expected units received'
                      : `${product.remaining} still to arrive`}
                  </span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {[
                    ['Expected', product.expected],
                    ['Supplier-dispatched', product.dispatched],
                    ['Received', product.received],
                    ['Passed inspection', product.passed],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="mt-1 font-semibold tabular-nums">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                {product.notDispatched !== '0' && (
                  <p className="mt-3 text-xs leading-5 text-muted-foreground">
                    Supplier dispatch details have not yet been recorded for{' '}
                    {product.notDispatched} expected units.
                  </p>
                )}
              </div>
            ))}
          </section>
        )}
        {!receipts.length && (
          <div className={`${panel} py-10 text-center`}>
            <PackageCheck className="mx-auto mb-3 text-primary" size={32} />
            <h3 className="font-semibold">
              {customer &&
              data.document.supplierParcels?.some((p) => p.warehouseReceived)
                ? 'Inspection under way'
                : 'Waiting for the first arrival'}
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              {customer &&
              data.document.supplierParcels?.some((p) => p.warehouseReceived)
                ? 'A supplier parcel has arrived. We will notify you when its inspection photos are ready for your review.'
                : 'Your warehouse checks and inspection photos will appear here as goods arrive.'}
            </p>
          </div>
        )}
        {receipts.map((r, index) => (
          <article key={r.id} className={`${panel} overflow-hidden`}>
            <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  Arrival {index + 1} ·{' '}
                  {new Date(r.receivedAt).toLocaleDateString('en-GB', {
                    timeZone: 'Africa/Lagos',
                  })}
                </p>
                <h3 className="mt-1 text-lg font-semibold tracking-tight">
                  {r.lines.length === 1 ? r.lines[0].name : r.supplier}
                </h3>
                {r.lines.length === 1 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {r.supplier}
                  </p>
                )}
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
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <h4 className="font-medium">{line.name}</h4>
                    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Received
                        </dt>
                        <dd className="mt-1 font-semibold tabular-nums">
                          {line.received}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Passed inspection
                        </dt>
                        <dd className="mt-1 font-semibold tabular-nums">
                          {line.accepted}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  {line.overage && (
                    <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm leading-6 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                      Supplier overdelivery: {line.overage.quantity} extra
                      units. {line.overage.reason}
                    </p>
                  )}
                  {line.note && (
                    <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">
                      {line.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
            {r.lines.length > 1 && (
              <p className="mt-4 text-xs text-muted-foreground">
                Earlier arrival record: these existing photos cover the products
                listed together above.
              </p>
            )}
            {!!r.photoIds.length && (
              <div className="mt-5">
                <p className="text-xs font-medium text-muted-foreground">
                  Inspection photos · {r.photoIds.length}{' '}
                  <span className="font-normal">· Select to enlarge</span>
                </p>
                <div
                  className="mt-3 flex flex-wrap gap-3"
                  aria-label={
                    r.lines.length === 1
                      ? `Inspection photos: ${r.lines[0].name}`
                      : 'Photos for the earlier grouped arrival'
                  }
                >
                  {r.photoIds.map((photoId) => (
                    <button
                      type="button"
                      key={photoId}
                      onClick={() => openImage(photoId)}
                      className="w-36 max-w-full shrink-0 self-start overflow-hidden rounded-xl transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:w-44"
                      aria-label="Open inspection photo"
                    >
                      <img
                        className="block h-auto w-full"
                        src={`${apiBase}/${id}/photos/${photoId}`}
                        alt={
                          r.lines.length === 1
                            ? `${r.lines[0].name}: warehouse inspection`
                            : 'Earlier warehouse arrival inspection'
                        }
                        loading="lazy"
                      />
                    </button>
                  ))}
                </div>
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
                <div className="mt-5 space-y-4 rounded-xl bg-muted/30 p-4 sm:p-5">
                  <p className="text-sm text-muted-foreground">
                    Review the product details and photos. Flag anything
                    incorrect before we dispatch.
                  </p>
                  <div className="flex flex-col items-start gap-3 sm:flex-row sm:flex-wrap">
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
                        ? r.lines.length === 1
                          ? 'Product confirmed'
                          : 'Goods confirmed'
                        : r.lines.length === 1
                          ? 'Confirm this product'
                          : 'Confirm these goods'}
                    </button>
                    <details className="group w-full min-w-0 sm:w-auto sm:max-w-md">
                      <WarehouseDisclosure
                        className={`${secondary} cursor-pointer`}
                      >
                        <Flag size={16} />
                        Flag a problem
                      </WarehouseDisclosure>
                      <form
                        className="mt-3 grid w-full gap-3 sm:w-80 sm:max-w-full"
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
                          aria-label="Describe the problem with this product"
                          required
                          maxLength={2000}
                          placeholder="Tell us what needs checking"
                        />
                        <button
                          className={`${secondary} justify-self-start`}
                          disabled={busy}
                        >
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
                  document={data.document}
                  busy={busy}
                  save={saveArrival}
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
            document={data.document}
            busy={busy}
            save={saveArrival}
          />
        )}
        {warehouse && (
          <details className={`group ${panel}`}>
            <WarehouseDisclosure>
              Report an unrecognised parcel or incorrect contents
            </WarehouseDisclosure>
            <form
              className="mt-4 space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const fields = new FormData(form);
                if (
                  await act('report_parcel_issue', {
                    tracking: fields.get('tracking'),
                    note: fields.get('note'),
                  })
                )
                  form.reset();
              }}
            >
              <p className="text-sm leading-6 text-muted-foreground">
                If tracking does not match, goods are missing, or a supplier
                sent unexpected items, record the issue here. A reviewer must
                resolve it before dispatch. Keep the goods separate; do not
                substitute another product.
              </p>
              <Field label="Number on the parcel (if legible)">
                <input name="tracking" className={field} maxLength={160} />
              </Field>
              <Field label="What needs to be checked?">
                <textarea
                  name="note"
                  className={field}
                  rows={3}
                  required
                  maxLength={2000}
                />
              </Field>
              <button className={secondary} disabled={busy}>
                Send issue for review
              </button>
            </form>
          </details>
        )}
        {warehouse && data.originKind === 'PROCUREMENT' && (
          <p className="text-sm text-muted-foreground">
            Record quantities in the order’s supplier receipt checks. Those
            checks feed this screen automatically.
          </p>
        )}
        {warehouse && data.originKind === 'SHIPPING_ONLY' && (
          <div
            className="rounded-xl bg-muted/40 p-4 text-sm leading-6"
            role="status"
          >
            <p className="font-semibold">Dispatch readiness</p>
            <p className="mt-1 text-muted-foreground">
              {receiptBlocker ||
                'All expected goods are received, have passed inspection and have completed customer review. Record dispatch below when the goods leave the warehouse; the final warehouse confirmation is saved automatically.'}
            </p>
          </div>
        )}
        {warehouse && data.originKind !== 'SHIPPING_ONLY' && (
          <form
            key={`final-receipt-${data.revision}`}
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
            {receiptBlocker && (
              <p
                role="status"
                className="mt-4 rounded-xl bg-muted p-3 text-sm leading-6"
              >
                {receiptBlocker}
              </p>
            )}
            <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm leading-6">
              <input
                type="checkbox"
                name="note"
                value="All expected goods have been received and checked, and every arrival has completed customer review."
                required
                defaultChecked={!!data.document.completedReceiptCheck}
                disabled={busy || !!receiptBlocker}
                className="mt-1 h-4 w-4 shrink-0 accent-primary"
              />
              <span>
                All expected goods have been received and checked, and every
                arrival has completed customer review.
              </span>
            </label>
            <button
              className={`${primary} mt-3`}
              disabled={busy || !!receiptBlocker}
            >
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
            .{' '}
            {data.originKind === 'SHIPPING_ONLY'
              ? 'Quantities and customer reviews are checked again when dispatch is recorded.'
              : 'New or changed arrivals require this check again.'}
          </p>
        )}
      </section>
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold">Ship from China</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Sure Imports ships the goods using the method requested on this
            order. Standard consolidation and checking are free. Split shipments
            and forwarding to another agent are handled only when requested.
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
                  ? 'Forward to another agent in China'
                  : d.method === 'SEA'
                    ? 'Sea shipping with Sure Imports'
                    : 'Air shipping with Sure Imports'}
              </h3>
              <span className="text-xs font-medium text-primary">
                {statusLabel(d.state, customer)}
              </span>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              {d.measurement} {d.unit} · {d.destination}
            </p>
            <ul className="mt-3 space-y-1 text-sm">
              {shipmentGoods(d, receipts).map((product) => (
                <li key={product.id}>
                  {product.name} × {product.quantity}
                </li>
              ))}
            </ul>
            {!customer && d.method === 'EXTERNAL' && (
              <div className="mt-5 rounded-xl bg-muted/40 p-4">
                <h4 className="text-sm font-semibold">
                  Forwarding for this order
                </h4>
                <p className="mt-1 text-sm text-muted-foreground">
                  {d.forwardingRmb != null
                    ? `Actual cost: RMB ${d.forwardingRmb}`
                    : 'Awaiting the warehouse manager’s actual forwarding cost.'}
                </p>
                {warehouse && d.state === 'DRAFT' && (
                  <form
                    key={`${d.id}:${d.forwardingRmb ?? ''}`}
                    className="mt-4 grid max-w-xl gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act('set_forwarding_cost', {
                        dispatchId: d.id,
                        forwardingRmb: new FormData(e.currentTarget).get(
                          'forwardingRmb',
                        ),
                      });
                    }}
                  >
                    <Field label="Actual forwarding cost (RMB)">
                      <input
                        className={field}
                        name="forwardingRmb"
                        inputMode="decimal"
                        required
                        maxLength={30}
                        defaultValue={d.forwardingRmb ?? ''}
                        placeholder="Enter 0 only if forwarding is free"
                      />
                    </Field>
                    <button className={secondary} disabled={busy}>
                      Save forwarding cost
                    </button>
                  </form>
                )}
                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  Applies only to these goods and this handover. Consolidation
                  and checking fees come from Settings.{' '}
                  {data.originKind === 'SHIPPING_ONLY'
                    ? 'The warehouse manager issues the complete quote directly for customer approval.'
                    : 'The reviewer issues the complete quote for customer agreement.'}
                </p>
              </div>
            )}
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
            {warehouse &&
              data.originKind === 'SHIPPING_ONLY' &&
              d.state === 'DRAFT' && (
                <div className="mt-5 space-y-3 rounded-xl bg-muted/40 p-4">
                  <p className="text-sm leading-6 text-muted-foreground">
                    Shipping is calculated from the configured rate and this
                    shipment’s billable measurement. Recorded extra charges are
                    included with their reasons. Send the quote directly to the
                    customer for approval.
                  </p>
                  <button
                    className={primary}
                    disabled={busy}
                    onClick={() =>
                      void act('issue_dispatch', { dispatchId: d.id })
                    }
                  >
                    Issue shipping quote <ArrowRight size={16} />
                  </button>
                </div>
              )}
            {(reviewer || (warehouse && data.originKind === 'PROCUREMENT')) &&
              data.originKind !== 'SHIPPING_ONLY' &&
              d.state === 'DRAFT' && (
                <QuoteForm
                  dispatch={d}
                  apiBase={apiBase}
                  busy={busy}
                  save={(lines, feeSettingsRevision) =>
                    act('quote_dispatch', {
                      feeSettingsRevision,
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
                {d.method === 'EXTERNAL' ? (
                  <Field label="Handover reference">
                    <input
                      className={field}
                      name="tracking"
                      required
                      maxLength={240}
                      defaultValue={d.tracking}
                    />
                  </Field>
                ) : (
                  <p className="text-sm leading-6 text-muted-foreground">
                    The customer’s Sure Imports tracking number stays the same:{' '}
                    <strong className="break-all font-mono text-foreground">
                      {data.originId}
                    </strong>
                    . Recording dispatch verifies the received goods and
                    customer reviews, saves your final warehouse confirmation,
                    updates the customer’s dashboard and queues an email
                    notification.
                  </p>
                )}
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
                    Cancel this unshipped shipment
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
                      Cancel shipment
                    </button>
                  </form>
                </details>
              )}
          </article>
        ))}
        {customer && !data.document.dispatches.length && (
          <div className={panel}>
            <p className="text-sm text-muted-foreground">
              Your shipment details will appear once the warehouse has checked
              the goods and recorded the final billable weight or volume.
            </p>
          </div>
        )}
        {!customer &&
          editable &&
          (data.originKind !== 'SHIPPING_ONLY' || warehouse) && (
            <DispatchForm
              issueDirectly={data.originKind === 'SHIPPING_ONLY'}
              routesLoading={routesLoading}
              request={data.requestedShipping}
              preference={data.document.intake?.preference}
              requestNote={data.document.intake?.note}
              receipts={receipts}
              dispatches={data.document.dispatches}
              plans={plans.filter(
                (p) =>
                  !data.countryId ||
                  p.countryId === data.countryId ||
                  p.country.toLowerCase() === data.countryId.toLowerCase(),
              )}
              busy={busy}
              save={(dispatch) =>
                act(
                  data.originKind === 'SHIPPING_ONLY'
                    ? 'issue_dispatch'
                    : 'save_dispatch',
                  { dispatch },
                )
              }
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
          <h2 className="mb-4 font-semibold">Requests and parcel issues</h2>
          {data.document.requests.map((r) => (
            <div key={r.id} className="mb-4 rounded-xl bg-muted/40 p-4">
              <p className="mb-2 text-xs font-semibold text-primary">
                {r.kind === 'PARCEL_ISSUE' ? 'Parcel issue' : 'Shipping change'}
                {r.tracking ? ' · ' + r.tracking : ''}
              </p>
              <p className="whitespace-pre-line text-sm">{r.text}</p>
              {r.resolutionNote && (
                <p className="mt-2 whitespace-pre-line text-sm">
                  <strong>Resolution: </strong>
                  {r.resolutionNote}
                </p>
              )}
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
              <li
                key={event.id}
                className="relative border-l border-border pl-5 before:absolute before:-left-1 before:top-1.5 before:h-2 before:w-2 before:rounded-full before:bg-primary/60"
              >
                <p className="text-sm leading-6">{event.summary}</p>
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
function DispatchForm({
  issueDirectly = false,
  routesLoading,
  request,
  preference,
  requestNote,
  receipts,
  dispatches,
  plans,
  busy,
  save,
}: {
  issueDirectly?: boolean;
  routesLoading: boolean;
  request?: RequestedShipping;
  preference?: 'MIXED' | 'EXTERNAL';
  requestNote?: string;
  receipts: WarehouseReceipt[];
  dispatches: WarehouseDispatch[];
  plans: Plan[];
  busy: boolean;
  save: (d: unknown) => Promise<void | boolean>;
}) {
  const inherited = requestedShipmentDefaults(request, plans);
  const [arrangement, setArrangement] = useState<ShipmentArrangement>(
    preference === 'EXTERNAL'
      ? 'EXTERNAL'
      : preference === 'MIXED'
        ? 'SPLIT'
        : 'REQUESTED',
  );
  const [changedMethod, setChangedMethod] = useState<'AIR' | 'SEA'>(
    inherited.method,
  );
  const [changedPlan, setChangedPlan] = useState('');
  const [externalUnit, setExternalUnit] = useState<'KG' | 'CBM'>('KG');
  const [destination, setDestination] = useState<string | null>(null);
  const [agentAddress, setAgentAddress] = useState('');
  const [measurement, setMeasurement] = useState('');
  const [extras, setExtras] = useState<WarehouseCharge[]>([]);
  const method =
    arrangement === 'EXTERNAL'
      ? 'EXTERNAL'
      : arrangement === 'REQUESTED'
        ? inherited.method
        : changedMethod;
  const planId =
    arrangement === 'REQUESTED'
      ? inherited.planId
      : changedPlan ||
        (changedMethod === inherited.method ? inherited.planId : '');
  const selectedRoute = plans.find((p) => p.id === planId);
  const unit =
    method === 'EXTERNAL'
      ? externalUnit
      : selectedRoute?.unit ||
        (method === 'SEA' && /nigeria|ghana/i.test(request?.country || '')
          ? 'CBM'
          : inherited.unit);
  const available = plans.filter(
    (p) => (method === 'SEA') === /SEA/i.test(p.name),
  );
  const remaining = receipts
    .flatMap((receipt) =>
      receipt.lines.map((line) => ({
        receipt,
        line,
        quantity: availableWarehouseQuantity(
          dispatches,
          receipt.id,
          line.id,
          line.accepted,
        ),
      })),
    )
    .filter((item) => item.quantity !== '0');
  if (!remaining.length)
    return (
      <p className="rounded-xl bg-muted/40 p-4 text-sm text-muted-foreground">
        {receipts.length
          ? 'All accepted goods are included in the shipments above. To change unshipped goods, cancel or replace the relevant shipment first.'
          : 'Record and check the supplier arrivals before preparing this shipment.'}
      </p>
    );
  const routeMissing =
    method !== 'EXTERNAL' && !selectedRoute && !routesLoading;
  const routePending = method !== 'EXTERNAL' && routesLoading;
  return (
    <section className={panel} aria-label="Prepare shipment">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">Prepare shipment</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {issueDirectly
              ? 'Enter the final billable measurement and any extra charges. We calculate shipping from the configured rate and send the quote directly to the customer for approval.'
              : 'Start with the customer’s request. Record the final measurement and any additional costs before reviewer approval.'}
          </p>
        </div>
        <span className="rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">
          {arrangement === 'EXTERNAL'
            ? 'Customer requested another agent'
            : 'Shipped by Sure Imports'}
        </span>
      </div>
      <form
        key={arrangement}
        className="mt-5 space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (routeMissing || routePending) return;
          const f = new FormData(e.currentTarget);
          const allocations =
            arrangement === 'REQUESTED'
              ? remaining.map(({ receipt, line, quantity }) => ({
                  receiptId: receipt.id,
                  lineId: line.id,
                  quantity,
                }))
              : remaining.flatMap(({ receipt, line }) => {
                  const quantity = String(
                    f.get(receipt.id + ':' + line.id) || '',
                  ).trim();
                  return quantity && Number(quantity) > 0
                    ? [{ receiptId: receipt.id, lineId: line.id, quantity }]
                    : [];
                });
          void save({
            method,
            planId: method === 'EXTERNAL' ? null : planId,
            unit,
            allocations,
            arrangement,
            arrangementNote:
              arrangement !== 'REQUESTED'
                ? f.get('arrangementNote')
                : undefined,
            measurement: f.get('measurement'),
            shipper: f.get('shipper') || '',
            destination:
              method === 'EXTERNAL'
                ? agentAddress
                : (destination ?? inherited.destination),
            tracking: '',
            forwardingRmb:
              method === 'EXTERNAL'
                ? String(f.get('forwardingRmb') || '').trim() || null
                : undefined,
            proposedCharges: issueDirectly
              ? extras
              : String(f.get('extraRmb') || '').trim()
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
        {arrangement !== 'EXTERNAL' && (
          <div className="rounded-xl bg-muted/40 p-4">
            <div className="flex items-start gap-3">
              {method === 'SEA' ? (
                <Ship className="mt-0.5 shrink-0 text-primary" size={20} />
              ) : (
                <Plane className="mt-0.5 shrink-0 text-primary" size={20} />
              )}
              <div>
                <p className="font-semibold">
                  {shippingRouteLabel(selectedRoute?.name || request?.planName)}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  China → {request?.country || 'Destination needs review'}
                </p>
                {issueDirectly && selectedRoute && (
                  <p className="mt-2 text-sm font-medium">
                    Configured rate: {selectedRoute.currency}{' '}
                    {Number(selectedRoute.rate).toLocaleString('en-NG')} /{' '}
                    {selectedRoute.unit}
                  </p>
                )}
              </div>
            </div>
            <p className="mt-3 text-sm">
              <span className="font-medium">Arrival / collection point: </span>
              {(destination ?? inherited.destination) || 'Not recorded'}
            </p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              {arrangement === 'REQUESTED'
                ? 'Inherited from the original request. All remaining accepted goods are included below.'
                : 'A customer-requested change or split. Include only the goods travelling in this shipment.'}
            </p>
            <p className="mt-2 text-xs font-medium text-primary">
              Standard consolidation and checking: free
            </p>
          </div>
        )}
        <details
          className="group rounded-xl border border-border p-4"
          open={arrangement !== 'REQUESTED'}
        >
          <WarehouseDisclosure className="cursor-pointer text-sm font-semibold">
            Change method, split goods or use another agent
          </WarehouseDisclosure>
          <div className="mt-4 space-y-4">
            <Field label="Shipping arrangement">
              <select
                className={field}
                value={arrangement}
                onChange={(e) =>
                  setArrangement(e.target.value as ShipmentArrangement)
                }
              >
                <option value="REQUESTED">
                  Sure Imports · as originally requested
                </option>
                <option value="SPLIT">
                  Sure Imports · change method or split goods
                </option>
                <option value="EXTERNAL">
                  Forward to another agent in China
                </option>
              </select>
            </Field>
            {arrangement === 'REQUESTED' && (
              <p className="text-xs leading-5 text-muted-foreground">
                Keep the customer’s selected shipping method for normal Sure
                Imports shipments. Use the other options only for an agreed
                change.
              </p>
            )}
            {arrangement === 'SPLIT' && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Method for these goods">
                    <select
                      className={field}
                      value={changedMethod}
                      onChange={(e) => {
                        setChangedMethod(e.target.value as 'AIR' | 'SEA');
                        setChangedPlan('');
                      }}
                    >
                      <option value="AIR">
                        Air shipping with Sure Imports
                      </option>
                      <option value="SEA">
                        Sea shipping with Sure Imports
                      </option>
                    </select>
                  </Field>
                  <Field label="Shipping service">
                    <select
                      className={field}
                      value={planId}
                      required
                      onChange={(e) => setChangedPlan(e.target.value)}
                    >
                      <option value="">Choose an available service</option>
                      {available.map((p) => (
                        <option key={p.id} value={p.id}>
                          {shippingRouteLabel(p.name)} · {p.currency} {p.rate}/
                          {p.unit}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="Arrival / collection point">
                  <input
                    className={field}
                    value={destination ?? inherited.destination}
                    onChange={(e) => setDestination(e.target.value)}
                    required
                    maxLength={1000}
                  />
                </Field>
              </>
            )}
            {arrangement === 'EXTERNAL' && (
              <>
                <p className="rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                  Use only when the customer asks Sure Imports to hand the goods
                  to another agent in China. Consolidation, checking and this
                  order’s actual forwarding cost apply. Payment is required
                  before handover.
                </p>
                <Field label="Receiving agent / shipping company">
                  <input
                    className={field}
                    name="shipper"
                    required
                    maxLength={240}
                  />
                </Field>
                <Field label="Agent’s handover address in China">
                  <input
                    className={field}
                    value={agentAddress}
                    onChange={(e) => setAgentAddress(e.target.value)}
                    required
                    maxLength={1000}
                  />
                </Field>
              </>
            )}
            {arrangement !== 'REQUESTED' && (
              <Field label="Customer request or agreement">
                <textarea
                  className={field}
                  name="arrangementNote"
                  defaultValue={requestNote || ''}
                  required
                  maxLength={2000}
                  placeholder="Record which goods should change, the requested arrangement and where the customer agreed."
                />
              </Field>
            )}
          </div>
        </details>
        {routePending && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading the requested shipping service…
          </p>
        )}
        {routeMissing && (
          <div
            role="status"
            className="rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
          >
            The original shipping service is unavailable or could not be
            matched. Choose an available service under “Change method, split
            goods or use another agent”.
          </div>
        )}
        <div className="space-y-3">
          <h4 className="text-sm font-semibold">
            {arrangement === 'REQUESTED'
              ? 'Goods in this shipment'
              : 'Choose goods for this shipment'}
          </h4>
          {remaining.map(({ receipt, line, quantity }) => (
            <div
              key={receipt.id + line.id}
              className="flex flex-wrap items-center gap-3 rounded-xl bg-muted/40 p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{line.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {receipt.supplier} · {quantity} available
                </p>
              </div>
              {arrangement === 'REQUESTED' ? (
                <span className="text-sm font-semibold tabular-nums">
                  × {quantity}
                </span>
              ) : (
                <Field label="Quantity in this shipment">
                  <input
                    className={`${field} max-w-36`}
                    name={receipt.id + ':' + line.id}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max={quantity}
                    step="any"
                    defaultValue={quantity}
                  />
                </Field>
              )}
            </div>
          ))}
          {arrangement === 'SPLIT' && (
            <p className="text-xs leading-5 text-muted-foreground">
              Set 0 for goods travelling separately. Once saved, prepare another
              shipment for the remaining air or sea goods.
            </p>
          )}
        </div>
        <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
          <Field
            label={`Final billable ${unit === 'CBM' ? 'volume' : 'weight'} (${unit})`}
          >
            <input
              className={field}
              name="measurement"
              value={measurement}
              onChange={(event) => setMeasurement(event.target.value)}
              inputMode="decimal"
              required
              maxLength={30}
            />
          </Field>
          {method === 'EXTERNAL' && (
            <Field label="Measurement unit">
              <select
                className={field}
                value={externalUnit}
                onChange={(e) =>
                  setExternalUnit(e.target.value as 'KG' | 'CBM')
                }
              >
                <option>KG</option>
                <option>CBM</option>
              </select>
            </Field>
          )}
        </div>
        {method === 'EXTERNAL' && (
          <div className="max-w-2xl rounded-xl bg-muted/40 p-4">
            <Field label="Actual forwarding cost for this order (RMB)">
              <input
                className={field}
                name="forwardingRmb"
                inputMode="decimal"
                maxLength={30}
                placeholder="Not confirmed yet"
              />
            </Field>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              {issueDirectly
                ? 'Enter the actual forwarding cost before issuing the quote. Use 0 only if forwarding is free. Configured consolidation and checking fees are added automatically.'
                : 'Use 0 only if forwarding is free. You can save the preparation first and enter the actual cost before the reviewer issues the quote.'}
            </p>
          </div>
        )}
        {issueDirectly &&
          method !== 'EXTERNAL' &&
          selectedRoute &&
          Number(measurement) > 0 &&
          Number.isFinite(Number(measurement)) && (
            <div className="rounded-xl bg-primary/5 p-4 text-sm">
              <p className="font-semibold">
                Shipping: {measurement} {unit} × {selectedRoute.currency}{' '}
                {Number(selectedRoute.rate).toLocaleString('en-NG')} ={' '}
                {selectedRoute.currency}{' '}
                {(
                  Number(measurement) * Number(selectedRoute.rate)
                ).toLocaleString('en-NG', { maximumFractionDigits: 2 })}
              </p>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                The issued quote includes the extra charges below and shows
                naira, USD and RMB totals using the current system exchange
                rates.
              </p>
            </div>
          )}
        {issueDirectly && (
          <section className="space-y-3 rounded-xl bg-muted/40 p-4">
            <h4 className="text-sm font-semibold">
              Extra charges{' '}
              <span className="font-normal text-muted-foreground">
                (only if needed)
              </span>
            </h4>
            <p className="text-xs leading-5 text-muted-foreground">
              Standard consolidation and checking are free when Sure Imports
              ships the goods. Give a clear reason for every additional cost.
            </p>
            {extras.map((line, index) => (
              <div
                key={index}
                className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px_auto] sm:items-end"
              >
                <Field label="Reason for this charge">
                  <input
                    className={field}
                    value={line.label}
                    required
                    maxLength={240}
                    onChange={(e) =>
                      setExtras((items) =>
                        items.map((item, i) =>
                          i === index
                            ? { ...item, label: e.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                </Field>
                <Field label="Amount (RMB)">
                  <input
                    className={field}
                    value={line.unitRmb}
                    required
                    inputMode="decimal"
                    maxLength={30}
                    onChange={(e) =>
                      setExtras((items) =>
                        items.map((item, i) =>
                          i === index
                            ? { ...item, unitRmb: e.target.value }
                            : item,
                        ),
                      )
                    }
                  />
                </Field>
                <button
                  className={`${secondary} justify-self-start`}
                  type="button"
                  aria-label={`Remove extra charge ${index + 1}`}
                  onClick={() =>
                    setExtras((items) => items.filter((_, i) => i !== index))
                  }
                >
                  <X size={16} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className={secondary}
              disabled={busy || extras.length >= 25}
              onClick={() =>
                setExtras((items) => [
                  ...items,
                  { label: '', quantity: '1', unitRmb: '' },
                ])
              }
            >
              <Plus size={16} />
              Add extra charge
            </button>
            <Field label="Packing or shipment notes (optional)">
              <textarea className={field} name="note" maxLength={2000} />
            </Field>
          </section>
        )}
        {!issueDirectly && (
          <details className="group">
            <WarehouseDisclosure className="cursor-pointer text-sm font-semibold">
              Extra costs or packing notes (optional)
            </WarehouseDisclosure>
            <div className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Additional cost description">
                  <input
                    className={field}
                    name="extraLabel"
                    maxLength={240}
                    placeholder="For example, extra protective packing"
                  />
                </Field>
                <Field label="Actual additional cost (RMB)">
                  <input
                    className={field}
                    name="extraRmb"
                    inputMode="decimal"
                    placeholder="Leave blank if none"
                  />
                </Field>
              </div>
              <Field label="Packing / shipment note">
                <textarea className={field} name="note" maxLength={2000} />
              </Field>
            </div>
          </details>
        )}
        {method !== 'EXTERNAL' &&
          request?.country?.toLowerCase() === 'nigeria' && (
            <p className="text-xs leading-5 text-muted-foreground">
              The goods arrive at Sure Imports’ Lagos office. Collection or
              onward delivery is handled separately. Any balance must be settled
              before release; it does not stop the shipment moving to Lagos.
            </p>
          )}
        <button
          className={primary}
          disabled={busy || routeMissing || routePending}
        >
          {issueDirectly
            ? 'Issue shipping quote for customer approval'
            : 'Save shipment for review'}
        </button>
      </form>
    </section>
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
  save: (
    lines: WarehouseCharge[],
    feeSettingsRevision?: number,
  ) => Promise<void | boolean>;
}) {
  const external = dispatch.method === 'EXTERNAL';
  const [fees, setFees] = useState<FeeSettings | null>(null);
  const [feeError, setFeeError] = useState('');
  const [lines, setLines] = useState<WarehouseCharge[]>([
    ...(!external
      ? [{ label: 'International shipping', quantity: '1', unitRmb: '' }]
      : []),
    ...(dispatch.proposedCharges || []),
  ]);
  useEffect(() => {
    if (!external) return;
    let cancelled = false;
    fetch(apiBase + '/fees', { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok)
          throw Error(
            body.message || 'Unable to load outside-shipper settings.',
          );
        if (!cancelled) setFees(body);
      })
      .catch((error) => {
        if (!cancelled) setFeeError(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, external]);
  let standardLines: WarehouseCharge[] = [],
    blocked = '';
  if (external) {
    if (feeError) blocked = feeError;
    else if (!fees) blocked = 'Loading consolidation and checking fees…';
    else if (fees.consolidationRmb == null || fees.checkingRmb == null)
      blocked =
        'Ask the Super Admin to configure consolidation and checking fees in Settings.';
    else if (dispatch.forwardingRmb == null)
      blocked =
        'The warehouse manager must record the actual forwarding cost for this order before you issue its quote.';
    else standardLines = feeLines(fees, dispatch.forwardingRmb);
  }
  return (
    <details className="group mt-5">
      <WarehouseDisclosure className="cursor-pointer text-sm font-semibold text-primary">
        Review charges and issue a quote
      </WarehouseDisclosure>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!blocked) void save(lines, external ? fees?.revision : undefined);
        }}
      >
        <p className="text-xs leading-5 text-muted-foreground">
          {external
            ? 'The quote combines the configured consolidation and checking fees with this order’s actual forwarding cost. Add only any other agreed charges below.'
            : 'Enter complete charges in RMB. Use the configured shipping rate and account for amounts already paid; do not charge prepaid shipping a second time.'}{' '}
          Naira and USD totals use the current system rates and are fixed when
          issued.
        </p>
        {blocked && (
          <p role="status" className="rounded-xl bg-muted/50 p-4 text-sm">
            {blocked}
          </p>
        )}
        {!!standardLines.length && (
          <div className="space-y-3 rounded-xl bg-muted/40 p-4">
            <p className="text-sm font-semibold">Included charges</p>
            {standardLines.map((line) => (
              <div
                key={line.label}
                className="flex items-start justify-between gap-4 text-sm"
              >
                <span>{line.label}</span>
                <span className="shrink-0 font-medium tabular-nums">
                  RMB{' '}
                  {Number(line.unitRmb).toLocaleString('en-NG', {
                    maximumFractionDigits: 4,
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
        {lines.map((line, index) => (
          <div
            key={index}
            className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end"
          >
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
                      old.map((item, i) =>
                        i === index ? { ...item, [key]: e.target.value } : item,
                      ),
                    )
                  }
                />
              </Field>
            ))}
            <button
              type="button"
              className={secondary}
              onClick={() =>
                setLines((old) => old.filter((_, i) => i !== index))
              }
              aria-label={`Remove charge ${index + 1}`}
            >
              <X size={16} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className={secondary}
          disabled={lines.length >= (external ? 27 : 30)}
          onClick={() =>
            setLines((old) => [
              ...old,
              { label: '', quantity: '1', unitRmb: '' },
            ])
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
        <button className={primary} disabled={busy || !!blocked}>
          Issue quote for customer agreement
        </button>
      </form>
    </details>
  );
}
