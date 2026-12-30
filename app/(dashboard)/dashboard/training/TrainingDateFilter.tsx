"use client";
import { useState } from "react";
import PaymentPeriodSelector from "@/components/financials/PaymentPeriodSelector";
import type { PaymentPeriod } from "@/lib/financials/payment-policy";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
export default function TrainingDateFilter({
  period,
  start,
  end,
  q,
  error,
}: {
  period: PaymentPeriod;
  start?: string;
  end?: string;
  q: string;
  error: string;
}) {
  const [selected, setSelected] = useState(period);
  return (
    <form className="rounded-2xl bg-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Registration date</h2>
        <span className="text-xs text-muted-foreground">
          Nigeria time · WAT
        </span>
      </div>
      <input type="hidden" name="period" value={selected} />
      <input type="hidden" name="q" value={q} />
      <div className="flex flex-wrap items-end gap-4">
        <PaymentPeriodSelector
          toolbar
          value={selected}
          onChange={setSelected}
          options={["today", "7d", "30d", "all", "custom"]}
          label="Registration date period"
        />
        {selected === "custom" && (
          <div className="flex flex-wrap gap-3">
            <label className="text-xs font-medium space-y-1">
              <span className="block">Start date</span>
              <input
                required
                type="date"
                name="start"
                defaultValue={start}
                className="block rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium space-y-1">
              <span className="block">End date</span>
              <input
                required
                type="date"
                name="end"
                defaultValue={end}
                className="block rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>
        )}
        <button type="submit" className={buttons.primary}>
          Apply filter
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
