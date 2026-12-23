import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type CheckoutContact = {
  whatsappNumber: string | null;
  email: string;
  customerName?: string | null;
  shippingAddress?: string | null;
  trackingNumber?: string | null;
  trackingCompany?: string | null;
};

/** Checkout-time contact takes priority over a customer's mutable profile phone. */
export async function shopCheckoutContacts(references: string[]) {
  const uniqueReferences = [...new Set(references.filter(Boolean))];
  const contacts = new Map<string, CheckoutContact>();
  if (!uniqueReferences.length) return contacts;

  try {
    const rows = await prisma.$queryRaw<
      Array<CheckoutContact & { reference: string }>
    >(
      Prisma.sql`SELECT reference,whatsappNumber,email,customerName,shippingAddress,NULL trackingNumber,NULL trackingCompany FROM shop_checkouts WHERE reference IN (${Prisma.join(uniqueReferences)}) UNION ALL SELECT pidInvoice reference,whatsappNumber,email,customerName,shippingAddress,trackingNumber,trackingCompany FROM invoice_shop_orders WHERE pidInvoice IN (${Prisma.join(uniqueReferences)})`,
    );
    for (const row of rows) {
      contacts.set(row.reference, {
        customerName: row.customerName,
        shippingAddress: row.shippingAddress,
        trackingNumber: row.trackingNumber,
        trackingCompany: row.trackingCompany,
        whatsappNumber: row.whatsappNumber?.trim() || null,
        email: row.email,
      });
    }
  } catch (error) {
    // Legacy orders and deployments before the additive migration still use the profile number.
    console.warn(
      "Shop checkout WhatsApp lookup unavailable; using profile phone",
      error,
    );
  }
  return contacts;
}
