import { describeActivity } from '@/lib/activity/route';
import { withAdminActivity } from '@/lib/activity/route';
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import {
  orderPhoneItems,
  phoneUnits,
  savePhoneDevices,
} from "@/lib/shop/devices";
import { DeviceError } from "@/lib/shop/device-policy";
export const runtime = "nodejs";
function failure(error: unknown) {
  const duplicate =
    String((error as { meta?: { code?: string } })?.meta?.code) === "1062" ||
    (error as { code?: string })?.code === "P2002";
  return Response.json(
    {
      message:
        error instanceof DeviceError
          ? error.message
          : duplicate
            ? "This IMEI is already assigned to another phone."
            : "Device details are unavailable. Please retry.",
    },
    {
      status:
        error instanceof DeviceError ? error.status : duplicate ? 409 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
export async function GET(request: Request) {
  try {
    const access = await requireAdminServiceAccess("store_mgt", "view");
    if (!access.ok) return access.response;
    const orderId = new URL(request.url).searchParams.get("orderId") || "";
    const items = await orderPhoneItems(prisma, orderId);
    return Response.json(
      {
        items,
        devices: await phoneUnits(
          prisma,
          items.map((x) => x.pidStore),
        ),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
 async function activityPUT(request: Request) {
  try {
    const access = await requireAdminServiceAccess("store_mgt", "edit");
    if (!access.ok) return access.response;
    if (request.headers.get("origin") !== new URL(request.url).origin)
      throw new DeviceError(
        "Use the admin workspace to save device details.",
        403,
      );
    const reader = request.body?.getReader();
    if (!reader) throw new DeviceError("Missing device details.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.length;
        if (size > 128000) {
          await reader.cancel();
          throw new DeviceError("Too many device details.", 413);
        }
        chunks.push(next.value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    describeActivity({ orderId: body.orderId, saleId: body.saleId, change: 'Phone identifiers saved; detailed changes retained in device history.' });
    return Response.json(
      await savePhoneDevices(
        prisma,
        String(body.orderId || ""),
        String(body.saleId || ""),
        body.devices,
        body.revision,
        access.admin.pidUser,
      ),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}

export const PUT = withAdminActivity('/api/store-sales/devices', activityPUT);
