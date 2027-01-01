'use client';
import { Plus, X, Package } from 'lucide-react';
export type ExpectedProductInput = {
  id?: string;
  name: string;
  quantity: string;
  info: string;
};
const input =
  'w-full min-w-0 rounded-xl border border-input bg-background px-3.5 py-3 text-base';
export default function ExpectedProductsFields({
  value,
  onChange,
  disabled = false,
}: {
  value: ExpectedProductInput[];
  onChange: (v: ExpectedProductInput[]) => void;
  disabled?: boolean;
}) {
  function update(index: number, key: keyof ExpectedProductInput, v: string) {
    onChange(value.map((p, i) => (i === index ? { ...p, [key]: v } : p)));
  }
  return (
    <section className="space-y-4" aria-label="Expected products">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <Package size={18} />
          Products you are sending
        </h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          List each product and its total quantity. Add sizes, colours or other
          details so our warehouse can check the right goods. Tracking is added
          later, when your supplier ships.
        </p>
      </div>
      {value.map((p, i) => (
        <div key={p.id || i} className="space-y-3 rounded-xl bg-muted/40 p-4">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-sm font-semibold">Product {i + 1}</h4>
            <button
              type="button"
              className="si-button si-button-sm si-button-ghost px-3 py-2"
              disabled={disabled || value.length === 1}
              aria-label={`Remove expected product ${i + 1}`}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <X size={15} />
              <span>Remove</span>
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <label className="grid gap-2 text-sm">
              Product name
              <input
                className={input}
                value={p.name}
                maxLength={240}
                required
                disabled={disabled}
                onChange={(e) => update(i, 'name', e.target.value)}
              />
            </label>
            <label className="grid gap-2 text-sm">
              Total quantity
              <input
                className={input}
                value={p.quantity}
                inputMode="decimal"
                required
                disabled={disabled}
                onChange={(e) => update(i, 'quantity', e.target.value)}
              />
            </label>
          </div>
          <label className="grid gap-2 text-sm">
            Sizes, colours and specifications
            <input
              className={input}
              value={p.info}
              maxLength={2000}
              disabled={disabled}
              onChange={(e) => update(i, 'info', e.target.value)}
            />
          </label>
        </div>
      ))}
      <button
        type="button"
        className="si-button si-button-outline inline-flex items-center gap-2 px-4 py-2.5"
        disabled={disabled || value.length >= 100}
        onClick={() =>
          onChange([...value, { name: '', quantity: '', info: '' }])
        }
      >
        <Plus size={16} />
        Add product
      </button>
    </section>
  );
}
