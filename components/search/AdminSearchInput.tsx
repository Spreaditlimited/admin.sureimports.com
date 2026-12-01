"use client";
import {
  forwardRef,
  useRef,
  type InputHTMLAttributes,
  type ButtonHTMLAttributes,
} from "react";
import { Search } from "lucide-react";
import styles from "./AdminSearchInput.module.css";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  compact?: boolean;
  showAction?: boolean;
  onSearch?: () => void;
};
/** Shared Sure Imports search appearance; native input events and form semantics remain intact. */
export const AdminSearchInput = forwardRef<HTMLInputElement, Props>(
  function AdminSearchInput(
    {
      compact = false,
      showAction = true,
      onSearch,
      className,
      type = "search",
      ...props
    },
    forwardedRef,
  ) {
    const inputRef = useRef<HTMLInputElement | null>(null);
    return (
      <span
        className={`${styles.field} ${compact ? styles.compact : ""} ${className || ""}`}
      >
        <Search size={20} className={styles.icon} aria-hidden="true" />
        <input
          {...props}
          type={type}
          data-si-unstyled
          className={styles.input}
          aria-label={props["aria-label"] || props.placeholder || "Search"}
          ref={(node) => {
            inputRef.current = node;
            if (typeof forwardedRef === "function") forwardedRef(node);
            else if (forwardedRef) forwardedRef.current = node;
          }}
        />
        {showAction && !compact && (
          <button
            type="button"
            className={styles.action}
            disabled={props.disabled}
            onClick={() => {
              onSearch?.();
              inputRef.current?.focus();
            }}
          >
            Search
          </button>
        )}
      </span>
    );
  },
);

export function AdminSearchButton({
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...props} className={`${styles.action} ${className || ""}`} />
  );
}
