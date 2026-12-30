/** Display-only delivery state. Booking/charge permissions remain server-owned. */
export type DeliveryListItem = {
  orderId: string;
  relatedReference: string | null;
  kind: string;
  createdAt: string;
  bookedAt?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
  status?: string | null;
  quoteExpiresAt?: string | null;
  trackingId?: string | null;
  providerStatus?: string | null;
  recipientName?: string | null;
  destination?: string | null;
  description?: string | null;
  quoteTotalMinor?: number | null;
};
export type DeliveryState = {
  label: string;
  tone: "neutral" | "info" | "warning" | "success";
  group: string;
  step: number;
  heading: string;
  guidance: string;
};
const normalise = (value: string) =>
  value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
export function deliveryState(
  row: Pick<
    DeliveryListItem,
    "status" | "providerStatus" | "quoteExpiresAt" | "trackingId"
  >,
  now = Date.now(),
): DeliveryState {
  const carrier = normalise(row.providerStatus || "");
  if (row.status === "BOOKED" && carrier === "delivered")
    return {
      label: "Delivered",
      tone: "success",
      group: "delivered",
      step: 4,
      heading: "Delivery completed",
      guidance:
        "Fez has confirmed delivery. The tracking record remains available below.",
    };
  if (row.status === "UNCERTAIN")
    return {
      label: "Check with Fez",
      tone: "warning",
      group: "attention",
      step: 3,
      heading: "Confirm this booking with Fez",
      guidance:
        "Fez may have received the booking. Check the existing reference before taking any further action.",
    };
  if (
    row.status === "FAILED" ||
    (row.status === "BOOKED" &&
      [
        "failed",
        "delivery failed",
        "failed delivery",
        "undelivered",
        "returned",
        "cancelled",
        "canceled",
      ].includes(carrier))
  )
    return {
      label: row.providerStatus || "Needs review",
      tone: "warning",
      group: "attention",
      step: row.trackingId ? 3 : 1,
      heading: "This delivery needs attention",
      guidance: row.trackingId
        ? "Review the carrier update and existing shipment before arranging the next step."
        : "Review the saved request and the message below before trying again.",
    };
  if (row.status === "QUOTED") {
    const expires = row.quoteExpiresAt
      ? new Date(row.quoteExpiresAt).getTime()
      : NaN;
    if (!Number.isFinite(expires) || expires <= now)
      return {
        label: "Quote expired",
        tone: "warning",
        group: "attention",
        step: 1,
        heading: "Get a fresh courier quote",
        guidance:
          "The previous price has expired. Review the parcel and request a fresh quote before approving any charge.",
      };
    return {
      label: "Ready to book",
      tone: "info",
      group: "ready",
      step: 2,
      heading: "Review the quote and approve the charge",
      guidance:
        "Check both addresses and the packed parcel below. A quote is not a shipment; booking requires your approval.",
    };
  }
  if (["QUOTE_QUEUED", "QUOTING"].includes(row.status || ""))
    return {
      label: "Getting quote",
      tone: "info",
      group: "active",
      step: 1,
      heading: "Your courier quote is being prepared",
      guidance:
        "This record will update while the quote is processed. There is no need to submit another request.",
    };
  if (["BOOK_QUEUED", "BOOKING"].includes(row.status || ""))
    return {
      label: "Confirming booking",
      tone: "info",
      group: "active",
      step: 2,
      heading: "Waiting for Fez to confirm the booking",
      guidance:
        "The booking request is being processed. Keep this record and wait for confirmation before attempting another booking.",
    };
  if (row.status === "BOOKED")
    return {
      label: row.providerStatus || "Booked",
      tone: "info",
      group: "active",
      step: 3,
      heading:
        ["pending", "pending pickup", "pending pick up", "scheduled"].includes(
          carrier,
        ) || !carrier
          ? "Booked · awaiting pickup"
          : row.providerStatus || "Booking confirmed",
      guidance:
        "Share the tracking link with the customer. Pickup and delivery progress follow Fez’s updates.",
    };
  if (row.status && row.status !== "CANCELLED")
    return {
      label: "Status needs review",
      tone: "warning",
      group: "attention",
      step: row.trackingId ? 3 : 0,
      heading: "Review the saved delivery status",
      guidance:
        "Check the saved request and any existing carrier reference before taking another booking action.",
    };
  return {
    label: "Draft",
    tone: "neutral",
    group: "draft",
    step: 0,
    heading: "Prepare the parcel for delivery",
    guidance:
      "Confirm pickup, recipient and packed-parcel details, then request a courier quote. No shipment has been booked.",
  };
}
export const deliveryFilters = [
  { id: "all", label: "All deliveries" },
  { id: "attention", label: "Needs attention" },
  { id: "ready", label: "Ready to book" },
  { id: "active", label: "In progress" },
  { id: "delivered", label: "Delivered" },
  { id: "draft", label: "Drafts" },
] as const;
export function deliverySourceLabel(
  row: Pick<DeliveryListItem, "kind" | "sourceType">,
) {
  return row.kind === "STORE" || row.sourceType === "STORE"
    ? "Shop order"
    : row.sourceType === "PROCUREMENT"
      ? "Procurement"
      : row.sourceType === "SHIPPING_ONLY"
        ? "Shipping only"
        : "Standalone parcel";
}
export function matchesDeliverySearch(row: DeliveryListItem, query: string) {
  const haystack = [
    row.orderId,
    row.relatedReference,
    row.sourceId,
    row.recipientName,
    row.destination,
    row.description,
    row.trackingId,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}
export const deliveryMoney = (minor: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format(minor / 100);
export function deliveryDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Lagos",
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(date)
    : "Date unavailable";
}

/** A draft's creation date must never stand in for confirmed booking. */
export function deliveryDateLabels(
  row: Pick<DeliveryListItem, "createdAt" | "bookedAt" | "status">,
) {
  const booked =
    row.bookedAt && Number.isFinite(new Date(row.bookedAt).getTime());
  return {
    created: `Created ${deliveryDate(row.createdAt)}`,
    booked: booked
      ? `Booked ${deliveryDate(row.bookedAt!)}`
      : row.status === "BOOKED"
        ? "Booking date unavailable"
        : null,
  };
}
