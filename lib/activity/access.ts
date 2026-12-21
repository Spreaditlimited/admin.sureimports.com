import { requireAdmin, isSuperAdmin } from "@/app/api/invoicing/_lib/invoicing";
import { redirect } from "next/navigation";
export async function requireActivitySuperAdmin() {
  const admin = await requireAdmin();
  if (!admin) redirect("/auth/login");
  if (!isSuperAdmin(admin.userStatus)) redirect("/dashboard");
  return admin;
}
