import {
  queueFundingReminders,
  dispatchOperationsEmails,
} from "@/lib/procurement/operations-email";
export const maxDuration = 120;
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
  )
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  const reminders = await queueFundingReminders();
  return Response.json({ reminders, ...(await dispatchOperationsEmails()) });
}
