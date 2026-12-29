import { withAdminActivity } from "@/lib/activity/route";
import { prisma } from "@/lib/prisma";
import { vehicleAdmin } from "@/lib/vehicles/access";
import { sameOrigin } from "@/lib/vehicles/http";
import {
  validVehicleMarkup,
  validVehicleShippingRate,
} from "@/lib/vehicles/policy";

async function activityPOST(request: Request) {
  if (!(await vehicleAdmin(true, true)))
    return Response.json(
      { message: "Invoice editing permission is required." },
      { status: 403 },
    );
  try {
    sameOrigin(request);
    const { markupPercent, electricNgnPerCbm, conventionalNgnPerCbm } =
      await request.json();
    if (
      !validVehicleShippingRate(electricNgnPerCbm) ||
      !validVehicleShippingRate(conventionalNgnPerCbm)
    )
      return Response.json(
        {
          message:
            "Enter positive vehicle shipping rates with up to two decimal places.",
        },
        { status: 400 },
      );
    if (!validVehicleMarkup(markupPercent))
      return Response.json(
        {
          message:
            "Enter a non-negative markup with up to two decimal places (maximum 99,999,999.99%).",
        },
        { status: 400 },
      );
    await prisma.exchange_rate.update({
      where: { id: 1 },
      data: {
        vehicleMarkupPercent: markupPercent,
        vehicleElectricSeaRateNgnPerCbm: electricNgnPerCbm,
        vehicleConventionalSeaRateNgnPerCbm: conventionalNgnPerCbm,
      },
    });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json(
      { message: (error as Error).message },
      { status: 400 },
    );
  }
}

export const POST = withAdminActivity("/api/vehicles/settings", activityPOST);
