import { buildWhatsAppUrl, normalizeWhatsAppNumber } from "./whatsapp";
export function shippingRequestWhatsApp(
  value: string | null | undefined,
  reference: string,
) {
  const contact = normalizeWhatsAppNumber(value);
  if (!contact) return null;
  return {
    ...contact,
    href: buildWhatsAppUrl(
      contact.digits,
      `Hello, this is Sure Imports about your shipping request ${reference}. We are here to guide you with your shipment.`,
    ),
  };
}
