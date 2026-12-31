import { z } from 'zod';
export class GroupBuyError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
const text = (max: number) => z.string().trim().min(1).max(max);
export const safeUrl = z
  .string()
  .trim()
  .max(1000)
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  }, 'Use a complete HTTPS link.');
export const imageUrl = safeUrl.refine(
  (value) => new URL(value).hostname === 'res.cloudinary.com',
  'Use an uploaded Cloudinary image.',
);
export const suggestionInput = z.object({
  title: text(120),
  productUrl: safeUrl,
  description: text(1200),
  imageUrl: z.union([imageUrl, z.literal('')]).optional(),
});
export const RESELLER_LOT_SIZE = 50;
export const quantity = z.number().int().min(1).max(1_000_000);
export const resellerQuantity = quantity
  .min(RESELLER_LOT_SIZE)
  .multipleOf(RESELLER_LOT_SIZE);
export const campaignInput = z
  .object({
    title: text(120),
    slug: z
      .string()
      .trim()
      .min(3)
      .max(140)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    summary: text(300),
    description: text(10000),
    specifications: text(5000),
    imageUrl,
    variants: z
      .array(text(100))
      .min(1)
      .max(30)
      .refine(
        (v) => new Set(v).size === v.length,
        'Variant names must be different.',
      ),
    preparing: z.boolean().default(false),
    unitPriceMinor: z
      .number()
      .int()
      .min(100)
      .max(1_000_000_000)
      .nullable()
      .default(null),
    minimumQuantity: quantity,
    maximumQuantity: quantity,
    minimumPerOrder: z.literal(RESELLER_LOT_SIZE),
    quantityStep: z.literal(RESELLER_LOT_SIZE),
    maximumParticipants: z.number().int().min(1).max(100000).nullable(),
    closesAt: z.string().datetime({ offset: true }).nullable().default(null),
    quoteValidUntil: z
      .string()
      .datetime({ offset: true })
      .nullable()
      .default(null),
    arrivalFrom: z.string().date().nullable().default(null),
    arrivalTo: z.string().date().nullable().default(null),
    shippingMethod: z.enum(['AIR', 'SEA']).nullable().default(null),
    visibility: z.enum(['PUBLIC', 'UNLISTED']),
    supplierUrl: safeUrl,
    costingNotes: text(8000),
    suggestionId: z.string().uuid().nullable().optional(),
  })
  .superRefine((v, ctx) => {
    const bad = (message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (v.minimumQuantity > v.maximumQuantity)
      bad('Target quantity must fit the available stock.');
    if (
      v.minimumPerOrder > v.maximumQuantity ||
      v.minimumPerOrder % v.quantityStep
    )
      bad('Minimum order must fit stock and the quantity increment.');
    if (v.maximumQuantity % v.quantityStep)
      bad('Maximum stock must be a multiple of the quantity increment.');
    const quoteFields = [
      'unitPriceMinor',
      'closesAt',
      'quoteValidUntil',
      'arrivalFrom',
      'arrivalTo',
      'shippingMethod',
    ] as const;
    if (v.preparing) {
      if (quoteFields.some((key) => v[key] !== null))
        bad(
          'Unquoted campaigns must leave prices, dates and freight unconfirmed.',
        );
      return;
    }
    if (quoteFields.some((key) => v[key] === null)) {
      bad(
        'Complete the confirmed price, quote and delivery plan before opening orders.',
      );
      return;
    }
    if (v.arrivalFrom! < new Date(v.closesAt!).toISOString().slice(0, 10))
      bad('Estimated arrival must be after campaign closing.');
    if (v.arrivalFrom! > v.arrivalTo!)
      bad('Arrival end date must follow its start date.');
    if (new Date(v.quoteValidUntil!) < new Date(v.closesAt!))
      bad('The supplier quote must remain valid through campaign closing.');
    if (v.unitPriceMinor! * v.maximumQuantity > Number.MAX_SAFE_INTEGER)
      bad('Campaign value exceeds the supported limit.');
  });
export const purchaseInput = z.object({
  campaignId: z.string().uuid(),
  quantity: resellerQuantity,
  variant: text(100),
  requestKey: z.string().uuid(),
});
export const paidStatuses = [
  'PAID',
  'READY',
  'COLLECTED',
  'DELIVERED',
] as const;
export const campaignStages = [
  'LOCKED',
  'PURCHASING',
  'CHINA_RECEIVED',
  'SHIPPED',
  'ARRIVED',
  'COMPLETE',
] as const;
export const stageLabels: Record<string, string> = {
  DRAFT: 'Draft',
  SOURCING: 'Working out best deals',
  OPEN: 'Open for orders',
  LOCKED: 'Ready to purchase',
  PURCHASING: 'Purchasing',
  CHINA_RECEIVED: 'At our China warehouse',
  SHIPPED: 'On the way to Lagos',
  ARRIVED: 'Arrived Lagos',
  COMPLETE: 'Completed',
  FAILED: 'Target not reached',
  CANCELLED: 'Cancelled',
};
export const money = (minor: number | string | bigint) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(Number(minor) / 100);
export function validateJoin(
  c: {
    status: string;
    closesAt: Date | null;
    minimumPerOrder: number;
    quantityStep: number;
    variants: unknown;
  },
  q: number,
  variant: string,
  now = new Date(),
) {
  if (c.status !== 'OPEN' || new Date(c.closesAt!) <= now)
    throw new GroupBuyError('This campaign is no longer accepting orders.');
  if (
    !Number.isInteger(q) ||
    q < Math.max(RESELLER_LOT_SIZE, c.minimumPerOrder) ||
    q % RESELLER_LOT_SIZE ||
    q % c.quantityStep
  )
    throw new GroupBuyError(
      `Choose at least ${Math.max(RESELLER_LOT_SIZE, c.minimumPerOrder)} units, in multiples of ${RESELLER_LOT_SIZE}.`,
      400,
    );
  const variants =
    typeof c.variants === 'string' ? JSON.parse(c.variants) : c.variants;
  if (!Array.isArray(variants) || !variants.includes(variant))
    throw new GroupBuyError('Choose an available option.', 400);
}
export function validatePayment(
  p: {
    reference: string;
    amountMinor: bigint | number;
    pidUser: string;
    campaignId: string;
  },
  e: any,
) {
  if (
    e?.status !== 'success' ||
    e.reference !== p.reference ||
    e.currency !== 'NGN' ||
    Number(e.amount) !== Number(p.amountMinor) ||
    e.metadata?.service_name !== 'GROUP_BUY' ||
    e.metadata?.consumer_id !== p.pidUser ||
    e.metadata?.campaign_id !== p.campaignId
  )
    throw new GroupBuyError(
      'Payment evidence does not match this purchase.',
      409,
    );
}
export function publicCampaign(row: any) {
  // A prepared quote remains private until an admin explicitly opens orders.
  if (row.status === 'SOURCING')
    row = {
      ...row,
      unitPriceMinor: null,
      closesAt: null,
      arrivalFrom: null,
      arrivalTo: null,
      shippingMethod: null,
    };
  return Object.fromEntries(
    [
      'id',
      'suggestionId',
      'supporters',
      'interestedQuantity',
      'slug',
      'title',
      'summary',
      'description',
      'imageUrl',
      'specifications',
      'variants',
      'unitPriceMinor',
      'minimumQuantity',
      'maximumQuantity',
      'minimumPerOrder',
      'quantityStep',
      'maximumParticipants',
      'closesAt',
      'arrivalFrom',
      'arrivalTo',
      'shippingMethod',
      'status',
      'paidQuantity',
      'participants',
    ].map((k) => [
      k,
      k === 'variants' && typeof row[k] === 'string'
        ? JSON.parse(row[k])
        : typeof row[k] === 'bigint'
          ? Number(row[k])
          : row[k],
    ]),
  );
}
export const jsonSafe = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? Number(v) : v)),
  );
