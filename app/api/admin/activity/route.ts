import { requireAdmin, isSuperAdmin } from "@/app/api/invoicing/_lib/invoicing";
import { readActivity } from "@/lib/activity/read";
export async function GET(request: Request) {
  const admin = await requireAdmin();
  if (!admin)
    return Response.json({ message: "Sign in to continue." }, { status: 401 });
  if (!isSuperAdmin(admin.userStatus))
    return Response.json(
      { message: "Only super admins can view the activity log." },
      { status: 403 },
    );
  try {
    return Response.json(
      await readActivity(new URL(request.url).searchParams),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const invalid = (error as Error).message === "INVALID_FILTER";
    return Response.json(
      {
        message: invalid
          ? "Check the selected date range and filters."
          : "Activity history is not available yet. Check that its database migration has been applied.",
      },
      { status: invalid ? 400 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
