'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ImageIcon, Plus, X, PackageCheck } from 'lucide-react';
import {
  parcelArrivalBalances,
  parcelArrivalExcess,
  expectedReceiptProgress,
  type SupplierParcel,
} from '@/lib/warehouse/parcels';
import WarehouseCamera from './WarehouseCamera';
import WarehouseDisclosure from './WarehouseDisclosure';
import type {
  WarehouseReceipt,
  WarehouseDocument,
} from '@/lib/warehouse/policy';
import type {
  ArrivalSaveOptions,
  ArrivalSaveResult,
} from '@/lib/warehouse/arrival';
const primary =
  'si-button si-button-default si-button-primary inline-flex items-center justify-center gap-2 px-4 py-2.5';
const secondary =
  'si-button si-button-default si-button-outline inline-flex items-center justify-center gap-2 px-4 py-2.5';
const field =
  'h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3.5 py-3 text-base';
type Product = {
  key: string;
  id: string | null;
  productId?: string;
  name: string;
  received: string;
  accepted: string;
  note: string;
};
type Photo = { key: string; file: File };
type Props = {
  busy: boolean;
  save: (
    receipt: unknown,
    files: File[],
    options: ArrivalSaveOptions,
  ) => Promise<ArrivalSaveResult>;
  initial?: WarehouseReceipt;
  document: WarehouseDocument;
};
function blankProduct(): Product {
  return {
    key: crypto.randomUUID(),
    id: null,
    name: '',
    received: '',
    accepted: '',
    note: '',
  };
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-2 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}
function PhotoPreview({
  photo,
  disabled,
  remove,
}: {
  photo: Photo;
  disabled: boolean;
  remove: () => void;
}) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(photo.file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo.file]);
  return (
    <li className="overflow-hidden rounded-xl border border-border bg-background">
      {url && (
        <img
          src={url}
          alt="Inspection photo for this received product"
          className="aspect-square w-full object-cover"
        />
      )}
      <div className="flex items-center gap-2 p-2">
        <span
          className="min-w-0 flex-1 truncate text-xs"
          title={photo.file.name}
        >
          {photo.file.name}
        </span>
        <button
          type="button"
          className="si-button si-button-icon si-button-ghost shrink-0 p-2"
          disabled={disabled}
          aria-label={`Remove selected photo ${photo.file.name}`}
          onClick={remove}
        >
          <X size={16} />
        </button>
      </div>
    </li>
  );
}
function ParcelPicker({
  parcels,
  value,
  onChange,
  disabled,
}: {
  parcels: SupplierParcel[];
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <section className="space-y-4 rounded-xl bg-muted/30 p-4">
      <div>
        <h4 className="font-semibold">Choose the expected parcel</h4>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Select the parcel recorded by the customer. Its supplier, courier and
          tracking number identify it. Record each received product with its own
          quantities, inspection photos and customer review.
        </p>
      </div>
      <Field label="Expected supplier parcel">
        <select
          className={field}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Choose a recorded parcel</option>
          {parcels.map((p) => (
            <option key={p.id} value={p.id}>
              {p.supplier} · {p.courier} · {p.tracking}
            </option>
          ))}
        </select>
      </Field>
      {!parcels.length && (
        <p className="text-sm text-muted-foreground">
          The customer needs to record “Supplier has shipped” in their dashboard
          first.
        </p>
      )}
    </section>
  );
}
/** Every new card saves one product as a separate receipt, including partial arrivals. */
function ProductInspectionForm({
  busy,
  save,
  initial,
  document: doc,
  parcelId,
  onSaved,
  onRemove,
  index = 1,
  allowExtra = false,
}: Props & {
  parcelId?: string;
  onSaved?: (name: string) => void;
  onRemove?: () => void;
  index?: number;
  allowExtra?: boolean;
}) {
  const parcel = doc.supplierParcels?.find(
    (p) => p.id === (initial?.sourceId || parcelId),
  );
  const expected = doc.expectedProducts || [];
  const balances = parcel
    ? parcelArrivalBalances(doc, parcel, initial?.id)
    : [];
  const [lines, setLines] = useState<Product[]>(() =>
    initial
      ? initial.lines.map((l) => ({ ...l, key: l.id }))
      : [blankProduct()],
  );
  const [photos, setPhotos] = useState<Photo[]>([]),
    [resumeId, setResumeId] = useState<string>(),
    [uploaded, setUploaded] = useState(0),
    [message, setMessage] = useState(''),
    [failed, setFailed] = useState(false);
  const [extraEntry, setExtraEntry] = useState(allowExtra),
    [extraConfirmed, setExtraConfirmed] = useState(false),
    [extraReason, setExtraReason] = useState(
      initial?.lines[0]?.overage?.reason || '',
    );
  let excess = '0';
  try {
    if (parcel && lines.length === 1 && lines[0].productId)
      excess = parcelArrivalExcess(
        doc,
        parcel,
        lines[0].productId,
        lines[0].received,
        initial?.id,
      );
  } catch {
    /* Normal input validation handles incomplete quantity fields. */
  }
  const needsExtraConfirmation = excess !== '0' && !resumeId;
  const createKey = useRef(crypto.randomUUID()),
    submitting = useRef(false);
  const locked = busy || !!resumeId;
  const legacy = !!initial && initial.lines.length > 1;
  const savedPhotoCount = initial?.photoIds.length ?? uploaded;
  const productName = lines.length === 1 ? lines[0].name : '';
  const selectedBalance = balances.find(
    (item) => item.productId === lines[0]?.productId,
  );
  const alreadyReceived =
    !initial && !resumeId && !!selectedBalance?.complete && !extraEntry;
  function update(key: string, patch: Partial<Product>) {
    setLines((old) => old.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function attach(files: File[]) {
    if (!files.length) return false;
    const error = files.some(
      (f) => !['image/jpeg', 'image/png', 'image/webp'].includes(f.type),
    )
      ? 'Choose JPG, PNG or WebP images only. Videos are not supported.'
      : files.some((f) => f.size > 3 * 1024 * 1024)
        ? 'Choose inspection photos up to 3 MB each.'
        : savedPhotoCount + photos.length + files.length > 12
          ? 'Use up to 12 inspection photos for this product arrival.'
          : '';
    if (error) {
      setFailed(true);
      setMessage(error);
      return false;
    }
    setPhotos((old) => [
      ...old,
      ...files.map((file) => ({ key: crypto.randomUUID(), file })),
    ]);
    setMessage('');
    setFailed(false);
    return true;
  }
  return (
    <form
      className="space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-5"
      aria-label={
        initial
          ? 'Edit received product inspection'
          : `Received product ${index}`
      }
      onSubmit={async (e) => {
        e.preventDefault();
        if (submitting.current || busy || alreadyReceived) return;
        if (
          needsExtraConfirmation &&
          (!extraConfirmed || !extraReason.trim())
        ) {
          setFailed(true);
          setMessage(
            'Confirm the extra quantity and explain why these additional units arrived.',
          );
          return;
        }
        submitting.current = true;
        setMessage('');
        setFailed(false);
        const fields = new FormData(e.currentTarget);
        try {
          const result = await save(
            {
              supplier: parcel?.supplier || fields.get('supplier'),
              tracking: parcel?.tracking || fields.get('tracking'),
              sourceId: parcel?.id || initial?.sourceId,
              lines: lines.map(({ key, ...line }) => line),
            },
            photos.map((p) => p.file),
            {
              receiptId: resumeId || initial?.id,
              resume: !!resumeId,
              createKey: createKey.current,
              overageConfirmation: needsExtraConfirmation
                ? { confirmed: extraConfirmed, reason: extraReason }
                : undefined,
            },
          ).catch(
            (error): ArrivalSaveResult => ({
              uploaded: 0,
              error:
                error instanceof Error
                  ? error.message
                  : 'This product could not be saved. Please retry.',
            }),
          );
          if (result.cancelled) return;
          if (result.uploaded) {
            setPhotos((old) => old.slice(result.uploaded));
            setUploaded((old) => old + result.uploaded);
          }
          if (result.error) {
            setResumeId(result.receiptId);
            setFailed(true);
            setMessage(
              result.receiptId
                ? `This product’s checks are saved. ${result.error} Retry its remaining photos; another arrival will not be created.`
                : result.error,
            );
            return;
          }
          setPhotos([]);
          setResumeId(undefined);
          setUploaded(0);
          if (initial && result.receipt)
            setLines(result.receipt.lines.map((l) => ({ ...l, key: l.id })));
          setMessage(
            'This product’s inspection and photos are saved. Send its record for customer review when ready.',
          );
          onSaved?.(productName || 'Product');
        } finally {
          submitting.current = false;
        }
      }}
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-primary">
            {initial ? 'Saved inspection' : `Received product ${index}`}
          </p>
          <h4 className="mt-1 font-semibold">
            {legacy
              ? 'Earlier arrival record'
              : productName || 'Choose the product received'}
          </h4>
          {parcel && (
            <p className="mt-1 break-words text-xs text-muted-foreground">
              {parcel.supplier} · {parcel.courier} · {parcel.tracking}
            </p>
          )}
        </div>
        {onRemove && (
          <button
            type="button"
            className="si-button si-button-sm si-button-ghost inline-flex shrink-0 items-center gap-1.5 px-2 py-2 text-sm"
            disabled={locked}
            onClick={onRemove}
            aria-label={`Remove unsaved product ${index}`}
          >
            <X size={15} />
            Remove
          </button>
        )}
      </header>
      {legacy && (
        <p className="rounded-xl bg-muted p-3 text-sm leading-6 text-muted-foreground">
          This earlier record contains several products. Its existing photos and
          review remain attached to this record. Record further arrivals
          separately for each product.
        </p>
      )}
      <fieldset disabled={locked} className="space-y-5">
        {!parcel && initial && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Supplier or parcel label">
              <input
                name="supplier"
                className={field}
                required
                maxLength={240}
                defaultValue={initial.supplier}
              />
            </Field>
            <Field label="Supplier tracking / arrival reference">
              <input
                name="tracking"
                className={field}
                required
                maxLength={240}
                defaultValue={initial.tracking}
              />
            </Field>
          </div>
        )}
        {lines.map((line) => (
          <div key={line.key} className="grid gap-4 sm:grid-cols-2">
            <Field label="Product">
              {parcel ? (
                <>
                  <select
                    className={field}
                    required
                    value={line.productId || ''}
                    disabled={!!initial || photos.length > 0}
                    onChange={(e) => {
                      const p = expected.find((p) => p.id === e.target.value);
                      update(line.key, {
                        productId: p?.id,
                        name: p?.name || '',
                        received: '',
                        accepted: '',
                        note: '',
                      });
                    }}
                  >
                    <option value="">Choose a product in this parcel</option>
                    {balances
                      .filter(
                        (item) =>
                          !item.complete ||
                          extraEntry ||
                          (!!initial &&
                            lines.some((l) => l.productId === item.productId)),
                      )
                      .map((item) => {
                        const product = expected.find(
                          (p) => p.id === item.productId,
                        );
                        return (
                          <option key={item.productId} value={item.productId}>
                            {product?.name} · {item.remaining} remaining
                          </option>
                        );
                      })}
                    {alreadyReceived && (
                      <option value={line.productId} disabled>
                        {line.name} · fully received
                      </option>
                    )}
                  </select>
                  {line.productId && (
                    <span className="text-xs leading-5 text-muted-foreground">
                      Sent in this parcel:{' '}
                      {
                        parcel.items.find((i) => i.productId === line.productId)
                          ?.quantity
                      }{' '}
                      · Previously received:{' '}
                      {doc.receipts
                        .filter(
                          (r) =>
                            r.sourceId === parcel.id && r.id !== initial?.id,
                        )
                        .flatMap((r) => r.lines)
                        .filter((l) => l.productId === line.productId)
                        .reduce((n, l) => n + Number(l.received), 0)}
                      {expected.find((p) => p.id === line.productId)?.info && (
                        <span className="mt-1 block">
                          {expected.find((p) => p.id === line.productId)?.info}
                        </span>
                      )}
                    </span>
                  )}
                </>
              ) : (
                <input
                  className={field}
                  required
                  maxLength={240}
                  value={line.name}
                  onChange={(e) => update(line.key, { name: e.target.value })}
                />
              )}
            </Field>
            <Field label="Quantity received">
              <input
                className={field}
                required
                inputMode="decimal"
                maxLength={30}
                value={line.received}
                onChange={(e) => {
                  update(line.key, { received: e.target.value });
                  setExtraConfirmed(false);
                }}
              />
            </Field>
            <Field label="Quantity that passed inspection">
              <input
                className={field}
                required
                inputMode="decimal"
                maxLength={30}
                value={line.accepted}
                onChange={(e) => update(line.key, { accepted: e.target.value })}
              />
            </Field>
            <Field label="Inspection notes (optional)">
              <textarea
                className={field + ' h-auto'}
                rows={2}
                maxLength={2000}
                value={line.note}
                placeholder="Record damage, wrong items or other findings"
                onChange={(e) => update(line.key, { note: e.target.value })}
              />
            </Field>
          </div>
        ))}
      </fieldset>
      {needsExtraConfirmation && (
        <section
          className="space-y-3 rounded-xl bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"
          aria-label="Confirm supplier overdelivery"
        >
          <h5 className="font-semibold">
            {excess} extra {excess === '1' ? 'unit' : 'units'} received
          </h5>
          <p className="text-sm leading-6">
            This exceeds the remaining quantity declared for this supplier
            parcel. Check the physical count and supplier details before
            continuing. The extra quantity, your reason and your confirmation
            will be recorded for customer review and the audit trail.
          </p>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              required
              checked={extraConfirmed}
              disabled={locked}
              onChange={(e) => setExtraConfirmed(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-primary"
            />
            <span>
              I confirm that these extra units were physically received.
            </span>
          </label>
          <Field label="Why did extra units arrive?">
            <textarea
              className={field + ' h-auto'}
              rows={2}
              required
              maxLength={1000}
              disabled={locked}
              value={extraReason}
              onChange={(e) => setExtraReason(e.target.value)}
              placeholder="Explain the supplier’s overdelivery and how it was checked."
            />
          </Field>
        </section>
      )}
      <section
        className="space-y-3 border-t border-border pt-4"
        aria-label={
          legacy
            ? 'Earlier arrival inspection photos'
            : 'Inspection photos for this product'
        }
      >
        <div>
          <h5 className="text-sm font-semibold">
            {legacy
              ? 'Photos for this earlier arrival'
              : 'This product’s inspection photos'}
          </h5>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Photograph this product and the quantity received now. These images
            stay with this inspection record and are shown to the customer when
            you send it for review.
          </p>
        </div>
        {savedPhotoCount > 0 && (
          <p className="text-xs text-muted-foreground">
            {savedPhotoCount} photo{savedPhotoCount === 1 ? '' : 's'} already
            saved.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <WarehouseCamera
            disabled={
              busy ||
              (!initial && !lines[0].productId) ||
              savedPhotoCount + photos.length >= 12
            }
            deferUpload
            onCapture={async (file) => attach([file])}
          />
          <label className={`${secondary} cursor-pointer`}>
            <ImageIcon size={16} />
            Upload photos
            <input
              type="file"
              className="sr-only"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={
                busy ||
                (!initial && !lines[0].productId) ||
                savedPhotoCount + photos.length >= 12
              }
              onChange={(e) => {
                attach(Array.from(e.target.files || []));
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {photos.map((photo) => (
              <PhotoPreview
                key={photo.key}
                photo={photo}
                disabled={busy}
                remove={() =>
                  setPhotos((old) => old.filter((p) => p.key !== photo.key))
                }
              />
            ))}
          </ul>
        )}
        {!initial && photos.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Remove the selected photos before choosing a different product.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          JPG, PNG or WebP · up to 12 photos, 3 MB each · no videos.
        </p>
      </section>
      {message && (
        <p
          role={failed ? 'alert' : 'status'}
          className={`rounded-xl p-3 text-sm leading-6 ${failed ? 'bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-200' : 'bg-primary/10 text-primary'}`}
        >
          {message}
        </p>
      )}
      {alreadyReceived && (
        <p role="status" className="rounded-xl bg-muted p-3 text-sm leading-6">
          The full quantity of this product in this parcel has already been
          recorded. Review its saved arrivals above. This draft has been kept so
          you can check its notes and photos before removing it.
          <button
            type="button"
            className="mt-2 block font-semibold text-primary underline underline-offset-4"
            onClick={() => setExtraEntry(true)}
          >
            Record genuine extra units instead
          </button>
        </p>
      )}
      <button
        className={primary}
        disabled={busy || alreadyReceived || (!initial && !parcel)}
      >
        {busy
          ? 'Saving…'
          : resumeId
            ? 'Retry this product’s remaining photos'
            : initial
              ? 'Save inspection changes'
              : 'Save this product and photos'}
      </button>
    </form>
  );
}
export default function WarehouseArrivalForm(props: Props) {
  const parcels = props.document.supplierParcels || [];
  const outstandingParcels = parcels.filter((parcel) =>
    parcelArrivalBalances(props.document, parcel).some(
      (item) => !item.complete,
    ),
  );
  const unreceived = expectedReceiptProgress(props.document).filter(
    (product) => product.remaining !== '0',
  );
  const [parcelId, setParcelId] = useState(''),
    [drafts, setDrafts] = useState<
      Array<{ key: string; parcelId: string; allowExtra: boolean }>
    >([]),
    [message, setMessage] = useState('');
  const [extraMode, setExtraMode] = useState(false);
  const availableParcels = extraMode ? parcels : outstandingParcels;
  if (props.initial)
    return (
      <details className="group mt-4">
        <WarehouseDisclosure className={secondary}>
          Edit this product’s checks
        </WarehouseDisclosure>
        <div className="mt-4">
          <ProductInspectionForm {...props} />
        </div>
      </details>
    );
  function addProduct(id = parcelId) {
    if (!id || !availableParcels.some((parcel) => parcel.id === id)) return;
    setMessage('');
    setDrafts((old) => [
      ...old,
      { key: crypto.randomUUID(), parcelId: id, allowExtra: extraMode },
    ]);
  }
  return (
    <details className="group rounded-2xl border border-border bg-card p-5 sm:p-6">
      <WarehouseDisclosure>Record product arrivals</WarehouseDisclosure>
      <div className="mt-5 space-y-5">
        {parcels.length > 0 && availableParcels.length === 0 ? (
          <p
            role="status"
            className="rounded-xl bg-primary/10 p-4 text-sm leading-6 text-primary"
          >
            {unreceived.length
              ? `All recorded supplier parcels have arrived, but the full request still needs ${unreceived.map((product) => `${product.remaining} ${product.name}`).join(' and ')}. Check the customer's remaining supplier dispatches.`
              : 'All expected quantities have been received. Continue with the inspection photos and customer reviews above.'}
          </p>
        ) : (
          <ParcelPicker
            parcels={availableParcels}
            value={
              availableParcels.some((parcel) => parcel.id === parcelId)
                ? parcelId
                : ''
            }
            disabled={props.busy}
            onChange={(id) => {
              setParcelId(id);
              if (id && !drafts.length) addProduct(id);
            }}
          />
        )}
        <button
          type="button"
          className="si-button si-button-sm si-button-ghost inline-flex px-2 py-2 text-sm"
          disabled={props.busy}
          onClick={() => {
            setExtraMode((v) => !v);
            setParcelId('');
          }}
        >
          {extraMode
            ? 'Back to outstanding quantities'
            : 'Record a supplier overdelivery'}
        </button>
        {extraMode && (
          <p
            role="status"
            className="rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"
          >
            Overdelivery entry: fully received products are available here
            deliberately. Any extra units require a checked confirmation and a
            reason before saving.
          </p>
        )}
        {message && (
          <p
            role="status"
            className="flex items-start gap-2 rounded-xl bg-primary/10 p-3 text-sm leading-6 text-primary"
          >
            <PackageCheck className="mt-0.5 shrink-0" size={18} />
            {message}
          </p>
        )}
        {drafts.map((draft, index) => (
          <ProductInspectionForm
            key={draft.key}
            {...props}
            parcelId={draft.parcelId}
            allowExtra={draft.allowExtra}
            index={index + 1}
            onRemove={() =>
              setDrafts((old) => old.filter((d) => d.key !== draft.key))
            }
            onSaved={(name) => {
              setDrafts((old) => old.filter((d) => d.key !== draft.key));
              setMessage(
                `${name}: inspection and photos saved as a separate arrival. Its record is shown above under Received in China.`,
              );
            }}
          />
        ))}
        <button
          type="button"
          className={secondary}
          disabled={
            props.busy ||
            !availableParcels.some((parcel) => parcel.id === parcelId) ||
            drafts.length >= 20
          }
          onClick={() => addProduct()}
        >
          <Plus size={16} />
          {drafts.length
            ? 'Add another received product'
            : 'Add received product'}
        </button>
        <p className="text-xs leading-5 text-muted-foreground">
          Save each product independently. Only record the quantity physically
          received; later quantities get another arrival record. Saving one
          product keeps the other unsaved products and photos in place.
        </p>
      </div>
    </details>
  );
}
