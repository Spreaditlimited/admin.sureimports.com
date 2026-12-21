import { requireActivitySuperAdmin } from "@/lib/activity/access";
import ActivityWorkspace from "./ActivityWorkspace";
export const metadata = { title: "Activity Log | Sure Imports Admin" };
export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireActivitySuperAdmin();
  const { q } = await searchParams;
  return (
    <ActivityWorkspace
      initialReference={typeof q === "string" ? q.slice(0, 120) : ""}
    />
  );
}
