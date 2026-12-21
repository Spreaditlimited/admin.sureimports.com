"use client";
import { forwardRef, type InputHTMLAttributes } from "react";
import styles from "./CurrencyAmountInput.module.css";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  symbol: string;
};
/** A currency prefix and amount share one field boundary and focus indicator. */
export const CurrencyAmountInput = forwardRef<HTMLInputElement, Props>(
  function CurrencyAmountInput({ symbol, className, ...props }, ref) {
    return (
      <span
        data-si-focus-container
        className={`${styles.field} ${className || ""}`}
      >
        <span className={styles.symbol} aria-hidden="true">
          {symbol}
        </span>
        <input
          {...props}
          ref={ref}
          type="number"
          data-si-unstyled
          className={styles.input}
        />
      </span>
    );
  },
);
