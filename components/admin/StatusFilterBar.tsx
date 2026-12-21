"use client";
import styles from "./StatusFilterBar.module.css";

type Status = { id: string; label: string; count?: number };
/** Presentation only: callers own status IDs, navigation and count requests. */
export default function StatusFilterBar({
  label = "Filter by status",
  items,
  active,
  onChange,
  onReset,
}: {
  label?: string;
  items: Status[];
  active: string;
  onChange: (id: string) => void;
  onReset?: () => void;
}) {
  return (
    <nav aria-label={label} className={styles.bar}>
      <div className={styles.scroll}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            data-si-unstyled
            aria-pressed={active === item.id}
            className={styles.item}
            onClick={() => onChange(item.id)}
          >
            <span>{item.label}</span>
            <span
              className={styles.count}
              aria-label={
                item.count === undefined ? "Count unavailable" : undefined
              }
            >
              {item.count ?? "—"}
            </span>
          </button>
        ))}
        {onReset && (
          <button
            type="button"
            data-si-unstyled
            className={styles.reset}
            onClick={onReset}
          >
            Clear filters
          </button>
        )}
      </div>
    </nav>
  );
}
