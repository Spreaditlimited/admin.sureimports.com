export const SHIPPING_ONLY_LINK_PREFIX = 'shipping-only:';
export const WHOLESALE_CARTON_LINK_PREFIX = 'wholesale-carton:';

export type InvoiceLinkedService =
  | { type: 'vehicle'; id: string }
  | { type: 'shipping-only'; id: string }
  | { type: 'wholesale-carton'; id: string }
  | { type: 'corporate-gift'; id: string }
  | { type: 'none'; id: '' };

export function encodeShippingOnlyLinkedRequestId(pidShippingOnly: string): string {
  return `${SHIPPING_ONLY_LINK_PREFIX}${String(pidShippingOnly || '').trim()}`;
}

export function parseInvoiceLinkedRequestId(linkedRequestId: unknown): InvoiceLinkedService {
  const raw = String(linkedRequestId || '').trim();
  if (!raw) return { type: 'none', id: '' };

  if (raw.startsWith('vehicle:')) return { type: 'vehicle', id: raw.slice(8) };

  if (raw.startsWith(SHIPPING_ONLY_LINK_PREFIX)) {
    const id = raw.slice(SHIPPING_ONLY_LINK_PREFIX.length).trim();
    return id ? { type: 'shipping-only', id } : { type: 'none', id: '' };
  }

  if (raw.startsWith(WHOLESALE_CARTON_LINK_PREFIX)) {
    const id = raw.slice(WHOLESALE_CARTON_LINK_PREFIX.length).trim();
    return id ? { type: 'wholesale-carton', id } : { type: 'none', id: '' };
  }

  return { type: 'corporate-gift', id: raw };
}
