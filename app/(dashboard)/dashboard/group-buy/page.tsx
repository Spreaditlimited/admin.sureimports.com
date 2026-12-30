import { redirect } from "next/navigation";
import { groupBuyAccess } from "@/lib/group-buy/access";
import Workspace from "./Workspace";
export const dynamic = "force-dynamic";
export default async function GroupBuyAdmin() {
  if (!(await groupBuyAccess()).ok) redirect("/dashboard");
  return <Workspace />;
}
