export class WarrantyError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const stages = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  REVIEW: 'Under review',
  INFORMATION: 'More information needed',
  APPROVED: 'Return approved',
  COSTS: 'Awaiting your cost approval',
  PICKUP: 'Pickup scheduled',
  COLLECTED: 'Collected',
  INSPECTION: 'Received for inspection',
  CHINA_OUTBOUND: 'On the way to China',
  CHINA_RECEIVED: 'Received in China',
  REPAIR: 'Repair or replacement in progress',
  NIGERIA_RETURN: 'Returning to Nigeria',
  QUALITY_CHECK: 'Quality check',
  REDELIVERY: 'On the way to you',
  RESOLVED: 'Resolved',
  DECLINED: 'Not eligible',
  CANCELLED: 'Cancelled',
} as const;
export type Stage = keyof typeof stages;
export const transitions: Record<Stage, Stage[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['REVIEW', 'INFORMATION', 'CANCELLED'],
  REVIEW: ['INFORMATION', 'APPROVED', 'DECLINED', 'RESOLVED'],
  INFORMATION: ['REVIEW', 'CANCELLED'],
  APPROVED: ['COSTS', 'PICKUP', 'INSPECTION', 'RESOLVED'],
  COSTS: ['APPROVED', 'INSPECTION', 'REPAIR', 'CANCELLED'],
  PICKUP: ['APPROVED', 'COLLECTED'],
  COLLECTED: ['INSPECTION'],
  INSPECTION: [
    'INFORMATION',
    'CHINA_OUTBOUND',
    'REPAIR',
    'DECLINED',
    'RESOLVED',
  ],
  CHINA_OUTBOUND: ['CHINA_RECEIVED'],
  CHINA_RECEIVED: ['REPAIR'],
  REPAIR: ['NIGERIA_RETURN', 'QUALITY_CHECK', 'INFORMATION'],
  NIGERIA_RETURN: ['QUALITY_CHECK'],
  QUALITY_CHECK: ['REPAIR', 'REDELIVERY'],
  REDELIVERY: ['RESOLVED', 'QUALITY_CHECK'],
  RESOLVED: ['REVIEW'],
  DECLINED: ['REVIEW'],
  CANCELLED: ['REVIEW'],
};
export const terminal = (stage: Stage) =>
  ['RESOLVED', 'DECLINED', 'CANCELLED'].includes(stage);
export const identityPattern = /^[a-zA-Z0-9_-]{8,100}$/;
export function text(value: unknown, name: string, max = 4000, min = 1) {
  if (
    typeof value !== 'string' ||
    value.trim().length < min ||
    value.trim().length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    throw new WarrantyError(400, `Check ${name}.`);
  return value.trim();
}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new WarrantyError(400, 'Invalid request.');
  return value as Record<string, unknown>;
}
export function integer(
  value: unknown,
  name: string,
  min = 0,
  max = 100000000000,
) {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < min ||
    Number(value) > max
  )
    throw new WarrantyError(400, `Check ${name}.`);
  return Number(value);
}
export function isoDay(value: unknown, name: string, future = false) {
  const input = text(value, name, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input))
    throw new WarrantyError(400, `Check ${name}.`);
  const date = new Date(input + 'T00:00:00.000Z');
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== input ||
    (!future && date.getTime() > Date.now())
  )
    throw new WarrantyError(400, `Check ${name}.`);
  return date;
}
export function warrantyExpiry(delivered: Date, months: number) {
  const result = new Date(delivered);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const end = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, end));
  return result;
}
export {
  deviceKind,
  soldWarranty,
  coveragePolicyVersion,
} from './snapshot.mjs';
export function assertCoverage(
  input: {
    verifiedAt: Date | null;
    deliveredAt: Date | null;
    months: number | null;
  },
  reportedAt: Date,
) {
  if (!input.verifiedAt || !input.deliveredAt || !input.months)
    throw new WarrantyError(
      409,
      'Verify the purchase, warranty terms and delivery date first.',
    );
  if (
    input.deliveredAt > reportedAt ||
    reportedAt >= warrantyExpiry(input.deliveredAt, input.months)
  )
    throw new WarrantyError(
      409,
      'This claim falls outside the verified warranty period. Record a reasoned coverage override or review the evidence.',
    );
}
export type Fault = {
  productName: string;
  kind: 'phone' | 'laptop';
  purchaseReference: string;
  serial: string;
  fault: string;
  faultDate: string;
  troubleshooting: string;
  contactPhone: string;
  address: string;
  batteryRisk: boolean;
};
export function parseFault(value: unknown, draft = false): Fault {
  const input = record(value);
  if (input.kind !== 'phone' && input.kind !== 'laptop')
    throw new WarrantyError(400, 'Choose a retail phone or laptop.');
  const faultDate =
    draft && !input.faultDate
      ? ''
      : isoDay(input.faultDate, 'fault start date').toISOString().slice(0, 10);
  return {
    kind: input.kind,
    productName: text(input.productName, 'product name', 200, 2),
    purchaseReference: text(
      input.purchaseReference,
      'purchase reference',
      191,
      2,
    ),
    serial: text(input.serial ?? '', 'serial/IMEI', 100, 0),
    fault: text(input.fault ?? '', 'fault description', 4000, draft ? 0 : 15),
    faultDate,
    troubleshooting: text(
      input.troubleshooting ?? '',
      'troubleshooting',
      2000,
      0,
    ),
    contactPhone: text(
      input.contactPhone ?? '',
      'contact number',
      30,
      draft ? 0 : 7,
    ),
    address: text(
      input.address ?? '',
      'collection address',
      1500,
      draft ? 0 : 10,
    ),
    batteryRisk: input.batteryRisk === true,
  };
}
export type QuoteLine = {
  label: string;
  amountMinor: number;
  payer: 'CUSTOMER' | 'SURE_IMPORTS';
};
export function parseLines(value: unknown): QuoteLine[] {
  if (!Array.isArray(value) || !value.length || value.length > 12)
    throw new WarrantyError(400, 'Add between one and twelve cost lines.');
  return value.map((item) => {
    const line = record(item);
    if (!['CUSTOMER', 'SURE_IMPORTS'].includes(String(line.payer)))
      throw new WarrantyError(400, 'Choose who pays each cost.');
    return {
      label: text(line.label, 'cost description', 160),
      amountMinor: integer(line.amountMinor, 'cost amount', 0, 1000000000),
      payer: line.payer as QuoteLine['payer'],
    };
  });
}
export const deliveryLegs = [
  'PICKUP',
  'CHINA_OUTBOUND',
  'NIGERIA_RETURN',
  'REDELIVERY',
] as const;
export const safeHeaders = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
  'X-Content-Type-Options': 'nosniff',
};

export function trustedWarrantyMutation(
  request: Request,
  development = process.env.NODE_ENV === 'development',
) {
  if (
    ['cross-site', 'same-site'].includes(
      request.headers.get('sec-fetch-site') || '',
    )
  )
    return false;
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const current = new URL(request.url);
  if (origin === current.origin) return true;
  if (!development) return false;
  try {
    const source = new URL(origin);
    return (
      ['127.0.0.1', 'localhost'].includes(source.hostname) &&
      ['127.0.0.1', 'localhost'].includes(current.hostname) &&
      source.protocol === 'http:' &&
      current.protocol === 'http:' &&
      source.port === current.port
    );
  } catch {
    return false;
  }
}
