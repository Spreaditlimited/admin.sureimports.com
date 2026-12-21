import { FezProtocolError, type FezContact } from "./protocol";
import { ngnMinor } from "./client";
import { nigeriaStates } from "./states";
import { validDeliveryEmail } from "./tracking-link";
export class ShopDeliveryError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export type ShopParcel = {
  pickup: FezContact;
  recipient: FezContact;
  weightKg: number;
  valueMinor: number;
  description: string;
  instructions: string;
};
export function deliveryText(
  v: unknown,
  label: string,
  max: number,
  optional = false,
) {
  if (optional && (v == null || v === "")) return "";
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.trim().length > max ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v)
  )
    throw new ShopDeliveryError("Check " + label + ".");
  return v.trim();
}
function contact(raw: unknown, label: string): FezContact {
  if (!raw || typeof raw !== "object")
    throw new ShopDeliveryError("Enter " + label + " details.");
  const v = raw as Record<string, unknown>;
  const phone = deliveryText(v.phone, label + " phone number", 30).replace(
    /[\s()-]/g,
    "",
  );
  if (!/^\+?\d{8,15}$/.test(phone))
    throw new ShopDeliveryError("Enter a valid " + label + " phone number.");
  const email = deliveryText(v.email, label + " email address", 254, true);
  if (email && !validDeliveryEmail(email))
    throw new ShopDeliveryError("Check " + label + " email address.");
  const state = deliveryText(v.state, label + " state", 100);
  if (!nigeriaStates.includes(state))
    throw new ShopDeliveryError(
      "Choose a Nigerian state or FCT for " + label + ".",
    );
  return {
    name: deliveryText(v.name, label + " name", 200),
    phone,
    email,
    address: deliveryText(v.address, label + " address", 700),
    city: deliveryText(v.city, label + " city", 100),
    state,
  };
}
export function shopParcel(raw: unknown): ShopParcel {
  if (!raw || typeof raw !== "object")
    throw new ShopDeliveryError("Review the parcel details.");
  const p = raw as Record<string, unknown>;
  const weightKg = Number(p.weightKg);
  if (!Number.isInteger(weightKg) || weightKg < 1 || weightKg > 1000)
    throw new ShopDeliveryError(
      "Enter the packed billable weight, rounded up to a whole kilogram.",
    );
  let valueMinor: number;
  try {
    valueMinor = ngnMinor(p.valueNaira);
  } catch {
    throw new ShopDeliveryError("Enter the declared parcel value in naira.");
  }
  if (valueMinor < 1)
    throw new ShopDeliveryError(
      "Declared parcel value must be greater than zero.",
    );
  return {
    pickup: contact(p.pickup, "pickup contact"),
    recipient: contact(p.recipient, "recipient"),
    weightKg,
    valueMinor,
    description: deliveryText(p.description, "parcel description", 300),
    instructions: deliveryText(
      p.instructions,
      "delivery instructions",
      500,
      true,
    ),
  };
}
export function shopShipmentPayload(p: ShopParcel, reference: string) {
  if (!reference || reference.length > 100)
    throw new FezProtocolError("Shipment reference is required.");
  const address = (c: FezContact) => [c.address, c.city, c.state].join(", ");
  return [
    {
      uniqueID: reference,
      BatchID: reference,
      waybillNumber: reference,
      pickUpAddress: address(p.pickup),
      pickUpState: p.pickup.state,
      thirdparty: "true",
      senderName: p.pickup.name,
      senderAddress: address(p.pickup),
      senderPhone: p.pickup.phone,
      recipientName: p.recipient.name,
      recipientPhone: p.recipient.phone,
      ...(p.recipient.email ? { recipientEmail: p.recipient.email } : {}),
      recipientAddress: address(p.recipient),
      recipientState: p.recipient.state,
      itemDescription: "Sure Imports order: " + p.description,
      additionalDetails: p.instructions,
      weight: p.weightKg,
      valueOfItem: (p.valueMinor / 100).toFixed(2),
      isItemCod: false,
      fragile: true,
    },
  ];
}
export function shopBookingEnabled(source: NodeJS.ProcessEnv) {
  return (
    source.FEZ_DELIVERIES_ENABLED === "1" &&
    source.FEZ_DELIVERY_BOOKING_ENABLED === "1"
  );
}
