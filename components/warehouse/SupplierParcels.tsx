'use client';
import { useState } from 'react';
import { Package, Truck, Pencil, X, Plus } from 'lucide-react';
import ExpectedProductsFields, {
  type ExpectedProductInput,
} from './ExpectedProductsFields';
import type { WarehouseDocument } from '@/lib/warehouse/policy';
import type { ExpectedProduct, SupplierParcel } from '@/lib/warehouse/parcels';
const field =
  'w-full min-w-0 rounded-xl border border-input bg-background px-3.5 py-3 text-base';
const primary =
  'si-button si-button-primary inline-flex items-center justify-center gap-2 px-4 py-2.5';
function ParcelProduct({
  product,
  parcel,
  parcels,
  disabled,
}: {
  product: ExpectedProduct;
  parcel?: SupplierParcel;
  parcels: SupplierParcel[];
  disabled: boolean;
}) {
  const [included, setIncluded] = useState(
    !!parcel?.items.some((i) => i.productId === product.id),
  );
  const sent = parcels
    .filter((p) => p.id !== parcel?.id)
    .flatMap((p) => p.items)
    .filter((i) => i.productId === product.id)
    .reduce((n, i) => n + Number(i.quantity), 0);
  return (
    <div className="grid items-center gap-3 rounded-xl bg-background p-4 sm:grid-cols-[1fr_140px]">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          name={'item:' + product.id}
          checked={included}
          disabled={disabled}
          onChange={(e) => setIncluded(e.target.checked)}
          className="mt-1 h-4 w-4 accent-primary"
        />
        <span>
          <strong className="block">{product.name}</strong>
          <span className="mt-1 block text-xs text-muted-foreground">
            Expected {product.quantity} · Already dispatched {sent}
            {product.info ? ' · ' + product.info : ''}
          </span>
        </span>
      </label>
      <label className="grid gap-2 text-xs">
        Quantity sent
        <input
          name={'quantity:' + product.id}
          className={field}
          inputMode="decimal"
          disabled={!included || disabled}
          required={included}
          maxLength={30}
          defaultValue={
            parcel?.items.find((i) => i.productId === product.id)?.quantity ||
            ''
          }
        />
      </label>
    </div>
  );
}
export default function SupplierParcels({
  doc,
  canRecord,
  busy,
  act,
}: {
  doc: WarehouseDocument;
  canRecord: boolean;
  busy: boolean;
  act: (action: string, payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const [products, setProducts] = useState<ExpectedProductInput[]>(() =>
    doc.expectedProducts?.length
      ? doc.expectedProducts
      : [{ name: '', quantity: '', info: '' }],
  );
  const [editingProducts, setEditingProducts] = useState(
    !doc.expectedProducts?.length,
  );
  const [drafts, setDrafts] = useState<
    Array<{ key: string; parcel?: SupplierParcel }>
  >([]);
  const [feedback, setFeedback] = useState('');
  function addParcel(parcel?: SupplierParcel) {
    setFeedback('');
    setDrafts((old) =>
      parcel && old.some((d) => d.parcel?.id === parcel.id)
        ? old
        : [...old, { key: crypto.randomUUID(), parcel }],
    );
  }
  function closeDraft(key: string) {
    setDrafts((old) => old.filter((d) => d.key !== key));
  }
  const expected = doc.expectedProducts || [],
    parcels = doc.supplierParcels || [];
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <Truck size={21} />
            Supplier dispatches
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            {canRecord
              ? 'Record each parcel your supplier sends to our China warehouse. Use a separate record for each tracking number—even when parcels come from the same supplier or contain the same product.'
              : 'Expected products and supplier parcels, as declared by the customer. Warehouse receipts are recorded separately under Received in China.'}
          </p>
        </div>
        {canRecord && expected.length > 0 && (
          <button
            type="button"
            className={primary}
            disabled={busy || drafts.length >= 10}
            onClick={() => addParcel()}
          >
            <Plus size={16} />
            {parcels.length || drafts.length
              ? 'Add another parcel'
              : 'Supplier has shipped'}
          </button>
        )}
      </div>
      {expected.length > 0 && (
        <div className="space-y-2">
          {expected.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap justify-between gap-2 rounded-xl bg-muted/40 px-4 py-3 text-sm"
            >
              <div>
                <p className="font-medium">{p.name}</p>
                {p.info && (
                  <p className="mt-1 text-xs text-muted-foreground">{p.info}</p>
                )}
              </div>
              <span>Expected: {p.quantity}</span>
            </div>
          ))}
          {canRecord && !editingProducts && (
            <button
              type="button"
              className="si-button si-button-ghost inline-flex items-center gap-2 px-3 py-2 text-sm"
              disabled={busy}
              onClick={() => {
                setProducts(expected);
                setEditingProducts(true);
              }}
            >
              Update expected products
            </button>
          )}
        </div>
      )}
      {canRecord && editingProducts && (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act('save_expected_products', { products }))
              setEditingProducts(false);
          }}
        >
          <ExpectedProductsFields
            value={products}
            onChange={setProducts}
            disabled={busy}
          />
          {parcels.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Dispatched products are locked. You can add products for
              additional goods.
            </p>
          )}
          <button className={primary} disabled={busy}>
            Save expected products
          </button>
        </form>
      )}
      {!expected.length && !canRecord && (
        <p className="rounded-xl bg-muted/40 p-4 text-sm">
          Waiting for the customer to list their products and record the
          supplier dispatch.
        </p>
      )}
      {parcels.map((p, parcelIndex) => {
        const receipts = doc.receipts.filter((r) => r.sourceId === p.id);
        const received = p.warehouseReceived || receipts.length > 0;
        return (
          <article key={p.id} className="rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  Parcel {parcelIndex + 1}
                </p>
                <h3 className="flex items-center gap-2 font-semibold">
                  <Package size={17} />
                  {p.supplier}
                </h3>
                <p className="mt-1 break-all text-sm">
                  {p.courier} · <span className="font-mono">{p.tracking}</span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {received
                    ? 'Warehouse arrival recorded'
                    : 'On its way to our China warehouse'}
                </p>
              </div>
              {canRecord && !received && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="si-button si-button-ghost inline-flex items-center gap-2 px-3 py-2 text-sm"
                    disabled={busy}
                    onClick={() => addParcel(p)}
                  >
                    <Pencil size={14} />
                    Edit
                  </button>
                  <button
                    type="button"
                    className="si-button si-button-ghost inline-flex items-center gap-2 px-3 py-2 text-sm"
                    disabled={busy}
                    onClick={() => {
                      void act('cancel_supplier_dispatch', {
                        parcelId: p.id,
                      });
                    }}
                  >
                    <X size={14} />
                    Cancel
                  </button>
                </div>
              )}
            </div>
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              {p.items.map((i) => (
                <li key={i.productId}>
                  {expected.find((x) => x.id === i.productId)?.name} ×{' '}
                  {i.quantity}
                </li>
              ))}
            </ul>
          </article>
        );
      })}
      {feedback && (
        <p
          role="status"
          className="rounded-xl bg-primary/10 p-3 text-sm text-primary"
        >
          {feedback}
        </p>
      )}
      {canRecord &&
        drafts.map((draft, index) => {
          const editing = draft.parcel;
          return (
            <form
              key={draft.key}
              aria-label={`Supplier parcel form ${index + 1}`}
              className="space-y-4 rounded-xl bg-muted/30 p-4 sm:p-5"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const items = expected
                  .filter((p) => f.get('item:' + p.id) === 'on')
                  .map((p) => ({
                    productId: p.id,
                    quantity: String(f.get('quantity:' + p.id) || ''),
                  }));
                if (
                  await act('supplier_dispatch', {
                    parcelId: editing?.id,
                    parcel: {
                      supplier: f.get('supplier'),
                      courier: f.get('courier'),
                      tracking: f.get('tracking'),
                      items,
                    },
                  })
                ) {
                  closeDraft(draft.key);
                  setFeedback(
                    'Parcel saved. Add another parcel for any goods sent under a different tracking number.',
                  );
                }
              }}
            >
              <h3 className="font-semibold">
                {editing
                  ? 'Correct supplier parcel'
                  : `New supplier parcel ${index + 1}`}
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  ['supplier', 'Supplier'],
                  ['courier', 'Courier'],
                  ['tracking', 'Supplier tracking number'],
                ].map(([key, label]) => (
                  <label key={key} className="grid gap-2 text-sm">
                    {label}
                    <input
                      name={key}
                      className={field}
                      required
                      disabled={busy}
                      maxLength={key === 'courier' ? 100 : 160}
                      defaultValue={
                        editing?.[key as 'supplier' | 'courier' | 'tracking'] ||
                        ''
                      }
                    />
                  </label>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                Select only the products in this parcel and enter the quantity
                sent. Leave other products unselected. Add another parcel for a
                separate tracking number; you can split one product across
                several parcels.
              </p>
              {expected.map((p) => (
                <ParcelProduct
                  key={(editing?.id || 'new') + p.id}
                  product={p}
                  parcel={editing}
                  parcels={parcels}
                  disabled={busy}
                />
              ))}
              <div className="flex flex-wrap gap-3">
                <button className={primary} disabled={busy}>
                  Save this parcel
                </button>
                <button
                  type="button"
                  className="si-button si-button-outline px-4 py-2.5"
                  disabled={busy}
                  onClick={() => closeDraft(draft.key)}
                >
                  {editing ? 'Cancel editing' : 'Remove this form'}
                </button>
              </div>
            </form>
          );
        })}
      {canRecord &&
        expected.length > 0 &&
        (parcels.length > 0 || drafts.length > 0) && (
          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <button
              type="button"
              className="si-button si-button-outline inline-flex items-center gap-2 px-4 py-2.5"
              disabled={busy || drafts.length >= 10}
              onClick={() => addParcel()}
            >
              <Plus size={16} />
              Add another parcel
            </button>
            <p className="text-xs leading-5 text-muted-foreground">
              Each parcel has its own tracking number and selected products.
              Save each record separately.
            </p>
          </div>
        )}
    </section>
  );
}
