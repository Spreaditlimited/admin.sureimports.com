"use client";
import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import PaymentPeriodSelector from "@/components/financials/PaymentPeriodSelector";
import {
  paymentRange,
  type PaymentPeriod,
} from "@/lib/financials/payment-policy";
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const [selected, setSelected] = useState(period);
  const [startDate, setStartDate] = useState(start || "");
  const [endDate, setEndDate] = useState(end || "");
  const [dateError, setDateError] = useState(error);
  const [pending, startTransition] = useTransition();

  function apply(next: PaymentPeriod, from = startDate, to = endDate) {
    setSelected(next);
    setDateError("");
    if (next === "custom") {
      if (!from || !to) return;
      try {
        paymentRange("custom", new Date(), from, to);
      } catch (cause) {
        setDateError((cause as Error).message);
        return;
      }
    }
    const params = new URLSearchParams(searchParams.toString());
    params.set("period", next);
    params.delete("start");
    params.delete("end");
    if (q) params.set("q", q);
    if (next === "custom") {
      params.set("start", from);
      params.set("end", to);
    }
    startTransition(() => {
      router.push(`/dashboard/training?${params}`, { scroll: false });
    });
  }
  return (
    <section
      aria-label="Registration date filter"
      aria-busy={pending}
      className="rounded-2xl bg-card p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Registration date</h2>
        <span className="text-xs text-muted-foreground">
          Nigeria time · WAT
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <PaymentPeriodSelector
          toolbar
          value={selected}
          onChange={(value) => apply(value)}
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
                value={startDate}
                onChange={(event) => {
                  setStartDate(event.target.value);
                  apply("custom", event.target.value, endDate);
                }}
                className="block rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium space-y-1">
              <span className="block">End date</span>
              <input
                required
                type="date"
                name="end"
                value={endDate}
                onChange={(event) => {
                  setEndDate(event.target.value);
                  apply("custom", startDate, event.target.value);
                }}
                className="block rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>
        )}
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {pending
          ? "Updating registrations…"
          : selected === "custom" && (!startDate || !endDate)
            ? "Choose both dates to apply your range."
            : "Filters apply automatically."}
      </p>
      {dateError && (
        <p role="alert" className="text-sm text-destructive">
          {dateError}
        </p>
      )}
    </section>
  );
}
