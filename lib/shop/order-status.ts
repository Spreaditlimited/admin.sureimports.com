/** Stored codes are preserved for historical orders and integrations.
 * DELIVERED is arrival in Lagos; COMPLETED is delivery to the customer.
 */
export const SHOP_STATUS_LABELS: Record<string, string> = {
  PAID: 'Paid',
  PROCESSING: 'Processing',
  SHIPPED: 'Shipped',
  DELIVERED: 'Arrived',
  COMPLETED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export function shopStatusLabel(status: string): string {
  return SHOP_STATUS_LABELS[status] || status;
}
