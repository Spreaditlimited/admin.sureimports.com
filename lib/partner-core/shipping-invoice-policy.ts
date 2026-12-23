export class PartnerShippingInvoiceError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export type PartnerShippingBasis = {
  currency: string;
  unit: 'KG' | 'CBM';
  rateMinor: number;
  quantity: string;
  businessContact?: {name:string;email:string;phone:string};
  receivingAddress?: {line1:string;line2?:string;city:string;region?:string;postalCode?:string;country:string};
};
export function shippingBasis(
  quote: any,
  quantity?: unknown,
): PartnerShippingBasis {
  const snapshot = quote?.snapshot,
    rateMinor = Math.round(Number(snapshot?.shippingRate) * 100);
  if (
    !['NGN', 'USD'].includes(quote?.currency) ||
    snapshot?.shippingRateCurrency !== quote.currency ||
    !['KG', 'CBM'].includes(snapshot?.unit) ||
    !Number.isSafeInteger(rateMinor) ||
    rateMinor <= 0
  )
    throw new PartnerShippingInvoiceError(
      'The agreed partner shipping rate needs checking before invoicing.',
      409,
    );
  return {
    currency: quote.currency,
    unit: snapshot.unit,
    rateMinor,
    quantity: String(quantity ?? snapshot.quantity),
  };
}
export function shippingLine(basis: PartnerShippingBasis, quantity: unknown) {
  const text = String(quantity ?? '').trim();
  if (!/^\d{1,9}(?:\.\d{1,4})?$/.test(text) || Number(text) <= 0)
    throw new PartnerShippingInvoiceError(
      'Enter the final billable quantity with up to four decimal places.',
    );
  const [whole, fraction = ''] = text.split('.'),
    scaled = BigInt(whole) * BigInt(10000) + BigInt(fraction.padEnd(4, '0'));
  const minor = Number(
    (BigInt(basis.rateMinor) * scaled + BigInt(5000)) / BigInt(10000),
  );
  if (!Number.isSafeInteger(minor) || minor <= 0)
    throw new PartnerShippingInvoiceError(
      'The calculated partner shipping charge is invalid.',
    );
  return {
    description:
      'International shipping · ' +
      text +
      ' ' +
      basis.unit +
      ' at ' +
      basis.currency +
      ' ' +
      (basis.rateMinor / 100).toLocaleString('en-GB', {
        minimumFractionDigits: 2,
      }) +
      ' / ' +
      basis.unit,
    quantity: 1,
    unitPrice: minor / 100,
  };
}
