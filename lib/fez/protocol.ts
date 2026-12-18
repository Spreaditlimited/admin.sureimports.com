import { createHmac, timingSafeEqual } from 'node:crypto';
export type FezContact = {
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
};
export type FezShipmentStatus =
  | 'SCHEDULED'
  | 'COLLECTED'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'FAILED'
  | 'CANCELLED'
  | 'RETURNED';
export class FezProtocolError extends Error {}
function required(value: string, label: string, maximum: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum)
    throw new FezProtocolError(`Confirm ${label} before booking.`);
  return value.trim();
}
function contact(value: FezContact) {
  return {
    name: required(value.name, 'contact name', 200),
    phone: required(value.phone, 'contact phone', 30),
    email: required(value.email, 'contact email', 254),
    address: required(value.address, 'street address', 1000),
    city: required(value.city, 'city', 100),
    state: required(value.state, 'state', 100),
  };
}
const address = (c: FezContact) => `${c.address}, ${c.city}, ${c.state}`;

/** Payload construction only. This does not make a request or authorize spend. */
export function fezShipmentPayload(input: {
  leg: 'PICKUP' | 'REDELIVERY';
  reference: string;
  kind: 'phone' | 'laptop';
  customer: FezContact;
  hub: FezContact;
  billableWeightKg: number;
  declaredValueMinor: number;
}) {
  if (
    !['PICKUP', 'REDELIVERY'].includes(input.leg) ||
    !['phone', 'laptop'].includes(input.kind)
  )
    throw new FezProtocolError(
      'Choose a supported domestic warranty shipment.',
    );
  if (
    !Number.isSafeInteger(input.billableWeightKg) ||
    input.billableWeightKg < 1 ||
    input.billableWeightKg > 1000
  )
    throw new FezProtocolError(
      'Confirm the packed, billable whole-kilogram weight before booking.',
    );
  if (
    !Number.isSafeInteger(input.declaredValueMinor) ||
    input.declaredValueMinor < 1
  )
    throw new FezProtocolError(
      'Confirm the declared device value in NGN before booking.',
    );
  const customer = contact(input.customer),
    hub = contact(input.hub);
  const from = input.leg === 'PICKUP' ? customer : hub;
  const to = input.leg === 'PICKUP' ? hub : customer;
  const reference = required(input.reference, 'unique shipment reference', 100);
  const value = `${Math.floor(input.declaredValueMinor / 100)}.${String(input.declaredValueMinor % 100).padStart(2, '0')}`;
  return [
    {
      uniqueID: reference,
      BatchID: reference,
      waybillNumber: reference,
      pickUpAddress: address(from),
      pickUpState: from.state,
      thirdparty: 'true',
      senderName: from.name,
      senderAddress: address(from),
      senderPhone: from.phone,
      recipientName: to.name,
      recipientPhone: to.phone,
      recipientEmail: to.email,
      recipientAddress: address(to),
      recipientState: to.state,
      itemDescription: `Sure Imports warranty ${input.leg === 'PICKUP' ? 'return' : 'redelivery'}: ${input.kind}`,
      weight: input.billableWeightKg,
      valueOfItem: value,
      isItemCod: false,
      fragile: true,
    },
  ];
}

const statuses: Record<string, FezShipmentStatus> = {
  pending: 'SCHEDULED',
  'pending pick up': 'SCHEDULED',
  'pending pickup': 'SCHEDULED',
  'picked up': 'COLLECTED',
  dispatched: 'IN_TRANSIT',
  'in transit': 'IN_TRANSIT',
  'out for delivery': 'IN_TRANSIT',
  delivered: 'DELIVERED',
  failed: 'FAILED',
  'delivery failed': 'FAILED',
  'failed delivery': 'FAILED',
  undelivered: 'FAILED',
  cancelled: 'CANCELLED',
  canceled: 'CANCELLED',
  returned: 'RETURNED',
};
export function fezShipmentStatus(value: string): FezShipmentStatus | null {
  const key = value
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  return Object.prototype.hasOwnProperty.call(statuses, key)
    ? statuses[key]
    : null;
}

/** Provider documentation specifies orderNo + orderStatus + Unix timestamp.
 * HMAC-SHA256 interpretation must be confirmed with a real sandbox callback.
 * No missing-key/token fallback and no substring matching of delivery status.
 */
export function verifyFezWebhook(input: {
  payload: unknown;
  signature: string | null;
  timestamp: string | null;
  secret: string;
  nowMs?: number;
  maximumAgeSeconds?: number;
}) {
  if (
    !input.secret.trim() ||
    !input.signature ||
    !/^[a-fA-F0-9]{64}$/.test(input.signature) ||
    !input.timestamp ||
    !/^\d{10}$/.test(input.timestamp)
  )
    return null;
  const now = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (
    Math.abs(now - Number(input.timestamp)) > (input.maximumAgeSeconds ?? 300)
  )
    return null;
  const p = input.payload as Record<string, unknown> | null;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  // The registration and callback pages use different status field names.
  if (
    p.status !== undefined &&
    p.orderStatus !== undefined &&
    p.status !== p.orderStatus
  )
    return null;
  const orderNumber = p.orderNumber,
    status = p.status ?? p.orderStatus;
  if (
    typeof orderNumber !== 'string' ||
    !orderNumber ||
    orderNumber.length > 160 ||
    orderNumber.trim() !== orderNumber ||
    typeof status !== 'string' ||
    !status ||
    status.length > 80 ||
    status.trim() !== status
  )
    return null;
  const expected = createHmac('sha256', input.secret)
    .update(orderNumber + status + input.timestamp)
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(input.signature, 'hex')))
    return null;
  return { orderNumber, rawStatus: status, status: fezShipmentStatus(status) };
}
