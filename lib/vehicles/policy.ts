export const DEFAULT_VEHICLE_MARKUP_PERCENT = 10;
export function validVehicleMarkup(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 99999999.99 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 0.000001
  );
}
export const VEHICLE_STAGES = [
  "ORDER_CONFIRMED",
  "SUPPLIER_ORDERED",
  "VEHICLE_READY",
  "INSPECTED",
  "SHIPPED",
  "ARRIVED",
  "CLEARING",
  "READY_FOR_DELIVERY",
  "DELIVERED",
] as const;
export const STAGE_LABELS: Record<string, string> = {
  PLAN_PAYMENT_REVIEW: "Bank payment under review",
  PLAN_PAYMENT_REVERSED: "Bank payment reversed",
  PLAN_ACCEPTED: "Payment plan accepted",
  PLAN_ACTIVATED: "Payment plan activated",
  PLAN_COMPLETED: "Payment plan fully paid",
  PLAN_REMINDER: "Payment reminder",
  PLAN_CANCELLATION: "Cancellation requested",
  PLAN_CANCELLED: "Payment plan cancelled",
  PLAN_REFUND_PENDING: "Refund pending",
  PLAN_REFUNDED: "Refund completed",
  ENQUIRY: "Quotation requested",
  QUOTED: "Awaiting payment",
  PAYMENT_SUBMITTED: "Payment submitted",
  PAYMENT_CONFIRMED: "Payment confirmed",
  PAYMENT_REJECTED: "Payment needs attention",
  ORDER_CONFIRMED: "Order confirmed",
  SUPPLIER_ORDERED: "Ordered from supplier",
  VEHICLE_READY: "Vehicle ready",
  INSPECTED: "Inspection completed",
  SHIPPED: "Dispatched from China",
  ARRIVED: "Arrived in Nigeria",
  CLEARING: "Clearing",
  READY_FOR_DELIVERY: "Ready for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  UPDATE: "Order update",
};
export type VehicleOptional = {
  id: string;
  name: string;
  description?: string;
  supplierPrice: number | null;
  currency: "RMB" | "USD";
  priceConfirmed: boolean;
};
export type SelectedVehicleOptional = { id: string; name: string };
export type VehicleSpec = {
  id: string;
  name: string;
  manufacturerRmb: number | null;
  priceCurrency?: "RMB" | "USD";
  manufacturerUsd?: number | null;
  manufacturerUsdMax?: number | null;
  referenceOnly?: boolean;
  pricingRates?: Rates;
  shippingClass?: "electric" | "conventional";
  shippingEstimateNgn?: number;
  optionals?: VehicleOptional[];
  dimensionsSource?: string;
  dimensionsNote?: string;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  batteryKwh: number | null;
  rangeKm: number | null;
  rangeStandard: string;
  seats: number | null;
  cargoM3: number | null;
  priceConfirmed: boolean;
  specificationsConfirmed: boolean;
  source: string;
};
export type VehicleModel = {
  slug: string;
  createdAt?: Date | string;
  name: string;
  category: string;
  powertrain: string;
  description: string;
  images: string[];
  youtubeUrls: string[];
  variants: VehicleSpec[];
  published: boolean;
};
export type Rates = {
  ngnPerRmb: number;
  ngnPerUsd?: number;
  ngnPerCbm: number;
  electricNgnPerCbm?: number;
  conventionalNgnPerCbm?: number;
  markupPercent?: number;
};
export function validVehicleShippingRate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= 100000000 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 0.000001
  );
}
export function vehicleShippingVariant(
  v: VehicleSpec,
  powertrain: string,
): VehicleSpec {
  return {
    ...v,
    shippingClass:
      v.shippingClass ??
      (powertrain === "Electric" || powertrain === "Hybrid"
        ? "electric"
        : "conventional"),
  };
}
/** Complete per-configuration rates; invalid overrides must never fall back silently. */
export function validVehiclePricingRates(value: unknown): value is Rates {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Rates;
  return (
    validVehicleMarkup(r.markupPercent) &&
    [r.ngnPerRmb, r.ngnPerCbm].every(
      (n) =>
        typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 100000000,
    ) &&
    (r.ngnPerUsd === undefined ||
      (typeof r.ngnPerUsd === "number" &&
        Number.isFinite(r.ngnPerUsd) &&
        r.ngnPerUsd > 0 &&
        r.ngnPerUsd <= 100000000))
  );
}
export function vehiclePricingRates(
  v: VehicleSpec,
  defaults: Rates,
): Rates | null {
  if (
    (v.shippingClass !== undefined &&
      !["electric", "conventional"].includes(v.shippingClass)) ||
    (v.shippingEstimateNgn !== undefined &&
      !validVehicleShippingRate(v.shippingEstimateNgn))
  )
    return null;
  if (v.pricingRates !== undefined)
    return validVehiclePricingRates(v.pricingRates) ? v.pricingRates : null;
  const ngnPerCbm =
    v.shippingClass === "electric"
      ? (defaults.electricNgnPerCbm ?? defaults.ngnPerCbm)
      : v.shippingClass === "conventional"
        ? (defaults.conventionalNgnPerCbm ?? defaults.ngnPerCbm)
        : defaults.ngnPerCbm;
  return { ...defaults, ngnPerCbm };
}
export function cbm(v: Pick<VehicleSpec, "lengthMm" | "widthMm" | "heightMm">) {
  const dimensions = [v.lengthMm, v.widthMm, v.heightMm];
  if (dimensions.some((n) => n === null || !Number.isFinite(n) || n <= 0))
    return null;
  return (Number(v.lengthMm) * Number(v.widthMm) * Number(v.heightMm)) / 1e9;
}
export function priceVehicle(v: VehicleSpec, rates: Rates, quantity = 1) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100)
    throw new Error("Choose between 1 and 100 vehicles.");
  const selectedRates = vehiclePricingRates(v, rates);
  if (!selectedRates) return null;
  rates = selectedRates;
  const markupPercent = rates.markupPercent ?? DEFAULT_VEHICLE_MARKUP_PERCENT;
  if (!validVehicleMarkup(markupPercent)) return null;
  const volume = cbm(v);
  if (v.priceCurrency && !["RMB", "USD"].includes(v.priceCurrency)) return null;
  const usd = v.priceCurrency === "USD";
  const amount = usd ? v.manufacturerUsd : v.manufacturerRmb;
  const exchange = usd ? rates.ngnPerUsd : rates.ngnPerRmb;
  if (
    v.referenceOnly ||
    volume === null ||
    !amount ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !exchange ||
    !Number.isFinite(exchange) ||
    exchange <= 0 ||
    !Number.isFinite(rates.ngnPerCbm) ||
    rates.ngnPerCbm <= 0
  )
    return null;
  const vehicleKobo = Math.round(amount * (100 + markupPercent) * exchange);
  const shippingKobo = Math.round(
    (v.shippingEstimateNgn ?? volume * rates.ngnPerCbm) * 100,
  );
  if (!Number.isSafeInteger((vehicleKobo + shippingKobo) * quantity))
    throw new Error("Price exceeds the supported amount.");
  return {
    cbm: volume,
    vehicleNgn: (vehicleKobo * quantity) / 100,
    shippingNgn: (shippingKobo * quantity) / 100,
    totalNgn: ((vehicleKobo + shippingKobo) * quantity) / 100,
    quantity,
  };
}
// Model-level supplier ranges are budget estimates, never invoiceable trim prices.
export function referenceVehiclePrice(v: VehicleSpec, rates: Rates) {
  if (!v.referenceOnly || v.priceCurrency !== "USD") return null;
  const selectedRates = vehiclePricingRates(v, rates);
  if (!selectedRates) return null;
  rates = selectedRates;
  const min = v.manufacturerUsd;
  const max = v.manufacturerUsdMax;
  const rate = rates.ngnPerUsd;
  const markup = rates.markupPercent ?? DEFAULT_VEHICLE_MARKUP_PERCENT;
  if (
    !min ||
    !max ||
    !rate ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    !Number.isFinite(rate) ||
    min <= 0 ||
    max < min ||
    rate <= 0 ||
    !validVehicleMarkup(markup)
  )
    return null;
  const low = Math.round(min * (100 + markup) * rate);
  const high = Math.round(max * (100 + markup) * rate);
  if (!Number.isSafeInteger(low) || !Number.isSafeInteger(high)) return null;
  const volume = cbm(v);
  const shippingKobo =
    volume !== null && Number.isFinite(rates.ngnPerCbm) && rates.ngnPerCbm > 0
      ? Math.round((v.shippingEstimateNgn ?? volume * rates.ngnPerCbm) * 100)
      : null;
  if (shippingKobo !== null && !Number.isSafeInteger(high + shippingKobo))
    return null;
  return {
    minNgn: low / 100,
    maxNgn: high / 100,
    shippingNgn: shippingKobo === null ? null : shippingKobo / 100,
    landedMinNgn: shippingKobo === null ? null : (low + shippingKobo) / 100,
    landedMaxNgn: shippingKobo === null ? null : (high + shippingKobo) / 100,
  };
}
export function canQuote(v: VehicleSpec, rates: Rates) {
  return (
    v.priceConfirmed &&
    v.specificationsConfirmed &&
    priceVehicle(v, rates) !== null
  );
}
export function canAdvance(current: string, next: string) {
  const index = VEHICLE_STAGES.indexOf(
    current as (typeof VEHICLE_STAGES)[number],
  );
  return index >= 0 && VEHICLE_STAGES[index + 1] === next;
}
export function youtubeId(value: string) {
  try {
    const u = new URL(value);
    const host = u.hostname.toLowerCase();
    const id =
      host === "youtu.be"
        ? u.pathname.slice(1)
        : ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)
          ? u.searchParams.get("v") ||
            u.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1]
          : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
export const naira = (value: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(value);

/** Legacy youtubeUrls storage also accepts explicitly trusted Cloudinary MP4 assets. */
export function cloudinaryVehicleVideo(value: string): string | null {
  try {
    const u = new URL(value);
    return u.protocol === "https:" &&
      u.hostname === "res.cloudinary.com" &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      /^\/[a-zA-Z0-9_-]+\/video\/upload\/(?:[a-zA-Z0-9_,.-]+\/)*[a-zA-Z0-9_.-]+\.mp4$/.test(
        u.pathname,
      )
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export function vehicleVideoUrl(value: string): boolean {
  return !!(youtubeId(value) || cloudinaryVehicleVideo(value));
}

export function validVehicleOptional(value: unknown): value is VehicleOptional {
  if (!value || typeof value !== "object") return false;
  const o = value as VehicleOptional;
  return (
    typeof o.id === "string" &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.id) &&
    o.id.length <= 80 &&
    typeof o.name === "string" &&
    !!o.name.trim() &&
    o.name.length <= 160 &&
    (o.description === undefined ||
      (typeof o.description === "string" && o.description.length <= 500)) &&
    ["RMB", "USD"].includes(o.currency) &&
    typeof o.priceConfirmed === "boolean" &&
    (o.supplierPrice === null
      ? !o.priceConfirmed
      : typeof o.supplierPrice === "number" &&
        Number.isFinite(o.supplierPrice) &&
        o.supplierPrice > 0 &&
        o.supplierPrice <= 10000000)
  );
}
export function vehicleOptionalPrice(
  o: VehicleOptional,
  v: VehicleSpec,
  defaults: Rates,
): number | null {
  if (!validVehicleOptional(o) || !o.priceConfirmed || !o.supplierPrice)
    return null;
  const r = vehiclePricingRates(v, defaults);
  if (
    !r ||
    !validVehicleMarkup(r.markupPercent ?? DEFAULT_VEHICLE_MARKUP_PERCENT)
  )
    return null;
  const exchange = o.currency === "USD" ? r.ngnPerUsd : r.ngnPerRmb;
  if (!exchange || !Number.isFinite(exchange) || exchange <= 0) return null;
  const minor = Math.round(
    o.supplierPrice *
      (100 + (r.markupPercent ?? DEFAULT_VEHICLE_MARKUP_PERCENT)) *
      exchange,
  );
  return Number.isSafeInteger(minor) ? minor / 100 : null;
}
export function vehicleOptionalIds(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (
    !Array.isArray(value) ||
    value.length > 30 ||
    value.some(
      (id) =>
        typeof id !== "string" ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) ||
        id.length > 80,
    ) ||
    new Set(value).size !== value.length
  )
    throw Error("Choose valid optional extras.");
  return value as string[];
}
export function requestedVehicleOptionals(
  value: unknown,
): SelectedVehicleOptional[] {
  if (value === undefined || value === null) return [];
  if (
    !Array.isArray(value) ||
    value.some(
      (o) =>
        !o ||
        typeof o !== "object" ||
        typeof o.name !== "string" ||
        !o.name.trim() ||
        o.name.length > 160,
    )
  )
    throw Error("The saved optional extras need review.");
  vehicleOptionalIds(value.map((o) => o.id));
  return value.map((o) => ({ id: o.id, name: o.name }));
}
export class VehicleOptionalSelectionError extends Error {}
export function priceSelectedVehicleOptionals(
  v: VehicleSpec,
  rates: Rates,
  ids: unknown,
) {
  return vehicleOptionalIds(ids).map((id) => {
    const o = v.optionals?.find((o) => o.id === id);
    const unitNgn = o ? vehicleOptionalPrice(o, v, rates) : null;
    if (!o || unitNgn === null)
      throw new VehicleOptionalSelectionError(
        "A selected optional extra is unavailable or needs its price confirmed. Please review the configuration.",
      );
    return { id: o.id, name: o.name, unitNgn };
  });
}
export function priceVehicleWithOptionals(
  v: VehicleSpec,
  rates: Rates,
  quantity = 1,
  ids: unknown = [],
) {
  const base = priceVehicle(v, rates, quantity);
  if (!base) return null;
  const options = priceSelectedVehicleOptionals(v, rates, ids).map((o) => ({
    ...o,
    quantity,
    totalNgn: (Math.round(o.unitNgn * 100) * quantity) / 100,
  }));
  const optionalMinor = options.reduce(
    (sum, o) => sum + Math.round(o.unitNgn * 100) * quantity,
    0,
  );
  const totalMinor = Math.round(base.totalNgn * 100) + optionalMinor;
  if (!Number.isSafeInteger(totalMinor))
    throw Error("Price exceeds the supported amount.");
  return {
    ...base,
    options,
    optionalsNgn: optionalMinor / 100,
    totalNgn: totalMinor / 100,
  };
}
