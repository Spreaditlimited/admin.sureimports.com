"use client";

import CatalogueSearch from "@/components/catalogue/CatalogueSearch";

export default function ServiceOrderSearch({
  value,
  onChange,
  resultCount,
  totalCount,
  placeholder = "Search orders by ID, customer, phone or details…",
}: {
  value: string;
  onChange: (value: string) => void;
  resultCount: number;
  totalCount?: number;
  placeholder?: string;
}) {
  const hasQuery = value.trim().length > 0;

  return (
    <div className="rounded-xl border border-border bg-card p-3 shadow-sm sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <CatalogueSearch
          label="Search orders in this stage"
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          onSubmit={(event) => event.preventDefault()}
        />
        <p
          className="shrink-0 px-1 text-xs font-semibold text-muted-foreground sm:min-w-28 sm:text-right"
          aria-live="polite"
        >
          {hasQuery
            ? totalCount == null
              ? `${resultCount} found`
              : `${resultCount} of ${totalCount} found`
            : `${totalCount ?? resultCount} ${(totalCount ?? resultCount) === 1 ? "order" : "orders"}`}
        </p>
      </div>
    </div>
  );
}
