"use client";
import { useEffect, useRef, useState } from "react";
import { Package, Plus, RefreshCw, X } from "lucide-react";
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import { adminButtons } from "@/lib/ui/admin-buttons";
export type InvoiceShopProduct = {
  pidProduct: string;
  productName: string | null;
  productImage: string | null;
  productPrice: number;
  productCondition: string | null;
  minimumQuantity: number;
  productCategory: string | null;
};
export default function InvoiceProductPicker({
  onAdd,
  onClose,
}: {
  onAdd: (product: InvoiceShopProduct) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(""),
    [products, setProducts] = useState<InvoiceShopProduct[]>([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setProducts([]);
    setError("");
    if (query.trim().length < 2) {
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    const timer = setTimeout(() => {
      void fetch(
        "/api/invoicing/shop-products?" + new URLSearchParams({ q: query }),
        { signal: controller.signal },
      )
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok)
            throw Error(data.message || "Products could not be loaded.");
          return data.products;
        })
        .then((p) => {
          if (!controller.signal.aborted) setProducts(p);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  return (
    <section
      aria-label="Find a shop product"
      className="rounded-xl border border-border bg-muted/20 p-4 sm:p-5"
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h4 className="text-base font-semibold">Add from the shop</h4>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Search a model, storage size or product name. Choose the exact
            listing you are selling.
          </p>
        </div>
        <button
          type="button"
          className={adminButtons.icon}
          onClick={onClose}
          aria-label="Close product search"
        >
          <X size={18} />
        </button>
      </div>
      <AdminSearchInput
        ref={input}
        aria-label="Search shop products for this invoice"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="e.g. iPhone 13 256GB"
        compact
        showAction={false}
        maxLength={120}
      />
      <div
        role="status"
        aria-live="polite"
        className="mt-3 text-sm text-muted-foreground"
      >
        {loading ? (
          <span className="inline-flex items-center gap-2">
            <RefreshCw className="animate-spin" size={14} />
            Finding products…
          </span>
        ) : (
          error ||
          (query.trim().length < 2
            ? "Enter at least two characters."
            : !products.length
              ? "No available products match. Try a model or storage size."
              : `${products.length} matching ${products.length === 1 ? "listing" : "listings"} · prices in NGN`)
        )}
      </div>
      {products.length > 0 && (
        <ul className="mt-4 divide-y divide-border">
          {products.map((p) => (
            <li
              key={p.pidProduct}
              className="flex flex-wrap items-center gap-3 py-4 first:pt-0 last:pb-0"
            >
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-background">
                {p.productImage && /^(https:\/\/|\/)/.test(p.productImage) ? (
                  <img
                    src={p.productImage}
                    alt=""
                    width={64}
                    height={64}
                    className="h-14 w-14 object-contain"
                    loading="lazy"
                  />
                ) : (
                  <Package size={24} className="text-muted-foreground" />
                )}
              </div>
              <div className="min-w-[150px] flex-1">
                <p className="text-sm font-semibold leading-6">
                  {p.productName}
                </p>
                <p className="text-xs leading-5 text-muted-foreground">
                  {p.productCondition || p.productCategory}
                  {p.minimumQuantity > 1
                    ? ` · Minimum ${p.minimumQuantity}`
                    : ""}
                </p>
                <p className="mt-1 text-sm font-semibold">
                  {new Intl.NumberFormat("en-NG", {
                    style: "currency",
                    currency: "NGN",
                  }).format(p.productPrice)}
                </p>
              </div>
              <button
                type="button"
                className={adminButtons.outline}
                onClick={() => onAdd(p)}
                aria-label={`Add ${p.productName} to invoice`}
              >
                <Plus size={16} className="mr-2" />
                Add product
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
