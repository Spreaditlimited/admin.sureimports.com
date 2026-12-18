"use client";
import { CalendarDays } from "lucide-react";
import {
  paymentPeriodLabels,
  type PaymentPeriod,
} from "@/lib/financials/payment-policy";
import styles from "./PaymentPeriodSelector.module.css";
const short: Partial<Record<PaymentPeriod, string>> = {
  "7d": "7d",
  "30d": "30d",
  "60d": "60d",
  "90d": "90d",
  ytd: "YTD",
  all: "All",
};
export default function PaymentPeriodSelector({
  value,
  onChange,
  options,
  compact = false,
  toolbar = false,
  label = "Payment period",
}: {
  value: PaymentPeriod;
  onChange: (value: PaymentPeriod) => void;
  options: readonly PaymentPeriod[];
  compact?: boolean;
  toolbar?: boolean;
  label?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`${styles.options} ${compact ? styles.compact : ""} ${toolbar ? styles.toolbar : ""}`}
    >
      {options.map((period) => (
        <button
          type="button"
          key={period}
          data-period={period}
          aria-pressed={value === period}
          aria-label={paymentPeriodLabels[period]}
          title={paymentPeriodLabels[period]}
          className={styles.option}
          onClick={() => onChange(period)}
        >
          {period === "custom" && <CalendarDays size={15} aria-hidden="true" />}
          {compact
            ? short[period] || paymentPeriodLabels[period]
            : paymentPeriodLabels[period].replace(/^Last /, "")}
        </button>
      ))}
    </div>
  );
}
