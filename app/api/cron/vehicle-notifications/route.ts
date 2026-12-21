import { withAdminActivity } from '@/lib/activity/route';
import { queueVehiclePlanReminders } from "@/lib/vehicles/planReminders";
import { dispatchVehicleNotifications } from "@/lib/vehicles/notifications";
export const maxDuration = 60;
 async function activityGET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("Unauthorized", { status: 401 });
  await queueVehiclePlanReminders();
  return Response.json(await dispatchVehicleNotifications());
}

export const GET = withAdminActivity('/api/cron/vehicle-notifications', activityGET);
