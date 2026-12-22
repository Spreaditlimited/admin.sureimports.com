import { Check, Package, RefreshCw, Truck } from "lucide-react";
import { adminButtons } from "@/lib/ui/admin-buttons";
import {
  deliveryMoney,
  deliveryState,
  type DeliveryListItem,
} from "@/lib/fez/delivery-presentation";
import styles from "./DeliveryProgress.module.css";
export default function DeliveryProgress({
  record,
  now,
  quoteTotalMinor,
  busy,
  onRefresh,
}: {
  record: Pick<
    DeliveryListItem,
    "status" | "providerStatus" | "quoteExpiresAt" | "trackingId"
  >;
  now: number;
  quoteTotalMinor?: number | null;
  busy: boolean;
  onRefresh: () => void;
}) {
  const state = deliveryState(record, now);
  return (
    <section className={styles.card} aria-label="Current delivery stage">
      <div className={styles.overview}>
        <div>
          <span className={styles.badge} data-tone={state.tone}>
            {state.step === 4 ? (
              <Check size={14} />
            ) : record.trackingId ? (
              <Truck size={14} />
            ) : (
              <Package size={14} />
            )}{" "}
            {state.label}
          </span>
          <h2>{state.heading}</h2>
          <p>{state.guidance}</p>
        </div>
        <div className={styles.side}>
          {quoteTotalMinor != null && (
            <div>
              <span className={styles.moneyLabel}>
                {record.status === "BOOKED"
                  ? "Courier charge"
                  : state.group === "attention"
                    ? "Previous quote"
                    : "Courier quote"}
              </span>
              <strong className={styles.money}>
                {deliveryMoney(quoteTotalMinor)}
              </strong>
            </div>
          )}
          <button
            type="button"
            className={adminButtons.outline}
            disabled={busy}
            onClick={onRefresh}
          >
            <RefreshCw size={15} />
            Refresh details
          </button>
        </div>
      </div>
      <ol className={styles.steps} aria-label="Delivery progress">
        {[
          "Parcel details",
          "Courier quote",
          "Approve & book",
          "Track delivery",
        ].map((step, index) => (
          <li
            key={step}
            data-done={state.step > index}
            aria-current={state.step === index ? "step" : undefined}
          >
            <span className={styles.stepNumber} aria-hidden="true">
              {state.step > index ? <Check size={13} /> : index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
