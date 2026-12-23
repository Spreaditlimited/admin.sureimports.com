import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import CreateInvoiceForm from "../components/CreateInvoiceForm";
import { adminButtons } from "@/lib/ui/admin-buttons";

export default function CreateInvoicePage() {
  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Create invoice
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            Build an invoice for a customer. Add shop products to carry the
            purchase straight into Shop Orders after full payment.
          </p>
        </div>
        <Link
          href="/dashboard/invoicing"
          className={`${adminButtons.outline} gap-2`}
        >
          <ArrowLeft size={16} /> All invoices
        </Link>
      </div>
      <CreateInvoiceForm />
    </div>
  );
}
