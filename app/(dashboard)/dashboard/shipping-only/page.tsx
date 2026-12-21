import ShippingOnly from "./components/ShippingOnly";
import CreateShippingOnlyRequest from "./components/CreateShippingOnlyRequest";

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Shipping only
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage shipping requests, payments and shipment progress.
          </p>
        </div>
        <div className="shrink-0">
          <CreateShippingOnlyRequest />
        </div>
      </header>
      <ShippingOnly />
    </div>
  );
}
