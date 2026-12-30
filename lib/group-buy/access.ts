import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
export async function groupBuyAccess(edit = false) {
  const access = await requireAdminServiceAccess(
    "group_buy",
    edit ? "edit" : "view",
  );
  return access.ok || edit
    ? access
    : requireAdminServiceAccess("group_buy", "edit");
}
