import { redirect } from "next/navigation";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import FaqEditor from "./FaqEditor";
export const dynamic = "force-dynamic";
export default async function WebsiteFaqPage() {
  const access = await requireAdminServiceAccess("website_faqs", "view");
  if (!access.ok) redirect("/dashboard");
  return <FaqEditor />;
}
