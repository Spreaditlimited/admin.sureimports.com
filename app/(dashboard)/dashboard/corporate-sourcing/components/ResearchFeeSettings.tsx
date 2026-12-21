"use client";

import { useState } from "react";
import { Loader2, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { CurrencyAmountInput } from "@/components/admin/CurrencyAmountInput";
import { adminButtons } from "@/lib/ui/admin-buttons";

export default function ResearchFeeSettings({
  initialPricing,
}: {
  initialPricing: { priceNaira: number; priceUsdCents: number };
}) {
  const [priceNaira, setPriceNaira] = useState(initialPricing.priceNaira);
  const [priceUsd, setPriceUsd] = useState(
    (initialPricing.priceUsdCents / 100).toFixed(2),
  );
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const response = await fetch("/api/corporate-sourcing/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          priceNaira,
          priceUsdCents: Math.round(Number(priceUsd) * 100),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success)
        throw new Error(data.message || "Could not save the research fee.");
      setPriceNaira(data.data.priceNaira);
      setPriceUsd((data.data.priceUsdCents / 100).toFixed(2));
      toast.success("Corporate Sourcing research fee updated.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not save the research fee.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 text-foreground">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-bold text-foreground">
              Research fee settings
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Paystack uses the naira fee. PayPal uses the dollar fee.
            </p>
          </div>
        </div>
        <div className="grid w-full gap-4 sm:grid-cols-[minmax(0,180px)_minmax(0,180px)_auto] sm:items-end xl:w-auto">
          <label className="flex min-w-0 flex-col gap-2 text-sm font-medium text-foreground">
            <span>Naira fee (NGN)</span>
            <CurrencyAmountInput
              symbol="₦"
              min="1"
              step="1"
              inputMode="numeric"
              value={priceNaira}
              onChange={(event) => setPriceNaira(Number(event.target.value))}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-2 text-sm font-medium text-foreground">
            <span>Dollar fee (USD)</span>
            <CurrencyAmountInput
              symbol="$"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              value={priceUsd}
              onChange={(event) => setPriceUsd(event.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className={adminButtons.primary}
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {saving ? "Saving..." : "Save fees"}
          </button>
        </div>
      </div>
    </section>
  );
}
