import { redirect } from "next/navigation";
import { requireOperationsAccess } from "@/lib/procurement/operations-access";
import { ProcurementContent } from "./components/PageContent";
import BuyerOrders from "./components/BuyerOrders";
import OperationsQueue from "./components/OperationsQueue";
export default async function ProcurementPage() {
  const access = await requireOperationsAccess();
  if (!access.ok) redirect("/auth/login");
  return (
    <div className="space-y-6">
      <header className="px-1">
        <h1 className="text-2xl font-bold tracking-tight">Procurement</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {access.role === "reviewer"
            ? "Review, assign and follow each order through to completion."
            : access.role === "buyer"
              ? "Approved orders and your purchasing assignments."
              : access.role === "warehouse"
                ? "Supplier deliveries, item checks and final packed measurements."
                : "Approved purchasing budgets and buyer funding records."}
        </p>
      </header>
      {access.role === "reviewer" ? (
        <ProcurementContent />
      ) : access.role === "buyer" ? (
        <BuyerOrders />
      ) : (
        <OperationsQueue role={access.role as "warehouse" | "funding"} />
      )}
    </div>
  );
}
