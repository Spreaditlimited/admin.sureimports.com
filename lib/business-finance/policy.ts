export const categories = [
  'PROCUREMENT',
  'SHIPPING',
  'CORPORATE',
  'RETAIL',
  'WHOLESALE',
  'VEHICLES',
  'GROUP_BUY',
] as const;
export type Category = (typeof categories)[number];
export const categoryLabels: Record<Category, string> = {
  PROCUREMENT: 'Buy from Chinese Websites',
  SHIPPING: 'Shipping only',
  CORPORATE: 'Corporate invoices',
  RETAIL: 'Retail gadgets',
  WHOLESALE: 'Wholesale',
  VEHICLES: 'Vehicles',
  GROUP_BUY: 'Group Buy',
};
export class FinanceError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function text(value: unknown, max = 191, required = true) {
  if (
    typeof value !== 'string' ||
    (required && !value.trim()) ||
    value.length > max ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)
  )
    throw new FinanceError('Check the required text fields and their length.');
  return value.trim();
}
export function units(value: unknown, scale = 2, positive = false): bigint {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!new RegExp(`^\\d{1,12}(?:\\.\\d{1,${scale}})?$`).test(s))
    throw new FinanceError(
      `Enter a valid amount with no more than ${scale} decimal places.`,
    );
  const [whole, part = ''] = s.split('.');
  const n =
    BigInt(whole) * BigInt(10) ** BigInt(scale) +
    BigInt(part.padEnd(scale, '0'));
  if (positive && n === BigInt(0))
    throw new FinanceError('The amount must be greater than zero.');
  return n;
}
export function decimal(n: bigint, scale = 2) {
  const neg = n < BigInt(0);
  const s = (neg ? -n : n).toString().padStart(scale + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, -scale)}.${s.slice(-scale)}`;
}
export function round(n: bigint, d: bigint): bigint {
  if (d <= BigInt(0)) throw new FinanceError('Invalid allocation basis.');
  return n < BigInt(0) ? -round(-n, d) : (n + d / BigInt(2)) / d;
}
export function date(value: unknown) {
  const s = text(value, 40);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(
      s,
    )
  )
    throw new FinanceError('Use a date and time with a timezone.');
  const [year, mon, day, hour, minute, second] = s
    .slice(0, 19)
    .split(/[-T:]/)
    .map(Number);
  if (
    mon < 1 ||
    mon > 12 ||
    day < 1 ||
    day > new Date(Date.UTC(year, mon, 0)).getUTCDate() ||
    hour > 23 ||
    minute > 59 ||
    (second || 0) > 59
  )
    throw new FinanceError('Choose a valid calendar date.');
  const d = new Date(s);
  if (!Number.isFinite(d.getTime()))
    throw new FinanceError('Choose a valid date.');
  return d;
}
export function month(d: Date) {
  return new Date(d.getTime() + 3600000).toISOString().slice(0, 7);
}
export function monthRange(value: unknown) {
  const m = text(value, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m))
    throw new FinanceError('Choose a valid month.');
  const from = new Date(m + '-01T00:00:00+01:00');
  const [year, monthNumber] = m.split('-').map(Number);
  const to = new Date(Date.UTC(year, monthNumber, 1) - 3600000);
  return { month: m, from, to };
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new FinanceError('Check the submitted details.');
  return value as Record<string, unknown>;
}
export function choice<T extends string>(v: unknown, values: readonly T[]): T {
  if (typeof v !== 'string' || !values.includes(v as T))
    throw new FinanceError('Choose a valid option.');
  return v as T;
}
export function uuid(v: unknown) {
  const s = text(v, 36);
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s))
    throw new FinanceError('Refresh this page and try again.');
  return s;
}
export function allocate(
  totalQty: string,
  totalNgn: string,
  usedQty: string,
  usedNgn: string,
  nextQty: string,
) {
  const total = units(totalQty, 6, true),
    used = units(usedQty, 6),
    next = units(nextQty, 6, true),
    cost = units(totalNgn),
    spent = units(usedNgn);
  if (used + next > total || spent > cost)
    throw new FinanceError('This allocation exceeds the batch balance.', 409);
  const target = round(cost * (used + next), total);
  const amount =
    used + next === total
      ? cost - spent
      : target > spent
        ? target - spent
        : BigInt(0);
  if (amount > cost - spent)
    throw new FinanceError(
      'The remaining batch cost is too small for this allocation.',
      409,
    );
  return decimal(amount);
}
export const saleFields = [
  'productSales',
  'serviceFee',
  'domesticSales',
  'freightSales',
  'otherSales',
] as const;
export const costFields = [
  'localProductCost',
  'deliveryCost',
  'affiliateCost',
  'paymentCost',
  'otherCost',
] as const;
export type CaseData = {
  sourceType: 'ORDER' | 'INVOICE' | 'SHOP' | 'GROUP_BUY' | 'VEHICLE';
  sourceId: string;
  sellRate: string;
  productMode: 'RMB' | 'NGN' | 'NONE';
  buyerMode: 'RMB' | 'NONE';
  freightMode: 'ALLOCATED' | 'NONE';
  evidence: string;
  note: string;
  costReview: boolean;
  [key: string]: unknown;
};
export function caseInput(raw: unknown, final = true): CaseData {
  const b = object(raw);
  const x: CaseData = {
    sourceType: choice(b.sourceType, [
      'ORDER',
      'INVOICE',
      'SHOP',
      'GROUP_BUY',
      'VEHICLE',
    ]),
    sourceId: text(b.sourceId),
    sellRate: String(b.sellRate || ''),
    productMode: choice(b.productMode, ['RMB', 'NGN', 'NONE']),
    buyerMode: choice(b.buyerMode, ['RMB', 'NONE']),
    freightMode: choice(b.freightMode, ['ALLOCATED', 'NONE']),
    evidence: text(b.evidence || '', 2000, final),
    note: text(b.note || '', 2000, final),
    costReview: b.costReview === true,
  };
  x.grossSettlementNgn = b.grossSettlementNgn
    ? decimal(units(b.grossSettlementNgn))
    : '';
  x.settlementEvidence = text(b.settlementEvidence || '', 2000, false);
  for (const key of [...saleFields, 'netCollected', 'tax'])
    x[key] = decimal(units(b[key]));
  if (final) {
    const missing = costFields.filter((key) => b[key] === '' || b[key] == null);
    if (missing.length)
      throw new FinanceError(
        'Complete the missing direct costs before confirming. Enter zero only when no cost applies.',
      );
  }
  for (const key of costFields)
    x[key] =
      !final && (b[key] === '' || b[key] == null) ? '' : decimal(units(b[key]));
  if (x.productMode === 'RMB')
    x.sellRate =
      !final && !b.sellRate ? '' : decimal(units(b.sellRate, 6, true), 6);
  else x.sellRate = '0.000000';
  if (final && !x.costReview)
    throw new FinanceError(
      'Review every direct cost, including genuine zero amounts.',
    );
  return x;
}
export type Allocation = { role: string; quantity: string; amountNgn: string };
export function contribution(
  data: CaseData,
  allocations: Allocation[],
  category: Category,
) {
  const value = (k: string) => units(data[k]);
  const sum = (role: string) =>
    allocations
      .filter((a) => a.role === role)
      .reduce((s, a) => s + units(a.amountNgn), BigInt(0));
  const qty = allocations
    .filter((a) => a.role === 'PRODUCT')
    .reduce((s, a) => s + units(a.quantity, 6), BigInt(0));
  const productActual =
    data.productMode === 'RMB'
      ? sum('PRODUCT')
      : data.productMode === 'NGN'
        ? value('localProductCost')
        : BigInt(0);
  if (data.productMode === 'RMB' && qty === BigInt(0))
    throw new FinanceError(
      'Allocate the RMB used to buy the products before confirming.',
      409,
    );
  if (data.productMode !== 'RMB' && qty > BigInt(0))
    throw new FinanceError(
      'The product cost method conflicts with its RMB allocations.',
      409,
    );
  if (data.productMode !== 'NGN' && value('localProductCost') !== BigInt(0))
    throw new FinanceError(
      'Use local product cost only for the NGN cost method.',
    );
  const buyer = sum('BUYER'),
    domestic = sum('DOMESTIC'),
    freight = sum('FREIGHT');
  if (data.buyerMode === 'RMB' && buyer === BigInt(0))
    throw new FinanceError(
      'Allocate the buyer commission before confirming.',
      409,
    );
  if (
    (data.buyerMode === 'NONE' || category === 'GROUP_BUY') &&
    allocations.some((a) => a.role === 'BUYER')
  )
    throw new FinanceError('This sale does not use buyer commission.');
  if (
    data.freightMode === 'ALLOCATED' &&
    !allocations.some((a) => a.role === 'FREIGHT')
  )
    throw new FinanceError(
      'Allocate the actual freight bill before confirming.',
      409,
    );
  if (
    data.freightMode === 'NONE' &&
    allocations.some((a) => a.role === 'FREIGHT')
  )
    throw new FinanceError(
      'The freight method conflicts with its allocations.',
    );
  const sales = saleFields.reduce((s, k) => s + value(k), BigInt(0));
  if (sales + value('tax') !== value('netCollected'))
    throw new FinanceError(
      'Net sales plus tax must equal the net customer collections.',
    );
  const principalAtSell =
    data.productMode === 'RMB'
      ? round(qty * units(data.sellRate, 6), BigInt(10000000000))
      : productActual;
  const product = value('productSales') - principalAtSell,
    exchange = principalAtSell - productActual;
  const fee =
    value('serviceFee') -
    buyer -
    value('affiliateCost') -
    value('paymentCost') -
    value('otherCost');
  const domesticMargin = value('domesticSales') - domestic;
  const shipping = value('freightSales') - freight - value('deliveryCost');
  const other = value('otherSales');
  const net = product + exchange + fee + domesticMargin + shipping + other;
  const costs =
    productActual +
    buyer +
    domestic +
    freight +
    value('deliveryCost') +
    value('affiliateCost') +
    value('paymentCost') +
    value('otherCost');
  if (net !== sales - costs)
    throw new FinanceError('The contribution does not reconcile.');
  return {
    productNgn: decimal(product),
    exchangeNgn: decimal(exchange),
    feeNgn: decimal(fee),
    domesticNgn: decimal(domesticMargin),
    shippingNgn: decimal(shipping),
    otherNgn: decimal(other),
    overheadNgn: '0.00',
    netSalesNgn: decimal(sales),
    contributionNgn: decimal(net),
  };
}
export function gadgetExpected(markup: unknown, delivery: unknown) {
  return decimal(units(markup) - units(delivery));
}
