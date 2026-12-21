import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { redirect } from "next/navigation";
import DeliveryWorkspace from "./DeliveryWorkspace";
export const metadata = { title: "Deliveries | Sure Imports Admin" };
export default async function Page() {
  const access = await requireAdminServiceAccess("shipping_only", "view");
  if (!access.ok) redirect("/dashboard");
  return <DeliveryWorkspace />;
}
