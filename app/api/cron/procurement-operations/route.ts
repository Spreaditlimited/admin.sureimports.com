import {reconcileWarehousePayments} from "@/lib/warehouse/payments";
import {dispatchWarehouseEmails} from "@/lib/warehouse/notifications";
import {prisma} from "@/lib/prisma";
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
  await reconcileWarehousePayments(prisma);
  const reminders = await queueFundingReminders();
  return Response.json({ reminders, ...(await dispatchOperationsEmails()), warehouse: await dispatchWarehouseEmails(prisma) });
}
